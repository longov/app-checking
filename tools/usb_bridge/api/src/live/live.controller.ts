import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { IsIn } from "class-validator";
import type { Request, Response } from "express";
import type { Command, LiveEvent } from "@shared/contract.js";
import { DeviceRegistry } from "./device-registry.service.js";
import { SettingsDto } from "./settings.js";

const COMMANDS: Command[] = [
  "start",
  "stop",
  "status",
  "settings",
  "checkin on",
  "checkin off",
  "mode off",
  "mode toggle",
  "mode checkin",
  "mode checkout",
];
const KEEPALIVE_MS = 15000;
/** Trình duyệt đọc không kịp thì ngắt, EventSource sẽ tự nối lại và nhận snapshot mới. */
const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

class CommandDto {
  @IsIn(COMMANDS, { message: "Lệnh không hợp lệ." })
  command: Command;
}

@Controller("live")
export class LiveController {
  constructor(private readonly registry: DeviceRegistry) {}

  @Get("events")
  events(@Req() request: Request, @Res() response: Response) {
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      // no-transform để proxy không nén và giữ lại sự kiện.
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const write = (text: string) => {
      if (response.writableLength > MAX_BUFFERED_BYTES) {
        cleanup();
        response.end();
        return;
      }
      response.write(text);
    };
    const send = (event: LiveEvent) => write(`data: ${JSON.stringify(event)}\n\n`);
    send({ kind: "snapshot", devices: this.registry.snapshot(), attendance: this.registry.recentAttendance() });
    const subscription = this.registry.events.subscribe(send);
    const keepalive = setInterval(() => write(": keepalive\n\n"), KEEPALIVE_MS);
    const cleanup = () => {
      clearInterval(keepalive);
      subscription.unsubscribe();
    };
    request.on("close", cleanup);
  }

  @Post("devices/:id/command")
  @HttpCode(200)
  command(@Param("id") id: string, @Body() body: CommandDto) {
    const result = this.registry.command(id, body.command);
    if (result === "not_found") throw new NotFoundException("Không tìm thấy máy quét.");
    if (result === "offline") throw new ConflictException("Máy quét đang mất kết nối.");
    return { ok: true };
  }

  /** Ghi cài đặt đầu đọc, chỉ gửi những mục cần đổi. Kết quả về qua sự kiện device. */
  @Post("devices/:id/settings")
  @HttpCode(200)
  settings(@Param("id") id: string, @Body() body: SettingsDto) {
    const result = this.registry.applySettings(id, body);
    if (result === "not_found") throw new NotFoundException("Không tìm thấy máy quét.");
    if (result === "offline") throw new ConflictException("Máy quét đang mất kết nối.");
    if (result === "busy") throw new ConflictException("Dừng quét trước khi đổi cài đặt.");
    if (result === "empty") throw new BadRequestException("Không có cài đặt nào thay đổi.");
    if (typeof result === "object") throw new BadRequestException(result.error);
    return { ok: true };
  }

  @Post("devices/:id/clear")
  @HttpCode(200)
  clear(@Param("id") id: string) {
    if (!this.registry.clear(id)) throw new NotFoundException("Không tìm thấy máy quét.");
    return { ok: true };
  }

  /** Tắt điểm danh, xoá thẻ, log và các lượt điểm danh gần đây của máy quét. */
  @Post("devices/:id/reset")
  @HttpCode(200)
  reset(@Param("id") id: string) {
    if (!this.registry.reset(id)) throw new NotFoundException("Không tìm thấy máy quét.");
    return { ok: true };
  }

  /** Bỏ máy quét đã mất kết nối khỏi danh sách. */
  @Delete("devices/:id")
  forget(@Param("id") id: string) {
    if (!this.registry.forget(id)) throw new ConflictException("Chỉ bỏ được máy quét đã mất kết nối.");
    return { ok: true };
  }
}
