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
  ParseIntPipe,
  Post,
  Put,
  Req,
  Res,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import type { UserDetailResponse, UsersResponse } from "@shared/contract.js";
import { DeviceRegistry } from "../live/device-registry.service.js";
import { CreateUserDto, EpcDto, EPC_ERROR, EPC_PATTERN, ProfileDto } from "./dto.js";
import { type CardResult, UsersService } from "./users.service.js";
import { AVATAR_MAX_BYTES, detectImageType } from "./image.js";

const NOT_FOUND = "Không tìm thấy người dùng.";

function cardError(result: Exclude<CardResult, { ok: true }>) {
  if (result.reason === "owned") {
    return new ConflictException(`Thẻ này đang thuộc về ${result.owner.name} (#${result.owner.id}).`);
  }
  return new NotFoundException(NOT_FOUND);
}

@Controller("users")
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly registry: DeviceRegistry,
  ) {}

  @Get()
  async list(): Promise<UsersResponse> {
    return { users: await this.users.listUsers(), unregistered: this.registry.unregistered() };
  }

  /** Tạo người dùng, thẻ đầu tiên không bắt buộc. */
  @Post()
  async create(@Body() body: CreateUserDto) {
    const result = await this.users.createUser(body.name, body.epc);
    if (!result.ok) throw cardError(result);
    this.registry.refreshPeople();
    return { id: result.id };
  }

  @Get(":id")
  async detail(@Param("id", ParseIntPipe) id: number): Promise<UserDetailResponse> {
    const detail = await this.users.getDetail(id);
    if (!detail) throw new NotFoundException(NOT_FOUND);
    return { ...detail, unregistered: this.registry.unregistered() };
  }

  @Put(":id")
  async update(@Param("id", ParseIntPipe) id: number, @Body() body: ProfileDto) {
    if (!(await this.users.updateProfile(id, body))) throw new NotFoundException(NOT_FOUND);
    this.registry.refreshPeople();
    return { ok: true };
  }

  /** Xoá mềm: lịch sử điểm danh được giữ, các thẻ được gỡ. */
  @Delete(":id")
  async remove(@Param("id", ParseIntPipe) id: number) {
    if (!(await this.users.removeUser(id))) throw new NotFoundException(NOT_FOUND);
    this.registry.refreshPeople();
    return { ok: true };
  }

  /** Nhận thẳng nội dung ảnh (Content-Type image/jpeg, image/png hoặc image/webp). */
  @Put(":id/avatar")
  async setAvatar(@Param("id", ParseIntPipe) id: number, @Req() request: Request) {
    const body: unknown = request.body;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new BadRequestException("Chưa có ảnh.");
    if (body.length > AVATAR_MAX_BYTES) throw new BadRequestException("Ảnh quá lớn, tối đa 2 MB.");
    // Kiểm tra nội dung thật của file, không tin Content-Type do trình duyệt gửi.
    const type = detectImageType(body);
    if (!type) throw new UnsupportedMediaTypeException("Chỉ nhận ảnh JPEG, PNG hoặc WebP.");
    if (!(await this.users.setAvatar(id, body, type))) throw new NotFoundException(NOT_FOUND);
    return { ok: true };
  }

  @Get(":id/avatar")
  async avatar(@Param("id", ParseIntPipe) id: number, @Res() response: Response) {
    const avatar = await this.users.getAvatar(id);
    if (!avatar) throw new NotFoundException("Người dùng chưa có ảnh.");
    response.set({
      "Content-Type": avatar.type,
      // URL ảnh có kèm phiên bản nên lưu cache lâu được, đổi ảnh thì URL đổi theo.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    });
    response.send(avatar.avatar);
  }

  @Delete(":id/avatar")
  async removeAvatar(@Param("id", ParseIntPipe) id: number) {
    if (!(await this.users.removeAvatar(id))) throw new NotFoundException(NOT_FOUND);
    return { ok: true };
  }

  @Post(":id/cards")
  @HttpCode(200)
  async addCard(@Param("id", ParseIntPipe) id: number, @Body() body: EpcDto) {
    const result = await this.users.addCard(id, body.epc);
    if (!result.ok) throw cardError(result);
    this.registry.refreshPeople();
    return { ok: true };
  }

  @Delete(":id/cards/:epc")
  async removeCard(@Param("id", ParseIntPipe) id: number, @Param("epc") raw: string) {
    const epc = raw.toUpperCase();
    if (!EPC_PATTERN.test(epc)) throw new ConflictException(EPC_ERROR);
    if (!(await this.users.removeCard(id, epc))) throw new NotFoundException("Người dùng không có thẻ này.");
    this.registry.refreshPeople();
    return { ok: true };
  }
}
