"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { redirectToLogin } from "./api";

const POLL_MS = 2000;

/** Tải JSON và làm mới định kỳ để thấy lượt quét mới mà không cần tải lại trang. */
export function usePolling<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<number | null>(null);
  const latestUrl = useRef(url);
  latestUrl.current = url;

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(url, { cache: "no-store" });
      setStatus(response.status);
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as T;
      // Bộ lọc có thể đã đổi trong lúc chờ phản hồi.
      if (latestUrl.current === url) setData(body);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [url]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  return { data, failed, status, refresh };
}
