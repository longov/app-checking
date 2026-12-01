import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module.js";
import { AttendanceController } from "./data/attendance.controller.js";
import { DataModule } from "./data/data.module.js";
import { UsersController } from "./data/users.controller.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthController } from "./health.controller.js";
import { LiveModule } from "./live/live.module.js";

@Module({
  imports: [DatabaseModule, AuthModule, DataModule, LiveModule],
  controllers: [UsersController, AttendanceController, HealthController],
})
export class AppModule {}
