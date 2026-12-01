import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Post, Req, Res, UnauthorizedException } from "@nestjs/common";
import { IsString, MaxLength } from "class-validator";
import type { Request, Response } from "express";
import { config } from "../config.js";
import { AuthService, SESSION_COOKIE, SESSION_MS } from "./auth.service.js";
import { Public } from "./public.decorator.js";

class LoginDto {
  @IsString()
  @MaxLength(200)
  password: string;
}

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post("login")
  @HttpCode(200)
  login(@Body() body: LoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    if (!config.authEnabled) return { ok: true };
    const result = this.auth.checkPassword(body.password, request.ip ?? "unknown");
    if (result === null) throw new HttpException("Thử sai quá nhiều lần, hãy đợi 15 phút.", HttpStatus.TOO_MANY_REQUESTS);
    if (!result) throw new UnauthorizedException("Sai mật khẩu.");
    response.cookie(SESSION_COOKIE, this.auth.createSession(), {
      httpOnly: true,
      sameSite: "strict",
      secure: config.cookieSecure,
      maxAge: SESSION_MS,
      path: "/",
    });
    return { ok: true };
  }

  @Public()
  @Post("logout")
  @HttpCode(200)
  logout(@Res({ passthrough: true }) response: Response) {
    response.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  }

  /** Web dùng để biết còn đăng nhập không, và có cần đăng nhập không. */
  @Get("me")
  me() {
    return { ok: true, authEnabled: config.authEnabled };
  }
}
