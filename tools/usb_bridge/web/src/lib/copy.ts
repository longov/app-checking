import type { ConnectionState, Transport } from "./protocol";

type Step = { state: ConnectionState; name: string };

const LAST_STEPS: Step[] = [
  { state: "app_ready", name: "App sẵn sàng" },
  { state: "scanning", name: "Đang quét" },
];

const USB_STEPS: Step[] = [
  { state: "waiting", name: "Chờ cắm máy" },
  { state: "handshake", name: "Bắt tay AOA" },
  { state: "usb_open", name: "Mở USB" },
  ...LAST_STEPS,
];

const BLE_STEPS: Step[] = [
  { state: "waiting", name: "Tìm máy quét" },
  { state: "handshake", name: "Ghép nối" },
  { state: "usb_open", name: "Mở Bluetooth" },
  ...LAST_STEPS,
];

const WIFI_STEPS: Step[] = [{ state: "waiting", name: "Chờ app kết nối" }, ...LAST_STEPS];

export const stepsFor = (transport: Transport | undefined) => {
  if (transport === "ble") return BLE_STEPS;
  if (transport === "wifi") return WIFI_STEPS;
  return USB_STEPS;
};

export const TRANSPORT_LABELS: Record<Transport, string> = {
  usb: "USB",
  ble: "Bluetooth",
  wifi: "Wi-Fi",
};

export const ERRORS: Record<string, string> = {
  app_not_in_foreground: "App đang chạy nền nên không thể bắt đầu quét.",
  start_failed: "App không bắt đầu quét được.",
  invalid_password: "Mật khẩu phải gồm 8 ký tự hex.",
  unknown_command: "App không hiểu lệnh này.",
};

export const isAppUp = (state: ConnectionState) => state === "app_ready" || state === "scanning";
