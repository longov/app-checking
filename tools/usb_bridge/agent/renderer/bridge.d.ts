import type { CheckInMode, ConnectionState, ReaderSettings, SettingsPatch } from "@shared/contract.js";

export type Transport = "usb" | "ble";

export interface AppSettings {
  serverUrl: string;
  token: string;
  transport: Transport;
  name: string;
}

export interface Status {
  running: boolean;
  server: boolean;
  state: ConnectionState;
  reads: number;
  mode: CheckInMode;
  settings: ReaderSettings | null;
  settingsError: { key: string; error: string } | null;
}

/** Một thẻ trong danh sách tab Quét, gộp theo EPC (giống TagRow trong src/electron/main.ts). */
export interface TagRow {
  epc: string;
  tid: string;
  user: string;
  rssi: number | null;
  /** Kill + access password (16 hex), rỗng nếu chưa đọc được. */
  reserved: string;
  count: number;
  lastSeen: number;
}

// ---------- Concery (ADMIN_API.md), thời gian là chuỗi ISO giờ UTC ----------

export type CardStatus = "unclaimed" | "active" | "revoked";

export interface ConceryCard {
  id: number;
  tid: string;
  epc_identity: string;
  epc_written: boolean;
  status: CardStatus;
  user_id: number | null;
  linked_at: string | null;
  revoked_at: string | null;
}

export interface ConceryUser {
  id: number;
  name: string;
  phone: string;
  email: string;
  inside: boolean;
  active_card: ConceryCard | null;
}

export interface ConceryUserDetail {
  user: Pick<ConceryUser, "id" | "name" | "phone" | "email">;
  inside: boolean;
  cards: ConceryCard[];
  checkins: { id: number; card_id: number; direction: "in" | "out"; device_id: string; at: string }[];
}

export interface ConceryCheckin {
  id: number;
  direction: "in" | "out";
  device_id: string;
  at: string;
  user_id: number;
  name: string;
  tid: string;
}

export type ConceryQuery =
  | { kind: "users" }
  | { kind: "user"; id: number }
  | { kind: "cards"; status?: CardStatus }
  | { kind: "checkins"; deviceId: string; eventId?: string; limit?: number };

export type ConceryResult<T> = { data: T; error: null } | { data: null; error: string };

/** Chế độ máy: in gửi action checkin, out gửi action checkout. */
export type ConceryMode = "in" | "out";

export type ScanResultCode =
  | "checked_in"
  | "checked_out"
  | "duplicate"
  | "already_checked_in"
  | "not_checked_in"
  | "no_ticket"
  | "card_type_not_valid"
  | "revoked"
  | "not_issued"
  | "epc_mismatch";

export interface ScanUser {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  /** Mã vé fast-track, dạng CNC-0001; null khi kết quả không kèm vé. */
  ticketCode: string | null;
  /** Khu vực (không có zone thì là tên loại vé); null khi kết quả không kèm vé. */
  seatZone: string | null;
}

/** Một lượt gửi POST /api/v1/fast-track-scans (giống ScanEntry trong src/electron/concery.ts). */
export interface ScanEntry {
  id: number;
  tid: string;
  epc: string;
  deviceId: string;
  eventId: string;
  mode: ConceryMode;
  sentAt: number;
  /**
   * App tự đặt, không gửi: still_present (thẻ vẫn trong vùng quét hơn 10 giây sau lượt gửi),
   * password_mismatch (bật đối chiếu mà Reserved không khớp mật khẩu).
   */
  result: ScanResultCode | "still_present" | "password_mismatch" | null;
  user: ScanUser | null;
  presentMs: number | null;
  at: string | null;
  /** Với already_checked_in: lúc đã check-in, ISO UTC. */
  checkedInAt: string | null;
  /** Đối chiếu mật khẩu Reserved: true khớp, false không khớp, null nếu không bật. */
  passwordOk: boolean | null;
  error: string | null;
}

/** Kết quả đọc/ghi Reserved từ máy quét (giống ReservedResultMessage trong contract). */
export interface ReservedResult {
  op: "read" | "write" | "lock" | "unlock" | "epc";
  tid: string;
  /** Với op "epc": EPC đọc lại sau khi ghi. */
  epc?: string;
  ok: boolean;
  /** Vùng Reserved đang khoá đọc không, không có nếu không rõ. */
  locked?: boolean;
  error?: string;
  /** Kill + access đọc lại (16 hex), rỗng nếu không đọc được. */
  reserved: string;
  err_code?: number;
}

export type ReservedRequest =
  | { op: "read"; tid: string; password: string }
  | { op: "write"; tid: string; password: string; kill: string; access: string }
  | { op: "lock" | "unlock"; tid: string; password: string }
  | { op: "epc"; tid: string; password: string; epc: string };

/** Các hàm preload.cjs mở cho giao diện. */
/** Một phiên của show trong danh sách (phiên gần nhất). id phiên là eventId gửi lên Concery. */
export interface ShowSessionBrief {
  id: string;
  startsAt: string;
  venueName: string;
  city: string;
  saleStatus: string;
}

export interface ShowSummary {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  posterUrl: string | null;
  heroUrl: string | null;
  firstStartsAt: string | null;
  lastStartsAt: string | null;
  minPrice: number | null;
  saleStatus: string;
  nextSession: ShowSessionBrief | null;
}

export interface ShowSession extends ShowSessionBrief {
  name: string;
  endsAt: string | null;
  addressLine: string;
  salesStartAt: string | null;
  salesEndAt: string | null;
  status: string;
  seatMapUrl: string | null;
}

export interface ShowOrganizer {
  id: string;
  name: string;
  avatarUrl: string | null;
  description: string;
  websiteUrl: string | null;
}

export interface ShowDetail extends Omit<ShowSummary, "nextSession" | "firstStartsAt" | "lastStartsAt" | "minPrice"> {
  /** Mô tả đã đổi từ HTML sang chữ. */
  description: string;
  gallery: string[];
  tags: string[];
  organizers: ShowOrganizer[];
  sessions: ShowSession[];
  externalLink: string | null;
  termsLink: string | null;
}

export type ShowsResult<T> = { data: T; error: null } | { data: null; error: string };

export interface CardType {
  id: string;
  name: string;
  eventIds: string[] | null;
}

/** Thẻ BE vừa mint: EPC ghi vào chip UHF có TID này, cardId ghi vào chip NFC. */
export interface MintedCard {
  tid: string;
  epc: string;
  cardId: string;
  batchId: string | null;
}

export interface NfcResult {
  card_id: string;
  ok: boolean;
  uid?: string;
  error?: string;
  message?: string;
}

export interface UhfBridge {
  /** locked: server và token gắn cứng lúc đóng gói, token không được gửi sang đây. */
  getSettings(): Promise<{ settings: AppSettings; defaults: Record<Transport, string>; locked: boolean }>;
  getStatus(): Promise<{ status: Status; logs: string[]; tags: TagRow[] }>;
  start(settings: AppSettings): Promise<{ error: string | null }>;
  stop(): Promise<void>;
  openDashboard(): Promise<void>;
  /** Đọc hoặc ghi mật khẩu Kill/Access của một thẻ theo TID. Máy quét phải đang không quét. */
  reserved(request: ReservedRequest): Promise<{ error: string | null; result: ReservedResult | null }>;
  /** Có concery.json đóng gói kèm app không. */
  conceryAvailable(): Promise<boolean>;
  /** Gọi API tra cứu Concery qua main process (token không sang giao diện). */
  concery<T>(query: ConceryQuery): Promise<ConceryResult<T>>;
  /** Bật/tắt gửi lượt quét lên Concery để check-in/checkout. */
  /** verify: đối chiếu access password trong Reserved với UHF_TAG_PASSWORD. */
  setConceryCheckin(options: { enabled: boolean; deviceId: string; eventId: string; mode: ConceryMode; verify: boolean }): Promise<void>;
  /** Các lượt đã gửi, mới nhất ở đầu. */
  getConceryScans(): Promise<ScanEntry[]>;
  onConceryScan(callback: (entry: ScanEntry) => void): void;
  /** Có JWT admin để mint thẻ không (FAST_TRACK_API_URL + FAST_TRACK_ADMIN_JWT). */
  mintAvailable(): Promise<boolean>;
  mintTypes(): Promise<ShowsResult<CardType[]>>;
  /** Gửi lô TID cho BE, nhận EPC + cardId cho từng TID (giữ thứ tự gửi). */
  mint(input: { type: string; tids: string[] }): Promise<ShowsResult<{ batchId: string | null; cards: MintedCard[]; recovered: boolean }>>;
  /** Nhờ app trên máy quét ghi cardId vào chip NFC; chờ người dùng chạm thẻ (tối đa ~60 giây). */
  nfcWrite(cardId: string): Promise<{ error: string | null; result: NfcResult | null }>;
  nfcCancel(): Promise<void>;
  /** Danh sách sự kiện từ API vé, theo trang (cursor từ nextCursor trang trước). */
  listShows(cursor?: string): Promise<ShowsResult<{ total: number; nextCursor: string | null; shows: ShowSummary[] }>>;
  /** Chi tiết sự kiện kèm mọi phiên. */
  getShow(id: string): Promise<ShowsResult<ShowDetail>>;
  setMode(mode: CheckInMode): Promise<void>;
  /** Hỏi app cài đặt đầu đọc, kết quả về trong status.settings. */
  readSettings(): Promise<void>;
  /** Gửi thẳng xuống app những mục cần đổi. */
  applySettings(patch: SettingsPatch): Promise<{ error: string | null }>;
  /**
   * Bật (true) hoặc tắt quét lặp trên máy quét.
   * @param withPassword đọc kèm Kill/Access bằng UHF_TAG_PASSWORD (main process giữ mật khẩu).
   * @param needTid bắt máy đọc TID, dùng cho check-in Concery.
   */
  scan(on: boolean, withPassword?: boolean, needTid?: boolean): Promise<{ error: string | null }>;
  /** Có đặt UHF_TAG_PASSWORD hợp lệ (8 hex) trong env hoặc .env của app không. */
  hasTagPassword(): Promise<boolean>;
  /** Xoá log và danh sách thẻ trong app, tắt điểm danh, xoá thẻ và log của máy này trên server. */
  clear(): Promise<void>;
  /** Lưu danh sách thẻ ra file CSV (hộp thoại chọn nơi lưu). path null là đã huỷ. */
  exportTags(): Promise<{ error: string | null; path: string | null }>;
  /** Đọc file CSV (cột TID, EPC). Không truyền path thì mở hộp thoại chọn file; path null là đã huỷ. */
  loadBatch(path?: string): Promise<{ error: string | null; path: string | null; rows: { tid: string; epc: string }[] }>;
  onCleared(callback: () => void): void;
  onStatus(callback: (status: Status) => void): void;
  onLog(callback: (line: string) => void): void;
  /** Cả danh sách thẻ, gửi lại mỗi khi có thay đổi. */
  onTags(callback: (tags: TagRow[]) => void): void;
}

declare global {
  interface Window {
    uhf: UhfBridge;
  }
}
