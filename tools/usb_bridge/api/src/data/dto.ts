import { Transform, Type } from "class-transformer";
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from "class-validator";
import type { AttendanceStatus } from "@shared/contract.js";

export const EPC_PATTERN = /^[0-9A-F]{4,64}$/;
export const EPC_ERROR = "EPC phải là chuỗi hex, ví dụ E200001A530100392090102F.";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[0-9+().\s-]{6,30}$/;

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);
/** EPC bỏ khoảng trắng, đổi sang chữ hoa; chuỗi rỗng coi như không nhập. */
const normalizeEpc = ({ value }: { value: unknown }) => {
  if (typeof value !== "string") return value;
  const epc = value.replace(/\s/g, "").toUpperCase();
  return epc === "" ? undefined : epc;
};

export class EpcDto {
  @Transform(normalizeEpc)
  @IsString({ message: EPC_ERROR })
  @Matches(EPC_PATTERN, { message: EPC_ERROR })
  epc: string;
}

export class CreateUserDto {
  @Transform(trim)
  @IsString({ message: "Họ tên không được để trống." })
  @IsNotEmpty({ message: "Họ tên không được để trống." })
  @MaxLength(100, { message: "Họ tên dài quá 100 ký tự." })
  name: string;

  @IsOptional()
  @Transform(normalizeEpc)
  @IsString({ message: EPC_ERROR })
  @Matches(EPC_PATTERN, { message: EPC_ERROR })
  epc?: string;
}

export class ProfileDto {
  @Transform(trim)
  @IsString({ message: "Họ tên không được để trống." })
  @IsNotEmpty({ message: "Họ tên không được để trống." })
  @MaxLength(100, { message: "Họ tên dài quá 100 ký tự." })
  name: string;

  @Transform(trim)
  @IsString()
  @MaxLength(50, { message: "Mã nhân viên dài quá 50 ký tự." })
  employeeCode = "";

  @Transform(trim)
  @IsString()
  @MaxLength(100, { message: "Phòng ban dài quá 100 ký tự." })
  department = "";

  @Transform(trim)
  @IsString()
  @MaxLength(100, { message: "Chức vụ dài quá 100 ký tự." })
  title = "";

  @Transform(trim)
  @IsString()
  @ValidateIf((dto: ProfileDto) => dto.phone !== "")
  @Matches(PHONE_PATTERN, { message: "Điện thoại chỉ gồm số và các ký tự + ( ) - ." })
  phone = "";

  @Transform(trim)
  @IsString()
  @MaxLength(100, { message: "Email dài quá 100 ký tự." })
  @ValidateIf((dto: ProfileDto) => dto.email !== "")
  @Matches(EMAIL_PATTERN, { message: "Email không đúng định dạng." })
  email = "";

  @Transform(trim)
  @IsString()
  @MaxLength(1000, { message: "Ghi chú dài quá 1000 ký tự." })
  note = "";
}

export class HistoryQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  user?: number;

  @IsOptional()
  @IsIn(["checkin", "checkout"])
  status?: AttendanceStatus;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  from?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  to?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit = 100;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset = 0;
}
