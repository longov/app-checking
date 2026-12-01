import { Module } from "@nestjs/common";
import { AttendanceService } from "./attendance.service.js";
import { UsersService } from "./users.service.js";

@Module({ providers: [UsersService, AttendanceService], exports: [UsersService, AttendanceService] })
export class DataModule {}
