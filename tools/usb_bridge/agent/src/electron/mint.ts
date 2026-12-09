import { readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_FAST_TRACK_API_URL } from "./constants.js";

/**
 * Mint thẻ fast-track (docs/fast-track-register-tid.md): gửi TID của lô thẻ trắng, BE sinh EPC + cardId.
 * Gọi bằng JWT admin (SUPER_ADMIN / SYSTEM). Cấu hình: FAST_TRACK_API_URL + FAST_TRACK_ADMIN_JWT trong .env,
 * không thì "fastTrackApiUrl" + "fastTrackAdminJwt" trong concery.json (JWT không đặt trong code vì repo đẩy lên GitHub).
 * JWT chỉ ở main process, giao diện không thấy.
 */

const TIMEOUT_MS = 20_000;
const PAGE_LIMIT = 100;
const MAX_TIDS = 1000;

export interface MintConfig {
  baseUrl: string;
  jwt: string;
}

export interface CardType {
  id: string;
  name: string;
  eventIds: string[] | null;
}

export interface MintedCard {
  tid: string;
  epc: string;
  cardId: string;
  batchId: string | null;
}

export type MintResult<T> = { data: T; error: null } | { data: null; error: string };

/** null nếu thiếu URL hoặc JWT. */
export function loadMintConfig(appDir: string): MintConfig | null {
  let file: Record<string, unknown> = {};
  try {
    file = JSON.parse(readFileSync(path.join(appDir, "concery.json"), "utf8")) as Record<string, unknown>;
  } catch {
    // Không có concery.json.
  }
  const jwt = (process.env.FAST_TRACK_ADMIN_JWT ?? (typeof file.fastTrackAdminJwt === "string" ? file.fastTrackAdminJwt : "")).trim().replace(/^Bearer\s+/i, "");
  const rawUrl = process.env.FAST_TRACK_API_URL ?? (typeof file.fastTrackApiUrl === "string" ? file.fastTrackApiUrl : DEFAULT_FAST_TRACK_API_URL);
  if (!jwt || !rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return { baseUrl: url.origin, jwt };
  } catch {
    return null;
  }
}

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const str = (value: unknown) => (typeof value === "string" ? value : "");

/** BE trả { data, success, status }; lỗi thì message có thể là chuỗi hoặc mảng (validation). */
async function call(config: MintConfig, method: "GET" | "POST", pathname: string, body?: unknown): Promise<{ status: number; body: Json } | string> {
  try {
    const response = await fetch(config.baseUrl + pathname, {
      method,
      headers: { Authorization: `Bearer ${config.jwt}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = obj(await response.json().catch(() => ({})));
    if (response.status === 401) return "JWT admin hết hạn hoặc sai (401).";
    if (response.status === 403) return "Tài khoản không có quyền SUPER_ADMIN/SYSTEM (403).";
    return { status: response.status, body: json };
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    return timeout ? "BE không phản hồi." : "Không kết nối được BE.";
  }
}

function messageOf(body: Json, status: number) {
  const message = body.message ?? obj(body.error).message ?? body.error;
  if (Array.isArray(message)) return message.join("; ");
  return typeof message === "string" && message ? message : `BE trả lỗi ${status}.`;
}

/** Các loại thẻ đang hoạt động. */
export async function listCardTypes(config: MintConfig): Promise<MintResult<CardType[]>> {
  const result = await call(config, "GET", `/api/v1/admin/fast-track-card-types?offset=0&limit=${PAGE_LIMIT}`);
  if (typeof result === "string") return { data: null, error: result };
  if (result.status >= 400) return { data: null, error: messageOf(result.body, result.status) };
  const data = result.body.data;
  const rows = Array.isArray(data) ? data : Array.isArray(obj(data).results) ? (obj(data).results as unknown[]) : Array.isArray(obj(data).items) ? (obj(data).items as unknown[]) : [];
  return {
    data: rows.map(obj).map((row) => ({ id: str(row.id || row.typeId), name: str(row.name), eventIds: Array.isArray(row.eventIds) ? row.eventIds.map(String) : null })).filter((row) => row.id),
    error: null,
  };
}

const TID = /^[0-9A-F]{16,64}$/;

function toCard(row: unknown, batchId: string | null): MintedCard {
  const value = obj(row);
  return { tid: str(value.tid).toUpperCase(), epc: str(value.epc).toUpperCase(), cardId: str(value.cardId).toLowerCase(), batchId: str(value.batchId) || batchId };
}

/**
 * POST /api/v1/admin/fast-track-cards. Gặp 409 "already minted" (đã mint trước đó, ví dụ lần trước mất response)
 * thì lấy lại các thẻ chưa liên kết của loại này và lọc theo TID; TID nào không lấy lại được thì báo lỗi.
 */
export async function mintCards(config: MintConfig, input: unknown): Promise<MintResult<{ batchId: string | null; cards: MintedCard[]; recovered: boolean }>> {
  const value = obj(input);
  const type = str(value.type).trim();
  const tids = [...new Set((Array.isArray(value.tids) ? value.tids : []).map((tid) => String(tid).replace(/\s+/g, "").toUpperCase()))];
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(type)) return { data: null, error: "Chọn loại thẻ." };
  if (tids.length === 0) return { data: null, error: "Chưa có TID nào." };
  if (tids.length > MAX_TIDS) return { data: null, error: `Tối đa ${MAX_TIDS} TID mỗi lần.` };
  const bad = tids.filter((tid) => !TID.test(tid));
  if (bad.length) return { data: null, error: `TID không hợp lệ: ${bad.join(", ")}` };

  const result = await call(config, "POST", "/api/v1/admin/fast-track-cards", { type, tids });
  if (typeof result === "string") return { data: null, error: result };
  if (result.status < 400) {
    const data = obj(result.body.data);
    const batchId = str(data.batchId) || null;
    const cards = (Array.isArray(data.cards) ? data.cards : []).map((row) => toCard(row, batchId));
    return { data: { batchId, cards, recovered: false }, error: null };
  }
  const message = messageOf(result.body, result.status);
  if (result.status !== 409 || !/already minted/i.test(message)) return { data: null, error: message };

  // Không idempotent: lấy lại thẻ đã mint của loại này (chưa liên kết) rồi lọc theo TID của lô.
  const wanted = new Set(tids);
  const found = new Map<string, MintedCard>();
  for (let offset = 0; found.size < wanted.size; offset += PAGE_LIMIT) {
    const page = await call(config, "GET", `/api/v1/admin/fast-track-cards?type=${encodeURIComponent(type)}&isLinked=false&offset=${offset}&limit=${PAGE_LIMIT}`);
    if (typeof page === "string") return { data: null, error: page };
    if (page.status >= 400) return { data: null, error: messageOf(page.body, page.status) };
    const data = page.body.data;
    const rows = Array.isArray(data) ? data : Array.isArray(obj(data).results) ? (obj(data).results as unknown[]) : [];
    for (const row of rows) {
      const card = toCard(row, null);
      if (wanted.has(card.tid)) found.set(card.tid, card);
    }
    const total = Number(obj(data).total);
    if (rows.length < PAGE_LIMIT || (Number.isFinite(total) && offset + PAGE_LIMIT >= total)) break;
  }
  // BE từ chối cả lô khi có một TID đã mint: mint riêng các TID chưa có (một lần, tránh lặp vô hạn).
  const missing = tids.filter((tid) => !found.has(tid));
  let batchId: string | null = null;
  if (missing.length && found.size > 0) {
    const retry = await call(config, "POST", "/api/v1/admin/fast-track-cards", { type, tids: missing });
    if (typeof retry === "string") return { data: null, error: retry };
    if (retry.status < 400) {
      const data = obj(retry.body.data);
      batchId = str(data.batchId) || null;
      for (const row of Array.isArray(data.cards) ? data.cards : []) {
        const card = toCard(row, batchId);
        found.set(card.tid, card);
      }
    }
  }
  const lost = tids.filter((tid) => !found.has(tid));
  if (lost.length) return { data: null, error: `${message} Không lấy lại được thẻ cho TID: ${lost.join(", ")} (có thể đã liên kết người dùng hoặc thuộc loại khác).` };
  return { data: { batchId, cards: tids.map((tid) => found.get(tid)!), recovered: true }, error: null };
}
