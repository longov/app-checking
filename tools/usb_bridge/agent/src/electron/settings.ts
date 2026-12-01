import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LocalTransport } from "../agent.js";

export interface AppSettings {
  /** Địa chỉ web của server, ví dụ http://10.40.0.157:8080 */
  serverUrl: string;
  token: string;
  transport: LocalTransport;
  /** Để trống thì dùng tên máy tính. */
  name: string;
}

const EMPTY: AppSettings = { serverUrl: "", token: "", transport: "usb", name: "" };

/** Server và token gắn cứng lúc đóng gói, người dùng không sửa được. */
export type FixedSettings = Pick<AppSettings, "serverUrl" | "token">;

/** Đọc build-config.json đóng gói cùng app, null nếu không có hoặc sai định dạng. */
export function loadFixed(appDir: string): FixedSettings | null {
  try {
    const value = JSON.parse(readFileSync(path.join(appDir, "build-config.json"), "utf8")) as Partial<FixedSettings>;
    if (typeof value.serverUrl !== "string" || typeof value.token !== "string" || !value.serverUrl) return null;
    return { serverUrl: value.serverUrl, token: value.token };
  } catch {
    return null;
  }
}

export function loadSettings(dir: string, fixed: FixedSettings | null = null): AppSettings {
  let saved: Partial<AppSettings> = {};
  try {
    saved = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8"));
  } catch {
    // Lần đầu chạy chưa có file.
  }
  return { ...EMPTY, ...saved, ...fixed };
}

export function saveSettings(dir: string, settings: AppSettings) {
  writeFileSync(path.join(dir, "settings.json"), JSON.stringify(settings, null, 2));
}

/** @returns cấu hình đã chuẩn hoá, hoặc thông báo lỗi để hiện cho người dùng. */
export function parseSettings(input: unknown, fixed: FixedSettings | null = null): AppSettings | string {
  const value: Record<string, unknown> = { ...((input ?? {}) as Record<string, unknown>), ...fixed };
  const text = (key: string) => (typeof value[key] === "string" ? (value[key] as string).trim() : "");
  let url: URL;
  try {
    url = new URL(text("serverUrl"));
  } catch {
    return "Địa chỉ server không hợp lệ, ví dụ http://10.40.0.157:8080";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "Địa chỉ server phải bắt đầu bằng http:// hoặc https://";
  const transport = text("transport");
  if (transport !== "usb" && transport !== "ble") return "Chọn USB hoặc Bluetooth.";
  const name = text("name");
  if (name.length > 64) return "Tên máy quét dài quá 64 ký tự.";
  const token = text("token");
  if (token.length > 200) return "Token dài quá 200 ký tự.";
  return { serverUrl: url.origin, token, transport, name };
}

/** http://host:8080 thành ws://host:8080/devices, https thành wss. */
export function deviceSocketUrl(serverUrl: string) {
  const url = new URL(serverUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/devices";
  return url.toString();
}
