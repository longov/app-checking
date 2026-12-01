import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { WsAdapter } from "@nestjs/platform-ws";
import { AppModule } from "./app.module.js";
import { ErrorFilter } from "./common/error.filter.js";
import { config } from "./config.js";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Lấy IP thật của trình duyệt khi đứng sau reverse proxy, dùng cho giới hạn số lần đăng nhập sai.
  app.set("trust proxy", "loopback, uniquelocal");
  app.useWebSocketAdapter(new WsAdapter(app));
  // Ảnh đại diện gửi thẳng dạng nhị phân; giới hạn rộng hơn 2 MB một chút để báo lỗi rõ ràng ở controller.
  app.useBodyParser("raw", { type: ["image/jpeg", "image/png", "image/webp"], limit: "3mb" });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();
  await app.listen(config.port, "0.0.0.0");
}
await bootstrap();
