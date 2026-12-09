/**
 * Kiểu dữ liệu dùng chung giữa API (NestJS), web (Next.js) và agent cạnh máy quét.
 * Chỉ chứa type để project nào cũng import được mà không phải đóng gói thêm.
 */

// ---------- Giao thức của app UHF trên máy quét: mỗi dòng là một JSON ----------

/** Quét kèm đọc Reserved (kill + access) bằng access password 8 hex, hoặc tắt đọc Reserved rồi quét. */
export type StartReservedCommand = `start reserved ${string}`;
/** Đọc/ghi vùng Reserved của một thẻ theo TID: "read reserved TID PWD", "write reserved TID PWD KILL ACCESS". */
export type ReservedCommand =
  | `read reserved ${string}`
  | `write reserved ${string}`
  | `lock reserved ${string}`
  | `unlock reserved ${string}`
  /** Ghi EPC mới cho thẻ theo TID: "write epc TID PWD EPC". */
  | `write epc ${string}`;
/** Ghi cardId (UUID) vào chip NFC DESFire: app mở tab Ghi NFC và chờ chạm thẻ. "nfc cancel" huỷ lượt đang chờ. */
export type NfcCommand = `nfc write ${string}` | "nfc cancel";
export type BridgeCommand = "start" | "start tid" | "stop" | "status" | "settings" | StartReservedCommand | ReservedCommand | SetCommand | NfcCommand;

/** Mã vùng tần số theo SDK, giống tab Cài đặt trong app. */
export type Region = 1 | 2 | 4 | 8 | 22 | 50 | 51 | 52 | 128;
export type InventoryMode = "epc" | "epc_tid" | "epc_tid_user";

/** Cài đặt đầu đọc UHF. Giá trị app không đọc được là null. */
export interface ReaderSettings {
  /** 1 tới 30 dBm. */
  power: number | null;
  region: Region | null;
  /** 0 ISO 18000-6C, 1 GB/T 29768, 2 GJB 7377.1, 3 ISO 18000-6B. */
  protocol: number | null;
  /** Chỉ số trong danh sách tham số liên kết của app, 0 tới 3. */
  rfLink: number | null;
  /** Gen2 session S0 tới S3. */
  session: number | null;
  /** Gen2 target: 0 A, 1 B, 2 AB. */
  target: number | null;
  inventory: InventoryMode | null;
  userOffset: number | null;
  userLength: number | null;
  fastId: boolean | null;
  tagFocus: boolean | null;
}

/** Những gì web gửi để đổi. session và target luôn đi cùng nhau, inventory đi cùng userOffset, userLength. */
export type SettingsPatch = Partial<Omit<ReaderSettings, "userOffset" | "userLength">> & {
  userOffset?: number;
  userLength?: number;
};

/** Một lệnh ghi cài đặt gửi xuống app, ví dụ "set power 20", "set session 1 0". */
export type SetCommand = `set ${string}`;

/**
 * Cách server ghi điểm danh khi máy quét đọc được thẻ đã gắn với người dùng.
 * off: không ghi. toggle: lần đầu check-in rồi đổi qua lại sau 30 giây.
 * checkin, checkout: chỉ ghi trạng thái đó, bỏ qua người đang ở sẵn trạng thái này.
 */
export type CheckInMode = "off" | "toggle" | "checkin" | "checkout";
/** Lệnh đổi chế độ do server xử lý, không gửi xuống app. "checkin on/off" là tên cũ của toggle/off. */
export type ModeCommand = `mode ${CheckInMode}` | "checkin on" | "checkin off";
export type Command = BridgeCommand | ModeCommand;

export interface TagMessage {
  type: "tag";
  epc: string;
  tid: string;
  user: string;
  rssi: number | null;
  count: number;
  time: string;
  /**
   * Vùng Reserved đọc kèm khi app bật "Kèm Reserved": kill (8 hex) + access (8 hex).
   * Chỉ agent trên máy tính hiện trường này; agent cắt nó đi trước khi gửi lên server.
   */
  reserved?: string;
}

export interface StatusMessage {
  type: "status";
  scanning: boolean;
}

export interface CheckInMessage {
  type: "checkin" | "checkout";
  epc: string;
  time: string;
}

export interface CheckInErrorMessage {
  type: "checkin_error";
  epc: string;
  error: string;
  code: number;
}

export interface SettingsMessage {
  type: "settings";
  settings: ReaderSettings;
  /** Cài đặt vừa ghi thành công. */
  changed?: string;
}

export interface SettingsErrorMessage {
  type: "settings_error";
  key: string;
  /** busy_scanning, set_failed, invalid_setting_value, unknown_setting, reader_unavailable. */
  error: string;
}

/** Kết quả read/write reserved. reserved là mật khẩu (kill + access, 16 hex): agent không chuyển dòng này lên server. */
export interface ReservedResultMessage {
  type: "reserved_result";
  op: "read" | "write" | "lock" | "unlock" | "epc";
  tid: string;
  /** Với op "epc": EPC đọc lại sau khi ghi, rỗng nếu không đọc được. */
  epc?: string;
  ok: boolean;
  /** Sau read/lock/unlock: vùng Reserved đang khoá đọc không; không có nếu không rõ. */
  locked?: boolean;
  /**
   * invalid_command, reader_unavailable, busy_scanning, read_failed, write_failed, verify_failed,
   * lock_failed, no_contact, zero_password.
   */
  error?: string;
  /** Đọc lại sau khi ghi (hoặc đọc), rỗng nếu không đọc được. */
  reserved: string;
  err_code?: number;
}

/** Kết quả lệnh "nfc write": chỉ dùng ở agent cạnh máy quét, không gửi lên server. */
export interface NfcResultMessage {
  type: "nfc_result";
  card_id: string;
  ok: boolean;
  /** UID chip NFC khi ghi xong. */
  uid?: string;
  /** cancelled, timeout, tag_lost, busy_scanning, app_not_in_foreground, nfc_disabled, write_error… */
  error?: string;
  message?: string;
}

export interface ErrorMessage {
  type: "error";
  message: string;
}

export type DeviceMessage =
  | TagMessage
  | StatusMessage
  | CheckInMessage
  | CheckInErrorMessage
  | SettingsMessage
  | SettingsErrorMessage
  | ReservedResultMessage
  | NfcResultMessage
  | ErrorMessage;

export type ConnectionState =
  | "starting"
  | "stopped"
  | "busy"
  | "waiting"
  | "handshake"
  | "usb_open"
  | "app_ready"
  | "scanning";

// ---------- Người dùng, thẻ, điểm danh ----------

export type AttendanceStatus = "checkin" | "checkout";

/** Người đang giữ một thẻ, kèm lần điểm danh gần nhất. */
export interface Person {
  userId: number;
  name: string;
  status: AttendanceStatus | null;
  statusAt: number | null;
}

export interface ProfileFields {
  name: string;
  employeeCode: string;
  department: string;
  title: string;
  phone: string;
  email: string;
  note: string;
}

export interface UserProfile extends ProfileFields {
  id: number;
  createdAt: number;
  /** Thời điểm đổi ảnh đại diện, null nếu chưa có ảnh. Dùng làm phiên bản trong URL ảnh. */
  avatarVersion: number | null;
}

export interface CardRow {
  epc: string;
  assignedAt: number;
}

export interface UserRow {
  id: number;
  name: string;
  avatarVersion: number | null;
  department: string;
  cards: string[];
  status: AttendanceStatus | null;
  statusAt: number | null;
}

export interface AttendanceRecord {
  id: number;
  epc: string;
  userId: number | null;
  name: string;
  status: AttendanceStatus;
  /** Tên máy quét đã ghi nhận lượt này. */
  device: string;
  at: number;
}

export interface UsersResponse {
  users: UserRow[];
  /** Thẻ vừa quét thấy trên các máy quét nhưng chưa gắn với ai. */
  unregistered: string[];
}

export interface UserDetailResponse {
  profile: UserProfile;
  status: AttendanceStatus | null;
  statusAt: number | null;
  cards: CardRow[];
  recent: AttendanceRecord[];
  total: number;
  unregistered: string[];
}

export interface HistoryResponse {
  records: AttendanceRecord[];
  total: number;
  people: { userId: number; name: string }[];
}

// ---------- Máy quét kết nối tới API qua WebSocket /devices ----------

/** usb và ble đi qua agent trên máy tính, wifi là app nối thẳng. */
export type Transport = "usb" | "ble" | "wifi";

/** Tin nhắn dạng { event, data } theo quy ước WsAdapter của NestJS. */
export type DeviceUplink =
  | { event: "hello"; data: { id: string; name: string; transport: Transport } }
  | { event: "state"; data: { state: ConnectionState } }
  | { event: "log"; data: { line: string } }
  | { event: "line"; data: { line: string } }
  /** Agent tự đổi chế độ điểm danh của chính nó. */
  | { event: "mode"; data: { mode: CheckInMode } }
  /** Agent xoá màn hình của chính nó: thẻ, log, và tắt điểm danh. */
  | { event: "clear"; data?: Record<string, never> };

export type DeviceDownlink =
  | { event: "command"; data: { command: BridgeCommand } }
  /** Server báo chế độ điểm danh hiện tại, khi kết nối và mỗi lần đổi. */
  | { event: "mode"; data: { mode: CheckInMode } };

// ---------- Sự kiện trực tiếp cho trình duyệt (SSE /live/events) ----------

export interface TagRecord extends Partial<Omit<TagMessage, "type" | "epc">>, Partial<Person> {
  epc: string;
}

export type LogKind = "rx" | "tx" | "log" | "system";

export interface LogEntry {
  id: number;
  kind: LogKind;
  line: string;
  at: number;
}

export interface DeviceSummary {
  id: string;
  name: string;
  transport: Transport;
  connected: boolean;
  state: ConnectionState;
  mode: CheckInMode;
  reads: number;
  lastSeen: number;
  /** Cài đặt app báo lên lần gần nhất, null nếu chưa đọc. */
  settings: ReaderSettings | null;
  /** Lỗi của lần ghi cài đặt gần nhất. */
  settingsError: { key: string; error: string; at: number } | null;
}

export interface DeviceSnapshot extends DeviceSummary {
  tags: TagRecord[];
  history: LogEntry[];
}

/** Một lượt check-in hoặc check-out vừa được ghi, để web hiện ngay người vừa quét. */
export interface CheckInEvent {
  id: number;
  deviceId: string;
  deviceName: string;
  epc: string;
  userId: number;
  name: string;
  employeeCode: string;
  department: string;
  title: string;
  phone: string;
  email: string;
  avatarVersion: number | null;
  status: AttendanceStatus;
  at: number;
}

export type LiveEvent =
  | { kind: "snapshot"; devices: DeviceSnapshot[]; attendance: CheckInEvent[] }
  | { kind: "attendance"; event: CheckInEvent }
  /** Bỏ các lượt điểm danh của một máy khỏi danh sách gần đây, lịch sử trong DB vẫn còn. */
  | { kind: "attendanceCleared"; deviceId: string }
  | { kind: "device"; device: DeviceSummary }
  | { kind: "removed"; deviceId: string }
  | { kind: "cleared"; deviceId: string }
  | { kind: "person"; deviceId: string; epc: string; person: Person | null }
  | { kind: "entry"; deviceId: string; entry: LogEntry; message?: DeviceMessage };
