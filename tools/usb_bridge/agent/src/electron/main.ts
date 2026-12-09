import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import fs from "node:fs";
import { DEFAULT_TAG_PASSWORD } from "./constants.js";
import { getShow, listShows } from "./shows.js";
import { listCardTypes, loadMintConfig, mintCards } from "./mint.js";
import { ConceryCheckin, conceryGet, loadConcery, parseQuery } from "./concery.js";
import path from "node:path";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import type { CheckInMode, ConnectionState, NfcResultMessage, ReaderSettings, ReservedResultMessage } from "@shared/contract.js";
import { Agent, defaultId, defaultName, releaseNative } from "../agent.js";
import { deviceSocketUrl, loadFixed, loadSettings, parseSettings, saveSettings, type AppSettings } from "./settings.js";

const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const UI_DIR = path.join(APP_DIR, "ui");
const MODES: CheckInMode[] = ["off", "toggle", "checkin", "checkout"];
/** Có khi app được đóng gói kèm build-config.json: server và token cố định. */
const fixed = loadFixed(APP_DIR);
const concery = loadConcery(APP_DIR);
// .env cạnh package.json (đóng gói kèm app) bổ sung biến môi trường; biến đã đặt sẵn thì giữ nguyên.
// Đọc bằng fs vì process.loadEnvFile không đọc được file nằm trong app.asar.
try {
  for (const [key, value] of Object.entries(parseEnv(fs.readFileSync(path.join(APP_DIR, ".env"), "utf8")))) {
    process.env[key] ??= value;
  }
} catch {
  // Không có .env thì chỉ dùng biến môi trường sẵn có.
}
/**
 * Mật khẩu Kill/Access (8 hex) chỉ nằm ở main process: UHF_TAG_PASSWORD từ env hoặc .env,
 * không có hoặc sai định dạng thì dùng DEFAULT_TAG_PASSWORD trong constants.ts.
 */
const TAG_PASSWORD = ((value) => (/^[0-9A-F]{8}$/.test(value) ? value : DEFAULT_TAG_PASSWORD))(process.env.UHF_TAG_PASSWORD?.trim().toUpperCase() ?? "");
/** Gửi lượt quét lên Concery để check-in/checkout, null nếu không có concery.json. */
const conceryCheckin = concery ? new ConceryCheckin(concery, (entry) => send("concery-scan", entry)) : null;
const LOG_LIMIT = 300;
/** Giữ tối đa chừng này thẻ khác nhau trong danh sách; quá thì bỏ thẻ lâu nhất không đọc lại. */
const TAG_LIMIT = 1000;
/** Gộp các lần cập nhật danh sách thẻ để giao diện không phải vẽ lại theo từng lượt đọc. */
const TAG_PUSH_MS = 200;

/** Một thẻ trong danh sách tab Quét, gộp theo EPC. */
interface TagRow {
  epc: string;
  tid: string;
  user: string;
  rssi: number | null;
  /** Kill + access password (16 hex) đọc được gần nhất, rỗng nếu chưa đọc được. */
  reserved: string;
  /** Số lượt đọc thẻ này kể từ lần xoá gần nhất. */
  count: number;
  /** Trường count (cộng dồn) của dòng gần nhất từ app, để tính số lượt đọc khi BLE gộp nhiều lượt thành một dòng. */
  deviceCount?: number;
  /** Thời điểm đọc gần nhất, ms. */
  lastSeen: number;
}

interface Status {
  running: boolean;
  server: boolean;
  state: ConnectionState;
  reads: number;
  mode: CheckInMode;
  /** Cài đặt đầu đọc app báo lần gần nhất, null nếu chưa đọc. */
  settings: ReaderSettings | null;
  settingsError: { key: string; error: string } | null;
}

let settings: AppSettings;
let agent: Agent | null = null;
const IDLE: Status = { running: false, server: false, state: "stopped", reads: 0, mode: "off", settings: null, settingsError: null };
let status: Status = IDLE;
const logs: string[] = [];
const tags = new Map<string, TagRow>();
let tagTimer: NodeJS.Timeout | undefined;
let mainWindow: BrowserWindow | null = null;
let dashboard: BrowserWindow | null = null;

const send = (channel: string, payload: unknown) => mainWindow?.webContents.send(channel, payload);

function setStatus(change: Partial<Status>) {
  status = { ...status, ...change };
  send("status", status);
}

function addLog(line: string) {
  const entry = `${new Date().toLocaleTimeString("vi-VN", { hour12: false })}  ${line}`;
  logs.push(entry);
  if (logs.length > LOG_LIMIT) logs.shift();
  send("log", entry);
}

/** Danh sách thẻ lưu trên máy, mở lại app vẫn còn. Chỉ nút Xoá mới xoá file này. */
const tagsFile = () => path.join(app.getPath("userData"), "tags.json");

function saveTags() {
  try {
    const file = tagsFile();
    fs.writeFileSync(`${file}.tmp`, JSON.stringify([...tags.values()]));
    fs.renameSync(`${file}.tmp`, file);
  } catch (error) {
    addLog(`Không lưu được danh sách thẻ: ${String(error)}`);
  }
}

function loadTags() {
  try {
    const saved = JSON.parse(fs.readFileSync(tagsFile(), "utf8")) as TagRow[];
    for (const tag of saved) if (tag && typeof tag.epc === "string") tags.set(tag.epc, tag);
  } catch {
    // Chưa có file hoặc file hỏng thì bắt đầu danh sách trống.
  }
}

function pushTags() {
  if (tagTimer) return;
  tagTimer = setTimeout(() => {
    tagTimer = undefined;
    send("tags", [...tags.values()]);
    saveTags();
  }, TAG_PUSH_MS);
}

const csvCell = (value: string | number | null) => {
  const text = value === null ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

function tagsCsv(): string {
  const header = ["EPC", "TID", "User", "Kill", "Access", "RSSI", "Lượt đọc", "Lần đọc cuối"];
  const rows = [...tags.values()].reverse().map((tag) => [
    tag.epc,
    tag.tid,
    tag.user,
    tag.reserved.length >= 16 ? tag.reserved.slice(0, 8) : "",
    tag.reserved.length >= 16 ? tag.reserved.slice(8, 16) : "",
    tag.rssi,
    tag.count,
    new Date(tag.lastSeen).toLocaleString("vi-VN", { hour12: false }),
  ]);
  // BOM để Excel đọc đúng tiếng Việt.
  return "\uFEFF" + [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/**
 * Ghi một dòng tag của app vào danh sách. Dòng không phải tag thì bỏ qua.
 * @returns số lượt đọc dòng này đại diện: BLE chỉ gửi dòng mới nhất của mỗi thẻ nên một dòng có thể là nhiều lượt.
 */
function recordTag(line: string): number {
  let message: Record<string, unknown>;
  try {
    message = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return 0;
  }
  if (message.type !== "tag" || typeof message.epc !== "string" || !message.epc) return 0;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const epc = message.epc.toUpperCase();
  const previous = tags.get(epc);
  const deviceCount = typeof message.count === "number" ? message.count : undefined;
  // count tăng thêm bao nhiêu thì bấy nhiêu lượt đọc; không có, hoặc app vừa xoá danh sách (count giảm), thì tính 1.
  const reads =
    deviceCount !== undefined && previous?.deviceCount !== undefined && deviceCount > previous.deviceCount
      ? deviceCount - previous.deviceCount
      : 1;
  // Xoá rồi thêm lại để Map giữ thẻ đọc gần nhất ở cuối, thẻ cũ nhất ở đầu.
  tags.delete(epc);
  tags.set(epc, {
    epc,
    tid: text(message.tid).toUpperCase() || previous?.tid || "",
    user: text(message.user) || previous?.user || "",
    rssi: typeof message.rssi === "number" ? message.rssi : (previous?.rssi ?? null),
    // Giữ giá trị đọc được gần nhất: lượt quét không bật "Kèm Reserved" thì không có trường này.
    reserved: text(message.reserved).toUpperCase() || previous?.reserved || "",
    count: (previous?.count ?? 0) + reads,
    deviceCount,
    lastSeen: Date.now(),
  });
  if (tags.size > TAG_LIMIT) tags.delete(tags.keys().next().value!);
  pushTags();
  conceryCheckin?.onTag(tags.get(epc)!.tid, epc, text(message.reserved).toUpperCase());
  return reads;
}

async function stopAgent() {
  const current = agent;
  if (!current) return;
  agent = null;
  addLog("Đang ngắt kết nối");
  await current.stop();
  setStatus({ ...IDLE, reads: status.reads });
}

async function startAgent() {
  await stopAgent();
  const { serverUrl, token, transport, name } = settings;
  const next = new Agent({
    server: deviceSocketUrl(serverUrl),
    token,
    transport,
    name: name || defaultName(transport),
    id: defaultId(transport),
    vendors: [0x0e8d],
    autoStart: false,
  });
  next.on("log", addLog);
  next.on("server", (connected) => setStatus({ server: connected }));
  next.on("mode", (mode) => setStatus({ mode }));
  next.on("state", (state) => setStatus({ state }));
  next.on("settings", (settings) => setStatus({ settings, settingsError: null }));
  next.on("settingsError", (key, error) => setStatus({ settingsError: { key, error } }));
  next.on("line", (line) => {
    if (!line.includes('"type":"tag"')) return;
    const reads = recordTag(line);
    if (reads > 0) setStatus({ reads: status.reads + reads });
  });
  agent = next;
  setStatus({ ...IDLE, running: true, state: "starting" });
  next.start();
}

/** Mở web quản lý trong app, chỉ cho đi trong trang của server, link ngoài mở bằng trình duyệt. */
function openDashboard() {
  if (!settings.serverUrl) return;
  if (dashboard && !dashboard.isDestroyed()) {
    dashboard.focus();
    return;
  }
  dashboard = new BrowserWindow({
    width: 1360,
    height: 900,
    title: "UHF - Trang quản lý",
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  const origin = new URL(settings.serverUrl).origin;
  dashboard.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });
  dashboard.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });
  void dashboard.loadURL(settings.serverUrl);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 640,
    minHeight: 520,
    title: "UHF Agent",
    webPreferences: {
      preload: path.join(UI_DIR, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  void mainWindow.loadFile(path.join(UI_DIR, "index.html"));
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

ipcMain.handle("settings:get", () => ({
  // Không gửi token cố định sang giao diện.
  settings: fixed ? { ...settings, token: "" } : settings,
  defaults: { usb: defaultName("usb"), ble: defaultName("ble") },
  locked: fixed !== null,
}));
ipcMain.handle("status:get", () => ({ status, logs, tags: [...tags.values()] }));
ipcMain.handle("agent:start", async (_event, input: unknown) => {
  const parsed = parseSettings(input, fixed);
  if (typeof parsed === "string") return { error: parsed };
  settings = parsed;
  saveSettings(app.getPath("userData"), settings);
  await startAgent();
  return { error: null };
});
ipcMain.handle("agent:stop", () => stopAgent());
ipcMain.handle("agent:mode", (_event, mode: unknown) => {
  const value = MODES.find((item) => item === mode);
  if (value) agent?.setMode(value);
});
ipcMain.handle("agent:scan", (_event, on: unknown, withPassword: unknown, needTid: unknown) => {
  if (!agent) return { error: "Agent chưa chạy." };
  return { error: agent.scan(on === true, withPassword === true ? TAG_PASSWORD : "", needTid === true) };
});
ipcMain.handle("agent:has-tag-password", () => TAG_PASSWORD !== "");
ipcMain.handle("agent:clear", () => {
  logs.length = 0;
  tags.clear();
  clearTimeout(tagTimer);
  tagTimer = undefined;
  setStatus({ reads: 0 });
  send("tags", []);
  saveTags();
  send("cleared", null);
  conceryCheckin?.clear();
  agent?.clear();
});
ipcMain.handle("dashboard:open", () => openDashboard());
/** Đọc file CSV có cột TID và EPC cho tab Ghi hàng loạt. Không có path thì hỏi chọn file. */
ipcMain.handle("batch:load", async (_event, input: unknown) => {
  let file = typeof input === "string" && input ? input : null;
  if (!file) {
    const options = { filters: [{ name: "CSV", extensions: ["csv"] }], properties: ["openFile" as const] };
    const picked = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    if (picked.canceled || picked.filePaths.length === 0) return { error: null, path: null, rows: [] };
    file = picked.filePaths[0];
  }
  try {
    const lines = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
    const cells = (line: string) => line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, "").toUpperCase());
    const header = cells(lines[0] ?? "");
    const tidAt = header.indexOf("TID");
    const epcAt = header.indexOf("EPC");
    if (tidAt < 0 || epcAt < 0) return { error: "File phải có cột TID và EPC ở dòng đầu.", path: file, rows: [] };
    const rows: { tid: string; epc: string }[] = [];
    const seen = new Set<string>();
    for (const line of lines.slice(1)) {
      const row = cells(line);
      const tid = row[tidAt] ?? "";
      const epc = row[epcAt] ?? "";
      if (!/^[0-9A-F]{8,64}$/.test(tid) || !/^[0-9A-F]{4,64}$/.test(epc) || epc.length % 4 !== 0 || seen.has(tid)) continue;
      seen.add(tid);
      rows.push({ tid, epc });
    }
    return { error: rows.length ? null : "Không có dòng TID/EPC hợp lệ nào.", path: file, rows };
  } catch (error) {
    return { error: `Không đọc được file: ${String(error)}`, path: file, rows: [] };
  }
});
ipcMain.handle("tags:export", async () => {
  if (tags.size === 0) return { error: "Chưa có thẻ nào.", path: null };
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const options = { defaultPath: path.join(app.getPath("downloads"), `the-da-quet-${stamp}.csv`), filters: [{ name: "CSV", extensions: ["csv"] }] };
  const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return { error: null, path: null };
  try {
    fs.writeFileSync(result.filePath, tagsCsv());
    addLog(`Đã xuất ${tags.size} thẻ ra ${result.filePath}`);
    return { error: null, path: result.filePath };
  } catch (error) {
    return { error: String(error), path: null };
  }
});

/** Chờ kết quả đọc/ghi Reserved từ app; ghi có đọc lại và thử lại nên cho thời gian rộng. */
const RESERVED_TIMEOUT_MS = 20_000;
let reservedBusy = false;
ipcMain.handle("reserved:run", async (_event, input: unknown) => {
  if (!agent) return { error: "Agent chưa chạy.", result: null };
  if (reservedBusy) return { error: "Đang chờ lệnh trước.", result: null };
  const value = (input ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof value[key] === "string" ? (value[key] as string) : undefined);
  const write = value.op === "write";
  const lock = value.op === "lock" || value.op === "unlock" ? value.op : undefined;
  const current = agent;
  // Kết quả về qua BLE/USB sau khi gửi, nên đăng ký chờ ngay sau lệnh gửi vẫn kịp.
  const error =
    value.op === "epc"
      ? current.epcCommand(text("tid") ?? "", text("password") ?? "", text("epc") ?? "")
      : current.reservedCommand(text("tid") ?? "", text("password") ?? "", write ? (text("kill") ?? "") : undefined, write ? (text("access") ?? "") : undefined, lock);
  if (error) return { error, result: null };
  const result = new Promise<ReservedResultMessage | null>((resolve) => {
    const onResult = (message: ReservedResultMessage) => {
      clearTimeout(timer);
      current.off("reservedResult", onResult);
      resolve(message);
    };
    const timer = setTimeout(() => {
      current.off("reservedResult", onResult);
      resolve(null);
    }, RESERVED_TIMEOUT_MS);
    current.on("reservedResult", onResult);
  });
  reservedBusy = true;
  try {
    const message = await result;
    if (!message) return { error: "Máy quét không trả lời. Kiểm tra app UHF đang mở và thử lại.", result: null };
    const verb = { read: "Đọc mật khẩu", write: "Ghi mật khẩu", lock: "Khoá", unlock: "Mở khoá", epc: "Ghi EPC" }[message.op] ?? message.op;
    addLog(`${verb} thẻ ${message.tid}: ${message.ok ? "thành công" : `lỗi ${message.error ?? ""}`}${message.op === "epc" && message.epc ? `, EPC ${message.epc}` : ""}`);
    return { error: null, result: message };
  } finally {
    reservedBusy = false;
  }
});
ipcMain.handle("concery:available", () => concery !== null);
ipcMain.handle("concery:checkin", (_event, input: unknown) => {
  const value = (input ?? {}) as Record<string, unknown>;
  conceryCheckin?.configure({ ...value, password: value.verify === true ? TAG_PASSWORD : "" });
});
ipcMain.handle("concery:scans", () => conceryCheckin?.entries ?? []);
/** Mint thẻ: FAST_TRACK_API_URL + FAST_TRACK_ADMIN_JWT trong .env (hoặc concery.json). */
const mintConfig = loadMintConfig(APP_DIR);
ipcMain.handle("mint:available", () => mintConfig !== null);
ipcMain.handle("mint:types", () => (mintConfig ? listCardTypes(mintConfig) : { data: null, error: "Chưa cấu hình JWT admin." }));
ipcMain.handle("mint:run", async (_event, input: unknown) => {
  if (!mintConfig) return { data: null, error: "Chưa cấu hình JWT admin." };
  const result = await mintCards(mintConfig, input);
  if (result.data) addLog(`Mint ${result.data.cards.length} thẻ${result.data.recovered ? " (lấy lại thẻ đã mint)" : ""}${result.data.batchId ? `, lô ${result.data.batchId}` : ""}`);
  else addLog(`Mint lỗi: ${result.error}`);
  return result;
});

/** Chờ người dùng cầm thẻ chạm vào NFC của máy quét: app chờ 60 giây, ở đây chờ dư một chút. */
const NFC_TIMEOUT_MS = 75_000;
let nfcBusy = false;
ipcMain.handle("nfc:write", async (_event, cardId: unknown) => {
  if (!agent) return { error: "Agent chưa chạy.", result: null };
  if (nfcBusy) return { error: "Đang chờ lượt ghi NFC trước.", result: null };
  const current = agent;
  const id = typeof cardId === "string" ? cardId.trim().toLowerCase() : "";
  const error = current.nfcWrite(id);
  if (error) return { error, result: null };
  nfcBusy = true;
  try {
    const message = await new Promise<NfcResultMessage | null>((resolve) => {
      const onResult = (result: NfcResultMessage) => {
        if (result.card_id.toLowerCase() !== id) return;
        clearTimeout(timer);
        current.off("nfcResult", onResult);
        resolve(result);
      };
      const timer = setTimeout(() => {
        current.off("nfcResult", onResult);
        resolve(null);
      }, NFC_TIMEOUT_MS);
      current.on("nfcResult", onResult);
    });
    if (!message) return { error: "Máy quét không trả lời lệnh ghi NFC.", result: null };
    addLog(`Ghi NFC ${id}: ${message.ok ? `thành công, UID ${message.uid ?? "?"}` : `lỗi ${message.error ?? ""}`}`);
    return { error: null, result: message };
  } finally {
    nfcBusy = false;
  }
});
ipcMain.handle("nfc:cancel", () => agent?.nfcCancel());
ipcMain.handle("shows:list", (_event, cursor: unknown) => listShows(cursor));
ipcMain.handle("shows:get", (_event, id: unknown) => getShow(id));
ipcMain.handle("concery:get", (_event, input: unknown) => {
  if (!concery) return { data: null, error: "Chưa cấu hình Concery (concery.json)." };
  const query = parseQuery(input);
  if (!query) return { data: null, error: "Truy vấn không hợp lệ." };
  return conceryGet(concery, query);
});
ipcMain.handle("reader:read", () => agent?.readSettings());
ipcMain.handle("reader:apply", (_event, patch: unknown) => {
  if (!agent) return { error: "Agent chưa chạy." };
  const error = agent.applySettings(patch);
  if (!error) setStatus({ settingsError: null });
  return { error };
});

// Cổng USB chỉ một chương trình giữ được, nên chỉ cho chạy một bản app.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });

  void app.whenReady().then(() => {
    settings = loadSettings(app.getPath("userData"), fixed);
    loadTags();
    createWindow();
    if (settings.serverUrl) void startAgent();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => app.quit());

  // Trả cổng USB và kết nối Bluetooth trước khi thoát. Thoát hẳn bằng app.exit vì thư viện
  // Bluetooth native có thể giữ tiến trình lại sau khi đã đóng hết cửa sổ.
  let quitting = false;
  app.on("before-quit", (event) => {
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    void stopAgent()
      .then(releaseNative)
      .finally(() => app.exit(0));
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => app.quit());
}
