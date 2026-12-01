import type { DeviceMessage } from "@shared/contract.js";
import type { BridgeSink } from "./bridge.js";

const APP_PROBE_MS = 3000;
const IDLE_PROBE_MS = 5000;
const NEWLINE = 0x0a;

/** Hội thoại theo dòng với app UHF, dùng chung cho USB và Bluetooth. */
export class AppLink {
  private buffer = Buffer.alloc(0);
  private appReady = false;
  private scanning: boolean | null = null;
  private showNextStatus = false;
  private lastReceived = 0;
  private lastProbe = 0;

  /** @param write trả về false nếu hết thời gian chờ, tức app chưa đọc. */
  constructor(
    private readonly write: (command: string) => Promise<boolean>,
    private readonly commands: string[],
    private readonly autoStart: boolean,
    private readonly sink: BridgeSink,
  ) {}

  async feed(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    let end: number;
    while ((end = this.buffer.indexOf(NEWLINE)) >= 0) {
      const line = this.buffer.toString("utf8", 0, end);
      this.buffer = this.buffer.subarray(end + 1);
      await this.handleLine(line);
    }
  }

  /** Gửi lệnh đang chờ và dò xem app còn sống không. */
  async tick() {
    await this.sendUserCommands();
    await this.probeApp();
  }

  private async handleLine(line: string) {
    this.lastReceived = Date.now();
    if (!this.appReady) {
      this.appReady = true;
      this.sink.log("App UHF đã kết nối");
      this.sink.state("app_ready");
      if (this.autoStart) await this.write("start");
    }
    let message: DeviceMessage;
    try {
      message = JSON.parse(line);
    } catch {
      this.sink.log(`Bỏ qua dòng không hợp lệ: ${line}`);
      return;
    }
    if (message.type === "status" && !this.shouldShowStatus(message.scanning)) return;
    this.sink.message(line, message);
  }

  private shouldShowStatus(scanning: boolean) {
    const changed = scanning !== this.scanning;
    this.scanning = scanning;
    const show = changed || this.showNextStatus;
    this.showNextStatus = false;
    return show;
  }

  private async sendUserCommands() {
    for (let command = this.commands.shift(); command !== undefined; command = this.commands.shift()) {
      if (command === "status") this.showNextStatus = true;
      if (!(await this.write(command))) {
        this.sink.log(`Không gửi được '${command}': app UHF chưa mở`);
      }
    }
  }

  private async probeApp() {
    const now = Date.now();
    const interval = this.appReady ? IDLE_PROBE_MS : APP_PROBE_MS;
    if (now - Math.max(this.lastReceived, this.lastProbe) < interval) return;
    this.lastProbe = now;
    if (!(await this.write("status")) && this.appReady) {
      this.appReady = false;
      this.scanning = null;
      this.showNextStatus = false;
      this.buffer = Buffer.alloc(0);
      this.sink.log("Mất kết nối với app UHF, chờ app mở lại");
      this.sink.state("usb_open");
    }
  }
}
