import { getDeviceList, usb, type Device, type Endpoint, type InEndpoint, type OutEndpoint } from "usb";
import { AppLink } from "./appLink.js";
import { sleep, type Bridge, type BridgeSink } from "./bridge.js";

const GOOGLE_VID = 0x18d1;
const ACCESSORY_PIDS = new Set([0x2d00, 0x2d01]);
const ACCESSORY_INTERFACE = 0;

const AOA_GET_PROTOCOL = 51;
const AOA_SEND_STRING = 52;
const AOA_START = 53;
const REQUEST_IN = 0xc0;
const REQUEST_OUT = 0x40;

// Phải khớp với res/xml/accessory_filter.xml trong app.
const ACCESSORY_INFO = ["Ninety Eight", "UHF Bridge", "UHF RFID bridge", "1.0", "", "0001"];

const READ_SIZE = 16384;
const READ_TIMEOUT_MS = 200;
const WRITE_TIMEOUT_MS = 500;
const CONTROL_TIMEOUT_MS = 2000;
const HANDSHAKE_RETRY_MS = 5000;
const POLL_MS = 1000;

interface UsbError extends Error {
  errno: number;
}

const isTimeout = (error: unknown) => (error as UsbError).errno === usb.LIBUSB_TRANSFER_TIMED_OUT;

function isPortBusy(error: unknown) {
  const { errno } = error as UsbError;
  return errno === usb.LIBUSB_ERROR_ACCESS || errno === usb.LIBUSB_ERROR_BUSY;
}

function controlTransfer(device: Device, type: number, request: number, index: number, data: number | Buffer) {
  return new Promise<Buffer | number | undefined>((resolve, reject) => {
    device.controlTransfer(type, request, 0, index, data, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

async function handshake(device: Device) {
  device.open();
  try {
    device.timeout = CONTROL_TIMEOUT_MS;
    const version = (await controlTransfer(device, REQUEST_IN, AOA_GET_PROTOCOL, 0, 2)) as Buffer;
    const protocol = version.readUInt16LE(0);
    if (protocol < 1) throw new Error("thiết bị không hỗ trợ AOA");
    for (const [index, value] of ACCESSORY_INFO.entries()) {
      await controlTransfer(device, REQUEST_OUT, AOA_SEND_STRING, index, Buffer.from(`${value}\0`));
    }
    await controlTransfer(device, REQUEST_OUT, AOA_START, 0, Buffer.alloc(0));
    return protocol;
  } finally {
    closeQuietly(device);
  }
}

function closeQuietly(device: Device) {
  try {
    device.close();
  } catch {
    // Thiết bị có thể đã biến mất sau AOA_START hoặc khi rút cáp.
  }
}

/** Một lần kết nối, kết thúc khi cáp bị rút, USB lỗi hoặc bridge dừng. */
class Session {
  private input!: InEndpoint;
  private output!: OutEndpoint;
  constructor(
    private readonly device: Device,
    private readonly commands: string[],
    private readonly autoStart: boolean,
    private readonly sink: BridgeSink,
    private readonly isRunning: () => boolean,
    private readonly onOpened: () => void,
  ) {}

  async run() {
    this.device.open();
    try {
      const usbInterface = this.device.interface(ACCESSORY_INTERFACE);
      usbInterface.claim();
      try {
        this.findEndpoints(usbInterface.endpoints);
        this.onOpened();
        this.sink.log("Đã mở kết nối USB, chờ app UHF");
        this.sink.state("usb_open");
        const link = new AppLink((command) => this.write(command), this.commands, this.autoStart, this.sink);
        while (this.isRunning()) {
          const chunk = await this.readOnce();
          if (chunk) await link.feed(chunk);
          await link.tick();
        }
      } finally {
        await new Promise<void>((resolve) => usbInterface.release(true, () => resolve()));
      }
    } finally {
      closeQuietly(this.device);
    }
  }

  private findEndpoints(endpoints: Endpoint[]) {
    const input = endpoints.find((endpoint) => endpoint.direction === "in");
    const output = endpoints.find((endpoint) => endpoint.direction === "out");
    if (!input || !output) throw new Error("accessory thiếu endpoint");
    this.input = input as InEndpoint;
    this.output = output as OutEndpoint;
    this.input.timeout = READ_TIMEOUT_MS;
    this.output.timeout = WRITE_TIMEOUT_MS;
  }

  private async readOnce() {
    try {
      return await new Promise<Buffer | undefined>((resolve, reject) => {
        this.input.transfer(READ_SIZE, (error, data) => (error ? reject(error) : resolve(data)));
      });
    } catch (error) {
      if (isTimeout(error)) return undefined;
      throw error;
    }
  }

  private async write(command: string) {
    try {
      await new Promise<void>((resolve, reject) => {
        this.output.transfer(Buffer.from(`${command}\n`), (error) => (error ? reject(error) : resolve()));
      });
      return true;
    } catch (error) {
      if (isTimeout(error)) return false;
      throw error;
    }
  }
}

export class UsbBridge implements Bridge {
  private readonly commands: string[] = [];
  private running = false;
  private finished: Promise<void> = Promise.resolve();

  constructor(
    private readonly vendors: number[],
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
    await this.finished.catch(() => undefined);
  }

  send(command: string) {
    this.commands.push(command);
  }

  private findAccessory() {
    return getDeviceList().find(({ deviceDescriptor }) => {
      return deviceDescriptor.idVendor === GOOGLE_VID && ACCESSORY_PIDS.has(deviceDescriptor.idProduct);
    });
  }

  private findAndroid() {
    const devices = getDeviceList();
    for (const vendor of this.vendors) {
      const device = devices.find(({ deviceDescriptor }) => deviceDescriptor.idVendor === vendor);
      if (device) return device;
    }
    return undefined;
  }

  private async loop() {
    let nextHandshake = 0;
    let waiting = false;
    let portBusy = false;
    while (this.running) {
      const accessory = this.findAccessory();
      if (accessory) {
        waiting = false;
        try {
          await new Session(
            accessory,
            this.commands,
            this.autoStart,
            this.sink,
            () => this.running,
            () => { portBusy = false; },
          ).run();
        } catch (error) {
          if (!isPortBusy(error)) {
            this.sink.log(`Kết nối USB đã đóng: ${(error as Error).message}`);
            this.sink.state("waiting");
          } else if (!portBusy) {
            portBusy = true;
            this.sink.log("Cổng USB đang bị chương trình khác giữ, có thể là một bản bridge khác");
            this.sink.state("busy");
          }
        }
        await sleep(POLL_MS);
        continue;
      }
      const android = this.findAndroid();
      if (android && Date.now() >= nextHandshake) {
        nextHandshake = Date.now() + HANDSHAKE_RETRY_MS;
        waiting = false;
        try {
          const protocol = await handshake(android);
          this.sink.log(`Đã bắt tay AOA (protocol ${protocol}), chờ thiết bị kết nối lại`);
          this.sink.state("handshake");
        } catch (error) {
          this.sink.log(`Bắt tay thất bại: ${(error as Error).message}`);
        }
      } else if (!android && !waiting) {
        waiting = true;
        this.sink.log("Chờ cắm máy quét");
        this.sink.state("waiting");
      }
      await sleep(POLL_MS);
    }
  }
}
