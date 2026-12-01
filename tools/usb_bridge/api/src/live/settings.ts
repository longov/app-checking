import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min } from "class-validator";
import type { InventoryMode, ReaderSettings, Region, SetCommand, SettingsPatch } from "@shared/contract.js";

export const REGIONS: Region[] = [1, 2, 4, 8, 22, 50, 51, 52, 128];
const INVENTORY_MODES: InventoryMode[] = ["epc", "epc_tid", "epc_tid_user"];
const DEFAULT_USER_LENGTH = 6;

/** Cài đặt web gửi lên, chỉ những mục muốn đổi. */
export class SettingsDto implements SettingsPatch {
  @IsOptional()
  @IsInt({ message: "Công suất phải là số nguyên." })
  @Min(1, { message: "Công suất từ 1 tới 30." })
  @Max(30, { message: "Công suất từ 1 tới 30." })
  power?: number;

  @IsOptional()
  @IsIn(REGIONS, { message: "Vùng tần số không hợp lệ." })
  region?: Region;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3, { message: "Giao thức không hợp lệ." })
  protocol?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3, { message: "Tham số liên kết không hợp lệ." })
  rfLink?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3, { message: "Session từ S0 tới S3." })
  session?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2, { message: "Target là A, B hoặc AB." })
  target?: number;

  @IsOptional()
  @IsIn(INVENTORY_MODES, { message: "Chế độ đọc không hợp lệ." })
  inventory?: InventoryMode;

  @IsOptional()
  @IsInt()
  @Min(0, { message: "Vị trí vùng User từ 0 tới 255." })
  @Max(255, { message: "Vị trí vùng User từ 0 tới 255." })
  userOffset?: number;

  @IsOptional()
  @IsInt()
  @Min(1, { message: "Độ dài vùng User từ 1 tới 32 word." })
  @Max(32, { message: "Độ dài vùng User từ 1 tới 32 word." })
  userLength?: number;

  @IsOptional()
  @IsBoolean()
  fastId?: boolean;

  @IsOptional()
  @IsBoolean()
  tagFocus?: boolean;
}

/**
 * Đổi phần cài đặt muốn đổi thành các lệnh "set" cho app, mỗi lệnh một dòng ngắn để vừa gói Bluetooth.
 * Mục đi theo cặp mà thiếu một nửa thì lấy giá trị hiện tại của máy.
 * @returns thông báo lỗi nếu thiếu giá trị hiện tại để ghép.
 */
export function settingsCommands(patch: SettingsPatch, current: ReaderSettings | null): SetCommand[] | string {
  const commands: SetCommand[] = [];
  if (patch.power !== undefined && patch.power !== null) commands.push(`set power ${patch.power}`);
  if (patch.region !== undefined && patch.region !== null) commands.push(`set region ${patch.region}`);
  if (patch.protocol !== undefined && patch.protocol !== null) commands.push(`set protocol ${patch.protocol}`);
  if (patch.rfLink !== undefined && patch.rfLink !== null) commands.push(`set rfLink ${patch.rfLink}`);
  if (patch.session != null || patch.target != null) {
    const session = patch.session ?? current?.session;
    const target = patch.target ?? current?.target;
    if (session == null || target == null) return "Chưa đọc được session và target hiện tại, hãy đọc cài đặt trước.";
    commands.push(`set session ${session} ${target}`);
  }
  if (patch.inventory != null) {
    if (patch.inventory === "epc_tid_user") {
      const offset = patch.userOffset ?? current?.userOffset ?? 0;
      const length = patch.userLength ?? current?.userLength ?? DEFAULT_USER_LENGTH;
      commands.push(`set inventory epc_tid_user ${offset} ${length || DEFAULT_USER_LENGTH}`);
    } else {
      commands.push(`set inventory ${patch.inventory}`);
    }
  }
  if (patch.fastId != null) commands.push(`set fastId ${patch.fastId ? 1 : 0}`);
  if (patch.tagFocus != null) commands.push(`set tagFocus ${patch.tagFocus ? 1 : 0}`);
  return commands;
}

/** Kiểm tra cài đặt app gửi lên trước khi lưu và phát cho trình duyệt. */
export function parseSettings(value: unknown): ReaderSettings | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const int = (key: string, min: number, max: number) => {
    const item = raw[key];
    return typeof item === "number" && Number.isInteger(item) && item >= min && item <= max ? item : null;
  };
  const bool = (key: string) => (typeof raw[key] === "boolean" ? (raw[key] as boolean) : null);
  return {
    power: int("power", 1, 33),
    region: REGIONS.find((region) => region === raw.region) ?? null,
    protocol: int("protocol", 0, 3),
    rfLink: int("rfLink", 0, 3),
    session: int("session", 0, 3),
    target: int("target", 0, 2),
    inventory: INVENTORY_MODES.find((mode) => mode === raw.inventory) ?? null,
    userOffset: int("userOffset", 0, 255),
    userLength: int("userLength", 0, 32),
    fastId: bool("fastId"),
    tagFocus: bool("tagFocus"),
  };
}
