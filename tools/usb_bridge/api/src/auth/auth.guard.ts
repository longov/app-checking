import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException, UnsupportedMediaTypeException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { config } from "../config.js";
import { AuthService, readCookie, SESSION_COOKIE } from "./auth.service.js";
import { IS_PUBLIC } from "./public.decorator.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** Trang lạ không gửi được các kiểu này nếu không qua preflight, nên vẫn chặn được CSRF. */
const ACCEPTED_TYPES = ["application/json", "image/jpeg", "image/png", "image/webp"];

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  canActivate(context: ExecutionContext) {
    if (context.getType() !== "http") return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (!SAFE_METHODS.has(request.method) && !request.is(ACCEPTED_TYPES)) {
      throw new UnsupportedMediaTypeException("Yêu cầu phải gửi JSON hoặc ảnh.");
    }
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic || !config.authEnabled) return true;
    if (!this.auth.isValidSession(readCookie(request.headers.cookie, SESSION_COOKIE))) {
      throw new UnauthorizedException("Cần đăng nhập.");
    }
    return true;
  }
}
