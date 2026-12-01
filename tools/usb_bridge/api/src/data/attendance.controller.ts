import { Controller, Get, Query } from "@nestjs/common";
import type { HistoryResponse } from "@shared/contract.js";
import { AttendanceService } from "./attendance.service.js";
import { HistoryQueryDto } from "./dto.js";

@Controller("attendance")
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get()
  history(@Query() query: HistoryQueryDto): Promise<HistoryResponse> {
    return this.attendance.history(query);
  }
}
