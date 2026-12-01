import { existsSync } from "node:fs";
import { Agent, defaultId, defaultName, type LocalTransport } from "./agent.js";

if (existsSync(".env")) process.loadEnvFile(".env");

const value = (name: string) => process.env[name]?.trim() || undefined;

const transport = (value("UHF_TRANSPORT") ?? "usb") as LocalTransport;
if (transport !== "usb" && transport !== "ble") {
  console.error("UHF_TRANSPORT phải là usb hoặc ble");
  process.exit(1);
}
const server = value("UHF_SERVER");
if (!server) {
  console.error("Thiếu UHF_SERVER, xem agent/.env.example");
  process.exit(1);
}

const agent = new Agent({
  server,
  token: value("UHF_DEVICE_TOKEN") ?? "",
  transport,
  name: value("UHF_DEVICE_NAME") ?? defaultName(transport),
  id: value("UHF_DEVICE_ID") ?? defaultId(transport),
  vendors: (value("UHF_VENDORS") ?? "0e8d").split(",").map((vendor) => parseInt(vendor, 16)),
  autoStart: value("UHF_AUTO_START") === "1",
});

agent.on("log", (line) => console.log(new Date().toLocaleTimeString("vi-VN", { hour12: false }), line));

async function shutdown() {
  console.log("Đang dừng agent");
  await agent.stop();
  process.exit(0);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
agent.start();
