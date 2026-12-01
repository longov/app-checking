// Giao diện chạy trong sandbox, chỉ gọi được các hàm dưới đây.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("uhf", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  getStatus: () => ipcRenderer.invoke("status:get"),
  start: (settings) => ipcRenderer.invoke("agent:start", settings),
  stop: () => ipcRenderer.invoke("agent:stop"),
  setMode: (mode) => ipcRenderer.invoke("agent:mode", mode),
  scan: (on, password, needTid) => ipcRenderer.invoke("agent:scan", on, password, needTid),
  clear: () => ipcRenderer.invoke("agent:clear"),
  exportTags: () => ipcRenderer.invoke("tags:export"),
  loadBatch: (path) => ipcRenderer.invoke("batch:load", path),
  onCleared: (callback) => ipcRenderer.on("cleared", () => callback()),
  openDashboard: () => ipcRenderer.invoke("dashboard:open"),
  reserved: (request) => ipcRenderer.invoke("reserved:run", request),
  conceryAvailable: () => ipcRenderer.invoke("concery:available"),
  concery: (query) => ipcRenderer.invoke("concery:get", query),
  setConceryCheckin: (options) => ipcRenderer.invoke("concery:checkin", options),
  getConceryScans: () => ipcRenderer.invoke("concery:scans"),
  onConceryScan: (callback) => ipcRenderer.on("concery-scan", (_event, entry) => callback(entry)),
  readSettings: () => ipcRenderer.invoke("reader:read"),
  applySettings: (patch) => ipcRenderer.invoke("reader:apply", patch),
  onStatus: (callback) => ipcRenderer.on("status", (_event, status) => callback(status)),
  onLog: (callback) => ipcRenderer.on("log", (_event, line) => callback(line)),
  onTags: (callback) => ipcRenderer.on("tags", (_event, tags) => callback(tags)),
});
