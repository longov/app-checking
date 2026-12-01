import type { BridgeCommand, Command, ConnectionState, DeviceMessage } from "@shared/contract.js";

/** Nơi nhận mọi thứ bridge báo ra, do hub cung cấp. */
export interface BridgeSink {
  log(line: string): void;
  state(state: ConnectionState): void;
  message(line: string, message: DeviceMessage): void;
}

export interface Bridge {
  /** Chạy tới khi stop() được gọi, reject nếu bridge hỏng. */
  run(): Promise<void>;
  stop(): Promise<void>;
  send(command: BridgeCommand | Command): void;
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
