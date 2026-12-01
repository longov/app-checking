"use client";

import { useEffect, useState } from "react";
import type { CheckInEvent, LiveEvent } from "@/lib/protocol";

const LIMIT = 20;

/** Chỉ nghe các lượt điểm danh từ luồng sự kiện trực tiếp, lượt mới nhất ở đầu. */
export function useAttendanceFeed() {
  const [events, setEvents] = useState<CheckInEvent[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const source = new EventSource("/api/live/events");
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    source.onmessage = (message) => {
      const event = JSON.parse(message.data) as LiveEvent;
      if (event.kind === "snapshot") setEvents(event.attendance ?? []);
      else if (event.kind === "attendance") {
        setEvents((prev) => [event.event, ...prev.filter(({ id }) => id !== event.event.id)].slice(0, LIMIT));
      } else if (event.kind === "attendanceCleared") {
        setEvents((prev) => prev.filter(({ deviceId }) => deviceId !== event.deviceId));
      }
    };
    return () => source.close();
  }, []);

  return { events, connected };
}
