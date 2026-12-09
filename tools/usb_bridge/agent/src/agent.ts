import { EventEmitter } from "node:events";
import { hostname } from "node:os";
import WebSocket from "ws";
import type {
  BridgeCommand,
  ReservedResultMessage,
  NfcResultMessage,
  CheckInMode,
  ConnectionState,
  DeviceDownlink,
  DeviceMessage,
  DeviceUplink,
  ReaderSettings,
  Transport,
} from "@shared/contract.js";
import type { Bridge, BridgeSink } from "./bridge.js";
import { parseSettings, settingsCommands } from "./readerSettings.js";

const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 15000;
const UNAUTHORIZED_RETRY_MS = 60000;
const BRIDGE_RESTART_MS = 5000;
/** Số dòng giữ lại khi mất kết nối tới server; quá thì bỏ dòng cũ nhất. */
const MAX_QUEUED = 500;
const UNAUTHORIZED = 4401;

export type LocalTransport = "usb" | "ble";

export interface AgentSettings {
  /** Địa chỉ WebSocket, ví dụ ws://may-chu:8080/devices */
  server: string;
  /** Để trống nếu server không đặt DEVICE_TOKEN. */
  token: string;
  transport: LocalTransport;
  name: string;
  id: string;
  vendors: number[];
  autoStart: boolean;
}

export interface AgentEvents {
  log: [line: string];
  server: [connected: boolean];
  state: [state: ConnectionState];
  /** Một dòng JSON từ app UHF. */
  line: [line: string];
  /** Chế độ điểm danh server đang dùng cho máy quét này. */
  mode: [mode: CheckInMode];
  /** Cài đặt đầu đọc app vừa báo lên. */
  settings: [settings: ReaderSettings];
  /** App không ghi được một cài đặt, error là mã lỗi của app. */
  settingsError: [key: string, error: string];
  /** Kết quả đọc/ghi Reserved, chỉ ở máy này (không gửi lên server). */
  reservedResult: [result: ReservedResultMessage];
  nfcResult: [result: NfcResultMessage];
}

let bluetoothLoaded = false;

/**
 * Gọi khi thoát hẳn chương trình, sau khi đã dừng mọi Agent.
 * Thư viện Bluetooth native giữ tiến trình lại nếu không được dừng.
 */
export async function releaseNative() {
  if (!bluetoothLoaded) return;
  const { shutdownBluetooth } = await import("./bleBridge.js");
  shutdownBluetooth();
}

const machine = () => hostname().replace(/\.local$/, "");

export function defaultName(transport: LocalTransport) {
  return `${machine()} (${transport === "usb" ? "USB" : "Bluetooth"})`;
}

export function defaultId(transport: LocalTransport) {
  return `${machine()}-${transport}`.replace(/[^\w.:-]/g, "-").slice(0, 64);
}

/**
 * Bỏ vùng Reserved (kill + access password) khỏi dòng thẻ trước khi gửi lên server:
 * server chuyển nguyên dòng thẻ ra trang quản lý cho mọi người xem.
 */
function withoutPasswords(line: string, message: DeviceMessage) {
  if (message.type !== "tag" || !("reserved" in message)) return line;
  const { reserved: _reserved, ...rest } = message;
  return JSON.stringify(rest);
}

/** Kết nối tới server, tự nối lại và giữ tạm dữ liệu khi mất kết nối. */
class Uplink {
  private socket: WebSocket | null = null;
  private queue: DeviceUplink[] = [];
  private state: ConnectionState = "starting";
  private retryMs = RECONNECT_MIN_MS;
  private retryTimer: NodeJS.Timeout | undefined;
  private stopped = false;
  onCommand: (command: BridgeCommand) => void = () => undefined;

  constructor(
    private readonly settings: AgentSettings,
    private readonly events: EventEmitter<AgentEvents>,
  ) {}

  connect() {
    const { server, token, id, name, transport } = this.settings;
    const socket = new WebSocket(server, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    this.socket = socket;
    socket.on("open", () => {
      this.log(`Đã kết nối server ${server}`);
      this.events.emit("server", true);
      this.retryMs = RECONNECT_MIN_MS;
      this.write({ event: "hello", data: { id, name, transport: transport as Transport } });
      this.write({ event: "state", data: { state: this.state } });
      for (const message of this.queue.splice(0)) this.write(message);
    });
    socket.on("message", (raw) => {
      try {
        const message = JSON.parse(raw.toString()) as DeviceDownlink;
        if (message.event === "command") this.onCommand(message.data.command);
        else if (message.event === "mode") this.events.emit("mode", message.data.mode);
      } catch {
        this.log("Bỏ qua tin nhắn không hợp lệ từ server");
      }
    });
    socket.on("close", (code) => {
      this.socket = null;
      this.events.emit("server", false);
      if (this.stopped) return;
      const delay = code === UNAUTHORIZED ? UNAUTHORIZED_RETRY_MS : this.retryMs;
      this.log(code === UNAUTHORIZED ? "Server từ chối token, kiểm tra lại token" : `Mất kết nối server, thử lại sau ${delay / 1000}s`);
      this.retryMs = Math.min(this.retryMs * 2, RECONNECT_MAX_MS);
      this.retryTimer = setTimeout(() => this.connect(), delay);
    });
    socket.on("error", (error) => this.log(`Lỗi kết nối server: ${error.message}`));
  }

  send(message: DeviceUplink) {
    if (message.event === "state") this.state = message.data.state;
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.write(message);
      return;
    }
    // Trạng thái chỉ cần bản mới nhất, gửi lại ngay khi nối lại. Lệnh của người dùng thì bỏ khi đang mất kết nối.
    if (message.event === "state" || message.event === "mode" || message.event === "clear") return;
    this.queue.push(message);
    if (this.queue.length > MAX_QUEUED) this.queue.shift();
  }

  close() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.socket?.close(1000, "agent stopped");
  }

  private log(line: string) {
    this.events.emit("log", line);
  }

  private write(message: DeviceUplink) {
    this.socket?.send(JSON.stringify(message));
  }
}

/** Nối một máy quét (USB hoặc Bluetooth) tới server. */
export class Agent extends EventEmitter<AgentEvents> {
  private readonly uplink: Uplink;
  private bridge: Bridge | null = null;
  private running: Promise<void> | null = null;
  private stopping = false;
  /** Cài đặt đầu đọc app báo lần gần nhất, dùng để ghép session với target. */
  private reader: ReaderSettings | null = null;
  private state: ConnectionState = "starting";

  constructor(private readonly settings: AgentSettings) {
    super();
    this.uplink = new Uplink(settings, this);
    this.uplink.onCommand = (command) => {
      this.emit("log", `Lệnh từ server: ${command}`);
      this.bridge?.send(command);
    };
  }

  start() {
    if (this.running) return;
    const { name, id, transport } = this.settings;
    this.emit("log", `Agent "${name}" (${id}), kết nối máy quét qua ${transport === "usb" ? "USB" : "Bluetooth"}`);
    this.uplink.connect();
    this.running = this.runBridge();
  }

  /** Đổi chế độ điểm danh trên server, server báo lại qua sự kiện mode. */
  setMode(mode: CheckInMode) {
    this.uplink.send({ event: "mode", data: { mode } });
  }

  /** Hỏi app cài đặt đầu đọc hiện tại, kết quả về qua sự kiện settings. */
  readSettings() {
    this.sendToApp("settings");
  }

  /**
   * Ghi cài đặt đầu đọc thẳng xuống app, không cần server. Server vẫn nhận kết quả nên web cũng cập nhật.
   * @returns thông báo lỗi, null nếu đã gửi.
   */
  applySettings(patch: unknown): string | null {
    if (this.state !== "app_ready" && this.state !== "scanning") return "App UHF chưa mở.";
    if (this.state === "scanning") return "Dừng quét trước khi đổi cài đặt.";
    const commands = settingsCommands(patch, this.reader);
    if (typeof commands === "string") return commands;
    if (commands.length === 0) return "Không có cài đặt nào thay đổi.";
    for (const command of commands) this.sendToApp(command);
    return null;
  }

  /**
   * Bật hoặc tắt quét lặp trên máy, giống nút Quét trong app. App báo lại qua status nên state thành scanning.
   * @param password access password 8 hex để đọc kèm kill/access, rỗng thì chỉ quét EPC/TID.
   * @param needTid bắt máy đọc TID (check-in Concery cần TID). Đọc Reserved đã kèm TID sẵn.
   * @returns thông báo lỗi, null nếu đã gửi.
   */
  scan(on: boolean, password = "", needTid = false): string | null {
    if (this.state !== "app_ready" && this.state !== "scanning") return "App UHF chưa mở.";
    if (!on) {
      this.sendToApp("stop");
      return null;
    }
    const pwd = password.trim().toUpperCase();
    if (pwd && !/^[0-9A-F]{8}$/.test(pwd)) return "Mật khẩu phải gồm 8 ký tự hex (0-9, A-F).";
    this.sendToApp(pwd ? `start reserved ${pwd}` : needTid ? "start tid" : "start reserved off");
    return null;
  }

  /**
   * Đọc (kill/access bỏ trống) hoặc ghi vùng Reserved của thẻ có TID này. App phải mở và không quét.
   * @param password access password hiện tại của thẻ
   * @returns thông báo lỗi, null nếu đã gửi; kết quả về qua sự kiện reservedResult.
   */
  reservedCommand(tid: string, password: string, kill?: string, access?: string, lock?: "lock" | "unlock"): string | null {
    if (this.state === "scanning") return "Dừng quét trước khi đọc/ghi mật khẩu thẻ.";
    if (this.state !== "app_ready") return "App UHF chưa mở.";
    const hex8 = /^[0-9A-F]{8}$/;
    const id = tid.trim().toUpperCase();
    if (!/^[0-9A-F]{8,64}$/.test(id) || id.length % 4 !== 0) return "TID không hợp lệ.";
    const pwd = password.trim().toUpperCase();
    if (!hex8.test(pwd)) return "Mật khẩu hiện tại phải gồm 8 ký tự hex.";
    if (lock) {
      if (lock === "lock" && pwd === "00000000") return "Access đang là 00000000 thì khoá không có tác dụng. Ghi Access khác trước rồi khoá.";
      this.sendToApp(`${lock} reserved ${id} ${pwd}`);
      return null;
    }
    if (kill === undefined || access === undefined) {
      this.sendToApp(`read reserved ${id} ${pwd}`);
      return null;
    }
    const newKill = kill.trim().toUpperCase();
    const newAccess = access.trim().toUpperCase();
    if (!hex8.test(newKill) || !hex8.test(newAccess)) return "Kill và Access mới phải gồm 8 ký tự hex.";
    this.sendToApp(`write reserved ${id} ${pwd} ${newKill} ${newAccess}`);
    return null;
  }

  /**
   * Ghi EPC mới cho thẻ có TID này. App phải mở và không quét.
   * @returns thông báo lỗi, null nếu đã gửi; kết quả về qua sự kiện reservedResult với op "epc".
   */
  epcCommand(tid: string, password: string, epc: string): string | null {
    if (this.state === "scanning") return "Dừng quét trước khi ghi EPC.";
    if (this.state !== "app_ready") return "App UHF chưa mở.";
    const id = tid.trim().toUpperCase();
    if (!/^[0-9A-F]{8,64}$/.test(id) || id.length % 4 !== 0) return "TID không hợp lệ.";
    const pwd = password.trim().toUpperCase();
    if (!/^[0-9A-F]{8}$/.test(pwd)) return "Mật khẩu hiện tại phải gồm 8 ký tự hex.";
    const value = epc.trim().toUpperCase();
    if (!/^[0-9A-F]{4,64}$/.test(value) || value.length % 4 !== 0) return "EPC phải là hex, độ dài bội số của 4 (thường 24 ký tự).";
    this.sendToApp(`write epc ${id} ${pwd} ${value}`);
    return null;
  }

  /**
   * Nhờ app ghi cardId vào chip NFC: app mở tab Ghi NFC và chờ chạm thẻ. App phải mở và không quét.
   * @returns thông báo lỗi, null nếu đã gửi; kết quả về qua sự kiện nfcResult.
   */
  nfcWrite(cardId: string): string | null {
    if (this.state === "scanning") return "Dừng quét trước khi ghi NFC.";
    if (this.state !== "app_ready") return "App UHF chưa mở.";
    const id = cardId.trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return "cardId phải là UUID.";
    this.sendToApp(`nfc write ${id}`);
    return null;
  }

  nfcCancel() {
    this.sendToApp("nfc cancel");
  }

  private sendToApp(command: BridgeCommand) {
    if (!this.bridge) return;
    // Không ghi mật khẩu vào nhật ký: che mọi cụm 8 hex sau "reserved", chừa TID.
    const masked = command
      .replace(/^(start reserved )[0-9A-F]{8}$/, "$1********")
      .replace(/^(write epc [0-9A-F]+ )[0-9A-F]{8}( [0-9A-F]+)$/, "$1********$2")
      .replace(/^((?:read|write|lock|unlock) reserved [0-9A-F]+)((?: [0-9A-F]{8})+)$/, (_all, head: string, pwds: string) => head + pwds.replace(/[0-9A-F]{8}/g, "********"));
    this.emit("log", `Gửi app: ${masked}`);
    this.bridge.send(command);
  }

  /** Tắt điểm danh và xoá thẻ, log của máy quét này trên server. */
  clear() {
    this.uplink.send({ event: "clear" });
  }

  /** Trả cổng USB hoặc kết nối Bluetooth trước khi thoát để bridge khác dùng được ngay. */
  async stop() {
    if (this.stopping) return;
    this.stopping = true;
    await this.bridge?.stop();
    await this.running;
    this.uplink.close();
  }

  private readonly sink: BridgeSink = {
    log: (line) => {
      this.emit("log", line);
      this.uplink.send({ event: "log", data: { line } });
    },
    state: (state) => {
      const opened = state === "app_ready" && this.state !== "app_ready" && this.state !== "scanning";
      this.state = state;
      this.emit("state", state);
      // App vừa mở thì đọc cài đặt để giao diện có sẵn.
      if (opened) this.readSettings();
      this.uplink.send({ event: "state", data: { state } });
    },
    message: (line, message) => {
      // Mật khẩu thẻ đọc/ghi được chỉ ở máy này: không ghi log, không gửi lên server.
      if (message.type === "reserved_result") {
        this.emit("reservedResult", message);
        return;
      }
      if (message.type === "nfc_result") {
        this.emit("nfcResult", message);
        return;
      }
      this.onAppMessage(message);
      this.emit("line", line);
      this.uplink.send({ event: "line", data: { line: withoutPasswords(line, message) } });
    },
  };

  private onAppMessage(message: DeviceMessage) {
    if (message.type === "settings") {
      const settings = parseSettings(message.settings);
      if (!settings) return;
      this.reader = settings;
      this.emit("settings", settings);
    } else if (message.type === "settings_error") {
      this.emit("settingsError", String(message.key), String(message.error));
    } else if (message.type === "status") {
      // Server tự suy ra state từ dòng này (device-registry), ở đây chỉ cập nhật bản local cho giao diện.
      const state: ConnectionState = message.scanning ? "scanning" : "app_ready";
      if (state === this.state) return;
      this.state = state;
      this.emit("state", state);
    }
  }

  // Nạp muộn để máy chỉ dùng Bluetooth không cần thư viện USB và ngược lại.
  private async createBridge(): Promise<Bridge> {
    const { transport, vendors, autoStart } = this.settings;
    if (transport === "ble") {
      const { BleBridge } = await import("./bleBridge.js");
      bluetoothLoaded = true;
      return new BleBridge(autoStart, this.sink);
    }
    const { UsbBridge } = await import("./usbBridge.js");
    return new UsbBridge(vendors, autoStart, this.sink);
  }

  private async runBridge() {
    while (!this.stopping) {
      try {
        this.bridge = await this.createBridge();
        if (this.stopping) break;
        await this.bridge.run();
      } catch (error) {
        this.sink.log(`Bridge dừng vì lỗi: ${(error as Error).message}, chạy lại sau ${BRIDGE_RESTART_MS / 1000}s`);
        this.sink.state("stopped");
      }
      if (!this.stopping) await new Promise((resolve) => setTimeout(resolve, BRIDGE_RESTART_MS));
    }
  }
}
