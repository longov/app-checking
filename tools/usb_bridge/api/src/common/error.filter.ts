import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import type { Response } from "express";

/** Mọi lỗi trả về dạng { error: "thông báo" } để giao diện hiện thẳng cho người dùng. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      // Body parser của Express báo lỗi bằng tiếng Anh khi file vượt giới hạn.
      if (exception.getStatus() === 413) {
        response.status(413).json({ error: "File quá lớn." });
        return;
      }
      const body = exception.getResponse();
      const message = typeof body === "string" ? body : (body as { message?: string | string[] }).message;
      response.status(exception.getStatus()).json({ error: Array.isArray(message) ? message[0] : message });
      return;
    }
    // Lỗi từ body parser của Express, ví dụ gửi file quá lớn.
    const status = (exception as { status?: number }).status;
    if (status === 413) {
      response.status(413).json({ error: "File quá lớn." });
      return;
    }
    if (status === 400 && (exception as { type?: string }).type === "entity.parse.failed") {
      response.status(400).json({ error: "Dữ liệu gửi lên không hợp lệ." });
      return;
    }
    this.logger.error(exception);
    response.status(500).json({ error: "Lỗi máy chủ, xem log của API." });
  }
}
