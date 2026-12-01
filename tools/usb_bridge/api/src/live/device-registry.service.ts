import { Injectable, Logger } from "@nestjs/common";
import { Subject } from "rxjs";
import type {
  CheckInEvent,
  CheckInMode,
  Command,
  ConnectionState,
  DeviceMessage,
  DeviceSnapshot,
  DeviceSummary,
  LiveEvent,
  LogEntry,
  LogKind,
  Person,
  SettingsPatch,
  TagRecord,
  Transport,
} from "@shared/contract.js";
import { AttendanceService, STATUS_TIMEOUT_MS, type RecordResult } from "../data/attendance.service.js";
import { parseSettings, settingsCommands } from "./settings.js";

const HISTORY_SIZE = 400;
/** Số lượt điểm danh gần nhất gửi lại cho trình duyệt vừa mở trang. */
const ATTENDANCE_SIZE = 20;
/** Kết quả tra cứu thẻ được dùng lại trong khoảng này để không hỏi DB với từng lượt đọc. */
const LOOKUP_TTL_MS = 3000;
const CHECKIN_LABELS = { checkin: "check-in", checkout: "check-out" } as const;
const MODE_LABELS: Record<CheckInMode, string> = {
  off: "Điểm danh tắt",
  toggle: "Điểm danh: tự đổi check-in/check-out",
  checkin: "Điểm danh: chỉ check-in",
  checkout: "Điểm danh: chỉ check-out",
};
const MODES: CheckInMode[] = ["off", "toggle", "checkin", "checkout"];

/** Đổi lệnh từ web thành chế độ, null nếu không phải lệnh đổi chế độ. */
function modeOf(command: Command): CheckInMode | null {
  if (command === "checkin on") return "toggle";
  if (command === "checkin off") return "off";
  const mode = command.startsWith("mode ") ? command.slice("mode ".length) : null;
  return MODES.find((value) => value === mode) ?? null;
}

export interface DeviceLink {
  send(command: Command): void;
  /** Báo chế độ điểm danh cho agent để hiện trên app. */
  sendMode?(mode: CheckInMode): void;
  close(): void;
}

interface Device {
  summary: DeviceSummary;
  tags: Map<string, TagRecord>;
  history: LogEntry[];
  link: DeviceLink | null;
  dataError: boolean;
}

export type CommandResult = "ok" | "not_found" | "offline";
/** Kết quả gửi cài đặt; chuỗi khác là thông báo lỗi cho người dùng. */
export type SettingsResult = CommandResult | "busy" | "empty" | { error: string };

@Injectable()
export class DeviceRegistry {
  private readonly logger = new Logger(DeviceRegistry.name);
  private readonly devices = new Map<string, Device>();
  private readonly people = new Map<string, { person: Person | null; at: number }>();
  private readonly pending = new Set<string>();
  private nextEntryId = 1;
  private nextAttendanceId = 1;
  private attendanceLog: CheckInEvent[] = [];
  readonly events = new Subject<LiveEvent>();

  constructor(private readonly attendance: AttendanceService) {}

  /** Lượt điểm danh gần nhất trước, tối đa ATTENDANCE_SIZE lượt. */
  recentAttendance(): CheckInEvent[] {
    return this.attendanceLog.slice();
  }

  snapshot(): DeviceSnapshot[] {
    return [...this.devices.values()].map((device) => ({
      ...device.summary,
      tags: [...device.tags.values()],
      history: device.history,
    }));
  }

  /** Thẻ đang hiện trên các máy quét nhưng chưa gắn với ai. */
  unregistered() {
    const epcs = new Set<string>();
    for (const device of this.devices.values()) {
      for (const tag of device.tags.values()) if (tag.userId === undefined) epcs.add(tag.epc);
    }
    return [...epcs];
  }

  /** Máy quét kết nối, hoặc kết nối lại với cùng id thì giữ nguyên dữ liệu đang hiển thị. */
  attach(info: { id: string; name: string; transport: Transport }, link: DeviceLink) {
    let device = this.devices.get(info.id);
    if (!device) {
      device = {
        summary: {
          ...info,
          connected: false,
          state: "starting",
          mode: "off",
          reads: 0,
          lastSeen: Date.now(),
          settings: null,
          settingsError: null,
        },
        tags: new Map(),
        history: [],
        link: null,
        dataError: false,
      };
      this.devices.set(info.id, device);
    }
    // Chỉ một kết nối cho mỗi máy quét, kết nối cũ bị thay thế.
    if (device.link && device.link !== link) device.link.close();
    device.link = link;
    Object.assign(device.summary, info, { connected: true, lastSeen: Date.now() });
    this.publishSummary(device);
    this.addEntry(device, "system", `Đã kết nối (${info.transport})`);
    link.sendMode?.(device.summary.mode);
  }

  detach(id: string, link: DeviceLink) {
    const device = this.devices.get(id);
    if (!device || device.link !== link) return;
    device.link = null;
    device.summary.connected = false;
    device.summary.state = "stopped";
    this.publishSummary(device);
    this.addEntry(device, "system", "Mất kết nối với máy quét");
  }

  forget(id: string) {
    const device = this.devices.get(id);
    if (!device || device.link) return false;
    this.devices.delete(id);
    this.events.next({ kind: "removed", deviceId: id });
    return true;
  }

  setState(id: string, state: ConnectionState) {
    const device = this.touch(id);
    if (!device || device.summary.state === state) return;
    device.summary.state = state;
    this.publishSummary(device);
    // App vừa mở thì đọc cài đặt luôn để trang Giám sát có sẵn.
    if (state === "app_ready" && !device.summary.settings && device.link) this.sendToApp(device, "settings");
  }

  log(id: string, line: string) {
    const device = this.touch(id);
    if (device) this.addEntry(device, "log", line);
  }

  /** Một dòng JSON do app UHF gửi lên. */
  line(id: string, line: string) {
    const device = this.touch(id);
    if (!device) return;
    let message: DeviceMessage | undefined;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed === "object" && parsed !== null && "type" in parsed) message = parsed as DeviceMessage;
    } catch {
      // Hiện nguyên văn trong log để dễ tìm lỗi.
    }
    this.addEntry(device, "rx", line, message);
    if (message?.type === "status") {
      this.setState(id, message.scanning ? "scanning" : "app_ready");
    } else if (message?.type === "settings") {
      const settings = parseSettings(message.settings);
      if (settings) {
        device.summary.settings = settings;
        if (message.changed && device.summary.settingsError?.key === message.changed) device.summary.settingsError = null;
        this.publishSummary(device);
      }
    } else if (message?.type === "settings_error") {
      const key = typeof message.key === "string" ? message.key : "";
      const error = typeof message.error === "string" ? message.error : "unknown";
      device.summary.settingsError = { key, error, at: Date.now() };
      this.publishSummary(device);
    } else if (message?.type === "tag" && typeof message.epc === "string") {
      const { type: _type, ...tag } = message;
      device.summary.reads += 1;
      device.tags.set(tag.epc, { ...device.tags.get(tag.epc), ...tag });
      void this.updatePerson(device, tag.epc);
    }
  }

  command(id: string, command: Command): CommandResult {
    const device = this.devices.get(id);
    if (!device) return "not_found";
    // Điểm danh do server quyết định nên không gửi xuống app, app sẽ không ghi vào thẻ.
    const mode = modeOf(command);
    if (mode) {
      this.setMode(device, mode);
      return "ok";
    }
    if (!device.link) return "offline";
    this.sendToApp(device, command);
    return "ok";
  }

  /** Ghi cài đặt đầu đọc: mỗi mục một lệnh "set", app đọc lại và báo cài đặt mới sau mỗi lệnh. */
  applySettings(id: string, patch: SettingsPatch): SettingsResult {
    const device = this.devices.get(id);
    if (!device) return "not_found";
    if (!device.link) return "offline";
    if (device.summary.state === "scanning") return "busy";
    const commands = settingsCommands(patch, device.summary.settings);
    if (typeof commands === "string") return { error: commands };
    if (commands.length === 0) return "empty";
    device.summary.settingsError = null;
    for (const command of commands) this.sendToApp(device, command);
    return "ok";
  }

  private sendToApp(device: Device, command: Command) {
    if (!device.link) return;
    device.link.send(command);
    this.addEntry(device, "tx", command);
  }

  /** Agent đổi chế độ của chính nó. */
  setModeFromDevice(id: string, mode: CheckInMode) {
    const device = this.touch(id);
    if (device) this.setMode(device, mode);
  }

  /** Agent bấm xoá: tắt điểm danh, xoá thẻ, log và các lượt điểm danh gần đây của máy đó. */
  clearFromDevice(id: string) {
    this.reset(id);
  }

  /** Nút Xoá trên app và web: tắt điểm danh, xoá thẻ, log và các lượt điểm danh gần đây của máy đó. */
  reset(id: string) {
    const device = this.touch(id);
    if (!device) return false;
    this.setMode(device, "off");
    this.clear(id);
    this.attendanceLog = this.attendanceLog.filter((event) => event.deviceId !== id);
    this.events.next({ kind: "attendanceCleared", deviceId: id });
    return true;
  }

  clear(id: string) {
    const device = this.devices.get(id);
    if (!device) return false;
    device.tags.clear();
    device.history = [];
    device.summary.reads = 0;
    this.publishSummary(device);
    this.events.next({ kind: "cleared", deviceId: id });
    return true;
  }

  /** Gọi sau khi danh sách người dùng hay thẻ thay đổi. */
  refreshPeople() {
    this.people.clear();
    for (const device of this.devices.values()) {
      for (const epc of device.tags.keys()) void this.updatePerson(device, epc, true);
    }
  }

  private touch(id: string) {
    const device = this.devices.get(id);
    if (device) device.summary.lastSeen = Date.now();
    return device;
  }

  private async updatePerson(device: Device, epc: string, lookupOnly = false) {
    const key = `${device.summary.id}\n${epc}`;
    if (this.pending.has(key)) return;
    const now = Date.now();
    const cached = this.people.get(epc);
    const fresh = cached !== undefined && now - cached.at < LOOKUP_TTL_MS;
    const mode = device.summary.mode;
    const recording = mode !== "off" && !lookupOnly;
    const due = recording
      ? !fresh || (cached.person !== null && (cached.person.statusAt === null || now - cached.person.statusAt >= STATUS_TIMEOUT_MS))
      : !fresh;
    if (!due) {
      this.applyPerson(device, epc, cached?.person ?? null, false);
      return;
    }
    this.pending.add(key);
    try {
      let person: Person | null;
      let changed = false;
      if (recording) {
        const result = await this.attendance.record(epc, device.summary.name, mode === "toggle" ? undefined : mode);
        person = result?.person ?? null;
        changed = result?.changed ?? false;
        if (result?.changed) this.publishAttendance(device, epc, result);
      } else {
        person = await this.attendance.lookup(epc);
      }
      this.people.set(epc, { person, at: Date.now() });
      this.applyPerson(device, epc, person, changed);
      device.dataError = false;
    } catch (error) {
      if (!device.dataError) {
        this.logger.error(error);
        this.addEntry(device, "system", `Không đọc ghi được dữ liệu điểm danh: ${(error as Error).message}`);
      }
      device.dataError = true;
    } finally {
      this.pending.delete(key);
    }
  }

  private applyPerson(device: Device, epc: string, person: Person | null, changed: boolean) {
    const previous = device.tags.get(epc);
    if (!previous) return;
    const same =
      previous.userId === person?.userId &&
      previous.name === person?.name &&
      previous.status === person?.status &&
      previous.statusAt === person?.statusAt;
    if (same) return;
    const { userId: _userId, name: _name, status: _status, statusAt: _statusAt, ...rest } = previous;
    device.tags.set(epc, { ...rest, ...person });
    this.events.next({ kind: "person", deviceId: device.summary.id, epc, person });
    if (changed && person?.status) this.addEntry(device, "system", `${person.name}: ${CHECKIN_LABELS[person.status]}`);
  }

  private publishAttendance(device: Device, epc: string, { person, profile }: RecordResult) {
    if (!person.status || person.statusAt === null) return;
    const event: CheckInEvent = {
      id: this.nextAttendanceId++,
      deviceId: device.summary.id,
      deviceName: device.summary.name,
      epc,
      userId: person.userId,
      name: person.name,
      ...profile,
      status: person.status,
      at: person.statusAt,
    };
    this.attendanceLog = [event, ...this.attendanceLog].slice(0, ATTENDANCE_SIZE);
    this.events.next({ kind: "attendance", event });
  }

  private setMode(device: Device, mode: CheckInMode) {
    if (device.summary.mode === mode) {
      device.link?.sendMode?.(mode);
      return;
    }
    device.summary.mode = mode;
    // Cache tra cứu có thể đang giữ kết quả của chế độ cũ.
    this.people.clear();
    this.publishSummary(device);
    this.addEntry(device, "system", MODE_LABELS[mode]);
    device.link?.sendMode?.(mode);
  }

  private publishSummary(device: Device) {
    this.events.next({ kind: "device", device: { ...device.summary } });
  }

  private addEntry(device: Device, kind: LogKind, line: string, message?: DeviceMessage) {
    const entry: LogEntry = { id: this.nextEntryId++, kind, line, at: Date.now() };
    device.history.push(entry);
    if (device.history.length > HISTORY_SIZE) device.history.shift();
    this.events.next({ kind: "entry", deviceId: device.summary.id, entry, message });
  }
}
