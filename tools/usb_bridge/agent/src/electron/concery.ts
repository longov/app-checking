import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * API của Concery. Tra cứu profile/thẻ: ADMIN_API.md ở gốc repo. Quét ở cổng và nhật ký ra/vào:
 * docs/fast-track-gate-scan.md. Token chỉ ở main process, giao diện không thấy.
 * Cấu hình nằm trong concery.json cạnh build-config.json, file này không commit.
 */
export interface ConceryConfig {
  baseUrl: string;
  appToken: string;
  deviceToken: string;
}

const TIMEOUT_MS = 10_000;
const CARD_STATUSES = ["unclaimed", "active", "revoked"] as const;

/** Đọc concery.json, null nếu không có hoặc thiếu trường. */
export function loadConcery(appDir: string): ConceryConfig | null {
  try {
    const value = JSON.parse(readFileSync(path.join(appDir, "concery.json"), "utf8")) as Partial<ConceryConfig>;
    const { baseUrl, appToken, deviceToken } = value;
    if (typeof baseUrl !== "string" || typeof appToken !== "string" || typeof deviceToken !== "string") return null;
    const url = new URL(baseUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return { baseUrl: url.origin, appToken: appToken.trim(), deviceToken: deviceToken.trim() };
  } catch {
    return null;
  }
}

export type ConceryResult<T = unknown> = { data: T; error: null } | { data: null; error: string };

/** Mã cổng gửi trong X-Device-Id: 1–64 ký tự chữ, số, `_`, `-`. */
const DEVICE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ConceryQuery =
  | { kind: "users" }
  | { kind: "user"; id: number }
  | { kind: "cards"; status?: (typeof CARD_STATUSES)[number] }
  | { kind: "checkins"; deviceId: string; eventId?: string; limit?: number };

/** Kiểm tra truy vấn từ giao diện, chỉ cho các API trong ADMIN_API.md. */
export function parseQuery(input: unknown): ConceryQuery | null {
  if (!input || typeof input !== "object") return null;
  const value = input as Record<string, unknown>;
  switch (value.kind) {
    case "users":
      return { kind: "users" };
    case "user":
      return Number.isInteger(value.id) && (value.id as number) > 0 ? { kind: "user", id: value.id as number } : null;
    case "cards": {
      if (value.status === undefined || value.status === "") return { kind: "cards" };
      const status = CARD_STATUSES.find((item) => item === value.status);
      return status ? { kind: "cards", status } : null;
    }
    case "checkins": {
      const deviceId = typeof value.deviceId === "string" ? value.deviceId.trim() : "";
      if (!DEVICE_ID.test(deviceId)) return null;
      const eventId = typeof value.eventId === "string" ? value.eventId.trim() : "";
      if (eventId && !UUID.test(eventId)) return null;
      const query: ConceryQuery = { kind: "checkins", deviceId, ...(eventId ? { eventId } : {}) };
      if (value.limit === undefined) return query;
      const limit = Number(value.limit);
      return Number.isInteger(limit) && limit >= 1 && limit <= 100 ? { ...query, limit } : null;
    }
    default:
      return null;
  }
}

export async function conceryGet(config: ConceryConfig, query: ConceryQuery): Promise<ConceryResult> {
  let pathname: string;
  let headers: Record<string, string>;
  const app = { "X-App-Token": config.appToken };
  switch (query.kind) {
    case "users":
      [pathname, headers] = ["/api/app/users", app];
      break;
    case "user":
      [pathname, headers] = [`/api/app/users/${query.id}`, app];
      break;
    case "cards":
      [pathname, headers] = [`/api/app/cards${query.status ? `?status=${query.status}` : ""}`, app];
      break;
    case "checkins": {
      const params = new URLSearchParams({ offset: "0", limit: String(query.limit ?? 20) });
      if (query.eventId) params.set("eventId", query.eventId);
      [pathname, headers] = [`/api/v1/fast-track-checkins?${params}`, deviceHeaders(config, query.deviceId)];
      break;
    }
  }
  try {
    const response = await fetch(config.baseUrl + pathname, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 401 || response.status === 403) return { data: null, error: "Token Concery không đúng." };
    if (response.status === 404) return { data: null, error: "Không tìm thấy." };
    if (!response.ok) return { data: null, error: `Concery trả lỗi ${response.status}.` };
    const body = await response.json();
    if (query.kind === "checkins") return { data: toCheckins(body), error: null };
    return { data: body, error: null };
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    return { data: null, error: timeout ? "Concery không phản hồi." : "Không kết nối được Concery." };
  }
}

function deviceHeaders(config: ConceryConfig, deviceId: string): Record<string, string> {
  return { "X-Device-Token": config.deviceToken, "X-Device-Id": deviceId };
}

/**
 * GET /api/v1/fast-track-checkins trả { data: { results: [...] } } dạng camelCase. Đổi về mảng như bảng
 * lịch sử của giao diện đang dùng (device_id, user_id).
 */
function toCheckins(body: unknown) {
  const results = (body as { data?: { results?: unknown } } | null)?.data?.results;
  if (!Array.isArray(results)) return [];
  return results.map((row: Record<string, unknown>) => ({
    id: row.id,
    direction: row.direction,
    device_id: row.deviceId,
    at: row.at,
    user_id: row.userId,
    name: row.name ?? "",
    tid: row.tid,
  }));
}

// ---------- Check-in / checkout (docs/fast-track-gate-scan.md) ----------

export type ScanResultCode =
  | "checked_in"
  | "checked_out"
  | "duplicate"
  | "already_checked_in"
  | "not_checked_in"
  | "no_ticket"
  | "card_type_not_valid"
  | "revoked"
  | "not_issued"
  | "epc_mismatch";
/**
 * Không phải từ server, app tự đặt và không gửi:
 * still_present: thẻ vẫn nằm trong vùng quét hơn 10 giây sau lượt gửi;
 * password_mismatch: bật đối chiếu mà không đọc được Reserved khớp mật khẩu (nghi thẻ giả).
 */
export type LocalResultCode = "still_present" | "password_mismatch";

/** Chế độ của máy, gửi lên server làm action: in = checkin, out = checkout. */
export type ConceryMode = "in" | "out";
const ACTION: Record<ConceryMode, "checkin" | "checkout"> = { in: "checkin", out: "checkout" };

export interface ScanUser {
  id: string;
  name: string | null;
  /** Số điện thoại đã KYC (E.164), null nếu chưa KYC. */
  phone: string | null;
  email: string | null;
  /** Mã vé fast-track, dạng CNC-0001; null khi kết quả không kèm vé. */
  ticketCode: string | null;
  /** Khu vực, không có zone thì là tên loại vé; null khi kết quả không kèm vé. */
  seatZone: string | null;
}

/** Một lượt gửi lên Concery, giao diện hiện theo result. error khác null khi không gọi được API. */
export interface ScanEntry {
  id: number;
  tid: string;
  epc: string;
  deviceId: string;
  eventId: string;
  mode: ConceryMode;
  /** Giờ máy tính gửi (ms). */
  sentAt: number;
  result: ScanResultCode | LocalResultCode | null;
  user: ScanUser | null;
  /** Với still_present: thẻ đã nằm trong vùng quét bao lâu (ms) kể từ lượt gửi. */
  presentMs: number | null;
  /** Giờ server ghi nhận, ISO UTC. */
  at: string | null;
  /** Với already_checked_in: lúc người này đã check-in, ISO UTC. */
  checkedInAt: string | null;
  /** Đối chiếu mật khẩu Reserved: true khớp, false không khớp, null nếu không bật. */
  passwordOk: boolean | null;
  error: string | null;
}

/**
 * Bật đối chiếu thì chờ tối đa khoảng này từ lúc thấy thẻ để có một lần đọc Reserved khớp:
 * quét lặp không phải lần đọc nào cũng đọc được Reserved.
 */
const VERIFY_MS = 2_000;

/** Cùng thẻ, cùng sự kiện, cùng hành động trong 5 giây server trả duplicate, nên không gửi lại sớm hơn. */
const RESEND_MS = 5_000;
/** Thẻ vẫn nằm trong vùng quét quá khoảng này sau lượt gửi thì cảnh báo một lần. */
const STILL_PRESENT_MS = 10_000;
/**
 * Không thấy thẻ quá khoảng này thì coi như thẻ đã rời vùng quét. Đo trên C5 ở 10 dBm: thẻ nằm yên
 * vẫn có lúc 3,3 giây không đọc được, nên 2 giây là quá ngắn.
 */
const ABSENT_MS = 5_000;
const ENTRY_LIMIT = 100;

/** Gửi lượt quét lên Concery khi bật: thẻ vừa vào vùng quét thì gửi, thẻ nằm lì thì không gửi lại. */
export class ConceryCheckin {
  enabled = false;
  deviceId = "";
  /** Session id (UUID) của sự kiện cổng đang phục vụ, gửi làm eventId. */
  eventId = "";
  mode: ConceryMode = "in";
  /** Access password 8 hex phải khớp trong vùng Reserved của thẻ, rỗng là không đối chiếu. */
  password = "";
  /** Thẻ mới thấy, đang chờ một lần đọc Reserved khớp. */
  private pending = new Map<string, NodeJS.Timeout>();
  readonly entries: ScanEntry[] = [];
  /**
   * Mỗi thẻ và hành động (tid|epc|mode): lần gửi gần nhất, lần cuối đọc thấy, đã cảnh báo chưa, người của lượt gửi.
   * Tách theo hành động giống luật duplicate của server, nên đổi sang Check-out thì thẻ đang nằm sẵn vẫn được gửi.
   */
  private lastSent = new Map<string, { at: number; seen: number; warned: boolean; user: ScanUser | null }>();
  private nextId = 1;

  constructor(
    private readonly config: ConceryConfig,
    private readonly onEntry: (entry: ScanEntry) => void,
  ) {}

  configure(input: unknown) {
    const value = (input ?? {}) as Record<string, unknown>;
    this.enabled = value.enabled === true;
    this.deviceId = typeof value.deviceId === "string" ? value.deviceId.trim().slice(0, 64) : "";
    this.eventId = typeof value.eventId === "string" ? value.eventId.trim().toLowerCase() : "";
    this.mode = value.mode === "out" ? "out" : "in";
    const password = typeof value.password === "string" ? value.password.trim().toUpperCase() : "";
    this.password = /^[0-9A-F]{8}$/.test(password) ? password : "";
    if (!this.enabled) this.reset();
  }

  clear() {
    this.entries.length = 0;
    this.reset();
  }

  private reset() {
    this.lastSent.clear();
    for (const timer of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
  }

  /**
   * Gọi mỗi lần đọc được thẻ. Thẻ chưa có TID (máy không quét EPC + TID) thì bỏ qua.
   * @param reserved Reserved của lần đọc này (kill + access, 16 hex), rỗng nếu lần này không đọc được.
   */
  onTag(tid: string, epc: string, reserved = "") {
    if (!this.enabled || !tid || !epc) return;
    const mode = this.mode;
    const key = `${tid}|${epc}|${mode}`;
    const now = Date.now();
    const last = this.lastSent.get(key);
    if (last) {
      const stillThere = now - last.seen < ABSENT_MS;
      last.seen = now;
      if (stillThere) {
        // Thẻ chưa rời vùng quét: không gửi lại (check-in lại sẽ bị từ chối), quá 10 giây thì cảnh báo một lần.
        if (!last.warned && now - last.at >= STILL_PRESENT_MS) {
          last.warned = true;
          this.push({ ...this.blank(tid, epc, mode, now), result: "still_present", user: last.user, presentMs: now - last.at });
        }
        return;
      }
      // Thẻ rời đi rồi quay lại quá nhanh: server cũng trả duplicate.
      if (now - last.at < RESEND_MS) return;
    }
    if (!this.password) {
      this.lastSent.set(key, { at: now, seen: now, warned: false, user: null });
      void this.send(tid, epc, mode, now, null);
      return;
    }
    // Đối chiếu: access password (word 2-3 của Reserved) phải khớp. Đọc được Reserved bằng mật khẩu đó đã là khớp,
    // so thêm giá trị cho chắc.
    if (reserved.length >= 16 && reserved.slice(8, 16).toUpperCase() === this.password) {
      clearTimeout(this.pending.get(key));
      this.pending.delete(key);
      this.lastSent.set(key, { at: now, seen: now, warned: false, user: null });
      void this.send(tid, epc, mode, now, true);
      return;
    }
    if (this.pending.has(key)) return;
    this.pending.set(
      key,
      setTimeout(() => {
        this.pending.delete(key);
        const at = Date.now();
        // Coi như đã xử lý lượt này: thẻ nằm lì thì không báo lại, rời đi rồi quay lại thì đối chiếu lại.
        this.lastSent.set(key, { at, seen: at, warned: true, user: null });
        this.push({ ...this.blank(tid, epc, mode, at), result: "password_mismatch", passwordOk: false });
      }, VERIFY_MS),
    );
  }

  private async send(tid: string, epc: string, mode: ConceryMode, sentAt: number, passwordOk: boolean | null) {
    const key = `${tid}|${epc}|${mode}`;
    const entry = { ...this.blank(tid, epc, mode, sentAt), passwordOk };
    if (!DEVICE_ID.test(this.deviceId)) entry.error = "device_id phải 1–64 ký tự, chỉ gồm chữ, số, _ và -.";
    else if (!UUID.test(this.eventId)) entry.error = "Chưa nhập eventId (UUID của sự kiện).";
    if (entry.error) {
      // Lỗi cấu hình: giữ lastSent để thẻ nằm lì không báo lỗi lại ở mỗi lần đọc.
      this.push(entry);
      return;
    }
    const body = { tid, epc, action: ACTION[mode], eventId: this.eventId };
    try {
      const response = await fetch(`${this.config.baseUrl}/api/v1/fast-track-scans`, {
        method: "POST",
        headers: { ...deviceHeaders(this.config, this.deviceId), "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 401 || response.status === 403) entry.error = "Token hoặc device_id không đúng.";
      else if (response.status === 503) entry.error = "Hệ thống vé tạm thời không phản hồi, quét lại.";
      else if (!response.ok) entry.error = `Concery trả lỗi ${response.status}.`;
      else {
        const { data } = (await response.json()) as {
          data?: { result?: unknown; user?: unknown; at?: unknown; checkedInAt?: unknown } | null;
        };
        entry.result = typeof data?.result === "string" ? (data.result as ScanResultCode) : null;
        entry.user = data?.user && typeof data.user === "object" ? (data.user as ScanUser) : null;
        entry.at = typeof data?.at === "string" ? data.at : null;
        entry.checkedInAt = typeof data?.checkedInAt === "string" ? data.checkedInAt : null;
        if (!entry.result) entry.error = "Concery trả dữ liệu lạ.";
      }
    } catch (error) {
      const timeout = error instanceof Error && error.name === "TimeoutError";
      entry.error = timeout ? "Concery không phản hồi." : "Không kết nối được Concery.";
    }
    // Lỗi mạng hoặc 503 thì cho gửi lại ở lần đọc sau thay vì chờ hết khoảng chặn lặp.
    if (entry.error) this.lastSent.delete(key);
    const last = this.lastSent.get(key);
    if (last && last.at === sentAt) last.user = entry.user;
    this.push(entry);
  }

  private blank(tid: string, epc: string, mode: ConceryMode, sentAt: number): ScanEntry {
    return {
      id: this.nextId++,
      tid,
      epc,
      deviceId: this.deviceId,
      eventId: this.eventId,
      mode,
      sentAt,
      result: null,
      user: null,
      presentMs: null,
      at: null,
      checkedInAt: null,
      passwordOk: null,
      error: null,
    };
  }

  private push(entry: ScanEntry) {
    this.entries.unshift(entry);
    if (this.entries.length > ENTRY_LIMIT) this.entries.pop();
    this.onEntry(entry);
  }
}
