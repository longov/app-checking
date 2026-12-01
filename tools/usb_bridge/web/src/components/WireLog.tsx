"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import type { LogEntry, LogKind } from "@/lib/protocol";
import { mono } from "@/theme";
import { Panel } from "./ui";

const STICK_TO_BOTTOM_PX = 24;

const LABELS: Record<LogKind, string> = { rx: "nhận", tx: "gửi", log: "log", system: "server" };
const COLORS: Record<LogKind, string> = { rx: "primary.main", tx: "warning.main", log: "text.secondary", system: "text.secondary" };
const FILTERS: { key: LogKind; label: string }[] = [
  { key: "rx", label: "nhận" },
  { key: "tx", label: "gửi" },
  { key: "log", label: "log" },
];

const clock = (at: number) => new Date(at).toLocaleTimeString("vi-VN", { hour12: false });

export function WireLog({ entries }: { entries: LogEntry[] }) {
  const [hidden, setHidden] = useState<ReadonlySet<LogKind>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  useLayoutEffect(() => {
    if (box.current && atBottom.current) box.current.scrollTop = box.current.scrollHeight;
  }, [entries, hidden]);

  const toggle = (kind: LogKind) => {
    const next = new Set(hidden);
    if (!next.delete(kind)) next.add(kind);
    setHidden(next);
  };

  const filters = (
    <Stack direction="row">
      {FILTERS.map(({ key, label }) => (
        <FormControlLabel
          key={key}
          sx={{ mr: 1, "& .MuiFormControlLabel-label": { fontSize: 13 } }}
          control={<Checkbox size="small" checked={!hidden.has(key)} onChange={() => toggle(key)} sx={{ p: 0.5 }} />}
          label={label}
        />
      ))}
    </Stack>
  );

  return (
    <Panel title="Luồng dữ liệu thô" action={filters}>
      <Box
        ref={box}
        sx={{ ...mono, height: 340 + 56 + 12, overflow: "auto", fontSize: 12, lineHeight: 1.55 }}
        onScroll={({ currentTarget: el }) => {
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_TO_BOTTOM_PX;
        }}
      >
        {entries
          .filter((entry) => !hidden.has(entry.kind === "system" ? "log" : entry.kind))
          .map((entry) => (
            <Box key={entry.id} sx={{ display: "grid", gridTemplateColumns: "62px 52px minmax(0, 1fr)", gap: 0.75, py: "1px" }}>
              <Box component="time" sx={{ color: "text.secondary" }}>{clock(entry.at)}</Box>
              <Box component="span" sx={{ fontWeight: 500, color: COLORS[entry.kind] }}>{LABELS[entry.kind]}</Box>
              <Box component="span" sx={{ overflowWrap: "anywhere" }}>{entry.line}</Box>
            </Box>
          ))}
      </Box>
    </Panel>
  );
}
