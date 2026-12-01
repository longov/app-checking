import noble, { type Characteristic, type Peripheral } from "@stoprocent/noble";
import { AppLink } from "./appLink.js";
import { sleep, type Bridge, type BridgeSink } from "./bridge.js";

// Nordic UART, phải khớp với BleBridge.java.
const SERVICE_UUID = "6e400001b5a3f393e0a9e50e24dcca9e";
const RX_UUID = "6e400002b5a3f393e0a9e50e24dcca9e";
const TX_UUID = "6e400003b5a3f393e0a9e50e24dcca9e";

const CONNECT_TIMEOUT_MS = 15000;
const POWER_TIMEOUT_MS = 10000;
/** Lần đầu phải chờ người dùng chấp nhận ghép nối. */
const PAIRING_TIMEOUT_MS = 45000;
const PAIRING_HINT_MS = 3000;
const WRITE_TIMEOUT_MS = 2000;
const TICK_MS = 200;
const RETRY_MS = 3000;
/**
 * App luôn trả lời lệnh dò "status" (gửi mỗi 3-5 giây). Im lặng lâu hơn thế nghĩa là kênh đã chết:
 * khi app khởi động lại, Android mở GATT server mới nhưng giữ nguyên liên kết, nên máy tính không thấy
 * "disconnect" và cứ ghi vào kênh cũ. Phải chủ động ngắt rồi tìm lại.
 */
const SILENT_MS = 15000;

function withTimeout<T>(task: Promise<T>, ms: number, message: string) {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([task, timeout]).finally(() => clearTimeout(timer));
}

/** Dừng phần Bluetooth native, gọi một lần lúc thoát hẳn chương trình. */
export function shutdownBluetooth() {
  noble.stop();
}

export class BleBridge implements Bridge {
  private readonly commands: string[] = [];
  private running = false;
  private finished: Promise<void> = Promise.resolve();
  private cancelScan: (() => void) | null = null;

  constructor(
    private readonly autoStart: boolean,
    private readonly sink: BridgeSink,
  ) {}

  run() {
    this.running = true;
    this.finished = this.loop();
    return this.finished;
  }

  async stop() {
    this.running = false;
    this.cancelScan?.();
    await this.finished.catch(() => undefined);
  }

  send(command: string) {
    this.commands.push(command);
  }

  private async loop() {
    let lastProblem = "";
    while (this.running) {
      try {
        await noble.waitForPoweredOnAsync(POWER_TIMEOUT_MS);
        this.sink.log("Đang tìm máy quét qua Bluetooth");
        this.sink.state("waiting");
        const peripheral = await this.scan();
        if (peripheral) await this.connect(peripheral);
        lastProblem = "";
      } catch (error) {
        const problem = (error as Error).message;
        if (problem !== lastProblem) this.sink.log(`Bluetooth lỗi: ${problem}`);
        lastProblem = problem;
        this.sink.state("waiting");
      }
      if (this.running) await sleep(RETRY_MS);
    }
  }

  private async scan() {
    const found = new Promise<Peripheral | null>((resolve) => {
      this.cancelScan = () => resolve(null);
      noble.once("discover", resolve);
    });
    await noble.startScanningAsync([SERVICE_UUID], false);
    const peripheral = await found;
    this.cancelScan = null;
    noble.removeAllListeners("discover");
    await noble.stopScanningAsync();
    return peripheral;
  }

  private async connect(peripheral: Peripheral) {
    this.sink.log(`Thấy máy quét (RSSI ${peripheral.rssi}), đang kết nối`);
    this.sink.state("handshake");
    let disconnected = false;
    const onDisconnect = () => {
      disconnected = true;
    };
    peripheral.once("disconnect", onDisconnect);
    try {
      await withTimeout(peripheral.connectAsync(), CONNECT_TIMEOUT_MS, "không kết nối được");
      const { characteristics } = await peripheral.discoverSomeServicesAndCharacteristicsAsync(
        [SERVICE_UUID],
        [RX_UUID, TX_UUID],
      );
      const rx = characteristics.find(({ uuid }) => uuid === RX_UUID);
      const tx = characteristics.find(({ uuid }) => uuid === TX_UUID);
      if (!rx || !tx) throw new Error("máy quét thiếu kênh dữ liệu");
      await this.subscribe(tx);

      const link = new AppLink((command) => this.write(rx, command), this.commands, this.autoStart, this.sink);
      let lastData = Date.now();
      tx.on("data", (data: Buffer) => {
        lastData = Date.now();
        void link.feed(data);
      });
      this.sink.log("Đã mở kênh Bluetooth, chờ app UHF");
      this.sink.state("usb_open");
      while (this.running && !disconnected) {
        if (Date.now() - lastData > SILENT_MS) {
          this.sink.log("App UHF không trả lời qua Bluetooth, kết nối lại");
          break;
        }
        await link.tick();
        await sleep(TICK_MS);
      }
      if (disconnected) this.sink.log("Mất kết nối Bluetooth");
    } finally {
      peripheral.removeListener("disconnect", onDisconnect);
      if (!disconnected) await withTimeout(peripheral.disconnectAsync(), WRITE_TIMEOUT_MS, "").catch(() => undefined);
    }
  }

  /** Đăng ký nhận dữ liệu là bước kích hoạt ghép nối vì kênh này yêu cầu mã hoá. */
  private async subscribe(tx: Characteristic) {
    const hint = setTimeout(() => {
      this.sink.log("Đang chờ ghép nối, hãy chấp nhận trên máy tính và máy quét");
    }, PAIRING_HINT_MS);
    try {
      await withTimeout(tx.subscribeAsync(), PAIRING_TIMEOUT_MS, "ghép nối chưa được chấp nhận");
    } finally {
      clearTimeout(hint);
    }
  }

  private async write(rx: Characteristic, command: string) {
    try {
      await withTimeout(rx.writeAsync(Buffer.from(`${command}\n`), false), WRITE_TIMEOUT_MS, "timeout");
      return true;
    } catch {
      return false;
    }
  }
}
