import type { InventoryMode, ReaderSettings, Region, SetCommand, SettingsPatch } from "@shared/contract.js";

/**
 * Bản cho agent của api/src/live/settings.ts: shared chỉ chứa type nên phần chạy được phải chép riêng.
 * Sửa một bên thì sửa cả bên kia.
 */
const REGIONS: Region[] = [1, 2, 4, 8, 22, 50, 51, 52, 128];
const INVENTORY_MODES: InventoryMode[] = ["epc", "epc_tid", "epc_tid_user"];
const DEFAULT_USER_LENGTH = 6;

const intIn = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

/** Kiểm tra cài đặt app gửi lên. */
export function parseSettings(value: unknown): ReaderSettings | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const bool = (key: string) => (typeof raw[key] === "boolean" ? (raw[key] as boolean) : null);
  return {
    power: intIn(raw.power, 1, 33),
    region: REGIONS.find((region) => region === raw.region) ?? null,
    protocol: intIn(raw.protocol, 0, 3),
    rfLink: intIn(raw.rfLink, 0, 3),
    session: intIn(raw.session, 0, 3),
    target: intIn(raw.target, 0, 2),
    inventory: INVENTORY_MODES.find((mode) => mode === raw.inventory) ?? null,
    userOffset: intIn(raw.userOffset, 0, 255),
    userLength: intIn(raw.userLength, 0, 32),
    fastId: bool("fastId"),
    tagFocus: bool("tagFocus"),
  };
}

/**
 * Đổi phần cài đặt muốn đổi thành các lệnh "set" cho app.
 * @returns thông báo lỗi nếu giá trị sai hoặc thiếu giá trị hiện tại để ghép.
 */
export function settingsCommands(input: unknown, current: ReaderSettings | null): SetCommand[] | string {
  if (typeof input !== "object" || input === null) return "Cài đặt không hợp lệ.";
  const patch = input as SettingsPatch;
  const commands: SetCommand[] = [];
  const has = (key: keyof SettingsPatch) => patch[key] !== undefined && patch[key] !== null;
  if (has("power")) {
    if (intIn(patch.power, 1, 30) === null) return "Công suất từ 1 tới 30.";
    commands.push(`set power ${patch.power}`);
  }
  if (has("region")) {
    if (!REGIONS.includes(patch.region as Region)) return "Vùng tần số không hợp lệ.";
    commands.push(`set region ${patch.region}`);
  }
  if (has("protocol")) {
    if (intIn(patch.protocol, 0, 3) === null) return "Giao thức không hợp lệ.";
    commands.push(`set protocol ${patch.protocol}`);
  }
  if (has("rfLink")) {
    if (intIn(patch.rfLink, 0, 3) === null) return "Tham số liên kết không hợp lệ.";
    commands.push(`set rfLink ${patch.rfLink}`);
  }
  if (has("session") || has("target")) {
    const session = intIn(patch.session ?? current?.session, 0, 3);
    const target = intIn(patch.target ?? current?.target, 0, 2);
    if (session === null || target === null) return "Chưa đọc được session và target hiện tại, hãy đọc cài đặt trước.";
    commands.push(`set session ${session} ${target}`);
  }
  if (has("inventory")) {
    if (!INVENTORY_MODES.includes(patch.inventory as InventoryMode)) return "Chế độ đọc không hợp lệ.";
    if (patch.inventory === "epc_tid_user") {
      const offset = intIn(patch.userOffset ?? current?.userOffset ?? 0, 0, 255);
      const length = intIn(patch.userLength ?? (current?.userLength || DEFAULT_USER_LENGTH), 1, 32);
      if (offset === null || length === null) return "Vùng User: vị trí 0 tới 255, độ dài 1 tới 32 word.";
      commands.push(`set inventory epc_tid_user ${offset} ${length}`);
    } else {
      commands.push(`set inventory ${patch.inventory}`);
    }
  }
  for (const key of ["fastId", "tagFocus"] as const) {
    if (!has(key)) continue;
    if (typeof patch[key] !== "boolean") return `${key} không hợp lệ.`;
    commands.push(`set ${key} ${patch[key] ? 1 : 0}`);
  }
  return commands;
}
