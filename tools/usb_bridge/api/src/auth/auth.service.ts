import { Injectable } from "@nestjs/common";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { config } from "../config.js";

export const SESSION_COOKIE = "uhf_session";
export const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

const digest = (value: string) => createHash("sha256").update(value).digest();
const sign = (payload: string) => createHmac("sha256", config.sessionSecret).update(payload).digest("base64url");

@Injectable()
export class AuthService {
  private readonly attempts = new Map<string, { count: number; since: number }>();

  /** @returns false nếu sai mật khẩu, null nếu thử sai quá nhiều lần. */
  checkPassword(password: string, client: string): boolean | null {
    const now = Date.now();
    const entry = this.attempts.get(client);
    if (entry && now - entry.since < LOGIN_WINDOW_MS && entry.count >= LOGIN_MAX_ATTEMPTS) return null;
    // So sánh hash có độ dài cố định để không lộ thông tin qua thời gian phản hồi.
    const ok = timingSafeEqual(digest(password), digest(config.adminPassword));
    if (ok) {
      this.attempts.delete(client);
    } else if (!entry || now - entry.since >= LOGIN_WINDOW_MS) {
      this.attempts.set(client, { count: 1, since: now });
    } else {
      entry.count += 1;
    }
    return ok;
  }

  createSession(now = Date.now()) {
    const expires = String(now + SESSION_MS);
    return `${expires}.${sign(`admin.${expires}`)}`;
  }

  isValidSession(token: string | undefined) {
    if (!token) return false;
    const [expires, signature] = token.split(".");
    if (!expires || !signature || Number(expires) < Date.now()) return false;
    const expected = Buffer.from(sign(`admin.${expires}`));
    const actual = Buffer.from(signature);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  isValidDeviceToken(token: string | undefined) {
    if (!config.deviceToken) return true;
    return token !== undefined && timingSafeEqual(digest(token), digest(config.deviceToken));
  }
}

export function readCookie(header: string | undefined, name: string) {
  for (const part of header?.split(";") ?? []) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
  return undefined;
}
