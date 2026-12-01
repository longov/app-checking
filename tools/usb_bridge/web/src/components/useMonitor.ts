"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ERRORS } from "@/lib/copy";
import type {
  CheckInEvent,
  Command,
  DeviceMessage,
  DeviceSummary,
  LiveEvent,
  LogEntry,
  SettingsPatch,
  TagRecord,
} from "@/lib/protocol";
import { sendJson } from "./api";

const LOG_LIMIT = 300;
const ATTENDANCE_LIMIT = 20;
const RATE_WINDOW_MS = 2000;
const RATE_REFRESH_MS = 500;
const TOAST_MS = 6000;
const SELECTED_KEY = "uhf.selectedDevice";

export interface SeenTag extends TagRecord {
  seen?: number;
}

export interface DeviceView extends DeviceSummary {
  tags: SeenTag[];
  log: LogEntry[];
  rate: number;
}

export interface MonitorView {
  connected: boolean;
  devices: DeviceSummary[];
  selected: DeviceView | null;
}

interface DeviceDraft {
  summary: DeviceSummary;
  tags: Map<string, SeenTag>;
  log: LogEntry[];
  readTimes: number[];
  rate: number;
}

function readSaved() {
  try {
    return localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

/** Máy đã chọn lần trước, nếu không thì máy đang kết nối, cuối cùng là máy đầu tiên. */
function pickDevice(devices: DeviceSummary[], current: string | null) {
  const ids = new Set(devices.map(({ id }) => id));
  if (current && ids.has(current)) return current;
  const saved = readSaved();
  if (saved && ids.has(saved)) return saved;
  return (devices.find(({ connected }) => connected) ?? devices[0])?.id ?? null;
}

export function useMonitor() {
  const [view, setView] = useState<MonitorView>({ connected: false, devices: [], selected: null });
  const [toast, setToast] = useState("");
  const [attendance, setAttendance] = useState<CheckInEvent[]>([]);
  /** Lượt vừa quét sau khi mở trang, để hiện thẻ nổi. Lượt có sẵn trong snapshot thì không hiện. */
  const [latest, setLatest] = useState<CheckInEvent | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const selectedRef = useRef<string | null>(null);
  const flushRef = useRef<() => void>(() => undefined);

  const showToast = useCallback((message: string) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), TOAST_MS);
  }, []);

  useEffect(() => {
    const devices = new Map<string, DeviceDraft>();
    let connected = false;
    let frame = 0;

    // Thẻ có thể đến dày, nên chỉ vẽ lại mỗi khung hình một lần.
    const flush = () => {
      frame = 0;
      const list = [...devices.values()].map(({ summary }) => summary);
      const id = pickDevice(list, selectedRef.current);
      selectedRef.current = id;
      const draft = id ? devices.get(id) : undefined;
      setView({
        connected,
        devices: list,
        selected: draft
          ? {
              ...draft.summary,
              tags: [...draft.tags.values()].sort((a, b) => (b.seen ?? 0) - (a.seen ?? 0)),
              log: draft.log.slice(),
              rate: draft.rate,
            }
          : null,
      });
    };
    flushRef.current = flush;
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(flush);
    };

    const onMessage = (draft: DeviceDraft, message: DeviceMessage) => {
      if (message.type === "tag") {
        const { type: _type, ...tag } = message;
        draft.readTimes.push(Date.now());
        draft.tags.set(tag.epc, { ...draft.tags.get(tag.epc), ...tag, seen: Date.now() });
      } else if (message.type === "error" && draft.summary.id === selectedRef.current) {
        showToast(ERRORS[message.message] ?? message.message);
      }
    };

    const onEvent = (event: LiveEvent) => {
      switch (event.kind) {
        case "snapshot":
          devices.clear();
          for (const { tags, history, ...summary } of event.devices) {
            devices.set(summary.id, {
              summary,
              tags: new Map(tags.map((tag) => [tag.epc, tag])),
              log: history.slice(-LOG_LIMIT),
              readTimes: [],
              rate: 0,
            });
          }
          setAttendance(event.attendance ?? []);
          break;
        case "attendance":
          setAttendance((prev) => [event.event, ...prev.filter(({ id }) => id !== event.event.id)].slice(0, ATTENDANCE_LIMIT));
          setLatest(event.event);
          break;
        case "device": {
          const draft = devices.get(event.device.id);
          if (draft) draft.summary = event.device;
          else devices.set(event.device.id, { summary: event.device, tags: new Map(), log: [], readTimes: [], rate: 0 });
          break;
        }
        case "removed":
          devices.delete(event.deviceId);
          break;
        case "cleared": {
          const draft = devices.get(event.deviceId);
          if (draft) Object.assign(draft, { tags: new Map(), log: [], readTimes: [], rate: 0 });
          break;
        }
        case "attendanceCleared":
          setAttendance((prev) => prev.filter(({ deviceId }) => deviceId !== event.deviceId));
          break;
        case "person": {
          const draft = devices.get(event.deviceId);
          if (!draft) break;
          draft.tags.set(event.epc, {
            epc: event.epc,
            ...draft.tags.get(event.epc),
            ...(event.person ?? { userId: undefined, name: undefined, status: undefined, statusAt: undefined }),
          });
          break;
        }
        case "entry": {
          const draft = devices.get(event.deviceId);
          if (!draft) break;
          draft.log.push(event.entry);
          if (draft.log.length > LOG_LIMIT) draft.log.shift();
          if (event.message) onMessage(draft, event.message);
          break;
        }
      }
      schedule();
    };

    const source = new EventSource("/api/live/events");
    source.onopen = () => {
      connected = true;
      schedule();
    };
    source.onerror = () => {
      connected = false;
      schedule();
    };
    source.onmessage = (message) => onEvent(JSON.parse(message.data));

    const rateTimer = setInterval(() => {
      const cutoff = Date.now() - RATE_WINDOW_MS;
      for (const draft of devices.values()) {
        draft.readTimes = draft.readTimes.filter((time) => time >= cutoff);
        draft.rate = draft.readTimes.length / (RATE_WINDOW_MS / 1000);
      }
      schedule();
    }, RATE_REFRESH_MS);

    return () => {
      source.close();
      clearInterval(rateTimer);
      cancelAnimationFrame(frame);
    };
  }, [showToast]);

  const select = useCallback((id: string) => {
    selectedRef.current = id;
    try {
      localStorage.setItem(SELECTED_KEY, id);
    } catch {
      // Trình duyệt chặn lưu trữ thì chỉ không nhớ được lựa chọn.
    }
    flushRef.current();
  }, []);

  const call = useCallback(
    async (method: string, path: string, body?: object) => {
      const id = selectedRef.current;
      if (!id) return;
      const { error } = await sendJson(method, `/api/live/devices/${encodeURIComponent(id)}${path}`, body);
      if (error) showToast(error);
      return !error;
    },
    [showToast],
  );

  return {
    view,
    toast,
    attendance,
    latest,
    dismissLatest: useCallback(() => setLatest(null), []),
    select,
    sendCommand: useCallback((command: Command) => call("POST", "/command", { command }), [call]),
    clear: useCallback(() => call("POST", "/clear"), [call]),
    readSettings: useCallback(() => call("POST", "/command", { command: "settings" }), [call]),
    saveSettings: useCallback((patch: SettingsPatch) => call("POST", "/settings", patch), [call]),
    forget: useCallback(() => call("DELETE", ""), [call]),
  };
}
