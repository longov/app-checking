"use client";

import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import CircleIcon from "@mui/icons-material/Circle";
import { TRANSPORT_LABELS } from "@/lib/copy";
import { mono } from "@/theme";
import { CheckInFeed, CheckInPopup } from "./CheckInFeed";
import { ConnectionPanel } from "./ConnectionPanel";
import { Controls } from "./Controls";
import { DeviceSettings } from "./DeviceSettings";
import { TagTable } from "./TagTable";
import { Page, Panel } from "./ui";
import { useMonitor } from "./useMonitor";
import { WireLog } from "./WireLog";

const twoColumns = (left: string) => ({
  display: "grid",
  gap: 2,
  gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: `minmax(0, ${left}) minmax(0, 2fr)` },
});

export function Monitor() {
  const { view, toast, attendance, latest, dismissLatest, select, sendCommand, clear, forget, readSettings, saveSettings } =
    useMonitor();
  const { selected, devices } = view;

  return (
    <Page
      title="Giám sát"
      extra={
        <Chip
          sx={{ ml: "auto" }}
          variant="outlined"
          size="small"
          icon={<CircleIcon sx={{ fontSize: 10 }} color={view.connected ? "success" : "error"} />}
          label={view.connected ? "Đã nối với server" : "Mất kết nối với server, đang thử lại"}
        />
      }
    >
      <CheckInPopup event={latest} onClose={dismissLatest} />
      <CheckInFeed events={attendance} />

      <Panel title={`Máy quét (${devices.length})`}>
        {devices.length === 0 ? (
          <Typography color="text.secondary">
            Chưa có máy quét nào kết nối. Chạy agent trên máy tính cạnh máy quét (xem{" "}
            <Box component="code" sx={mono}>agent/.env.example</Box>), hoặc bật kết nối Wi-Fi trong app UHF.
          </Typography>
        ) : (
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }} role="group" aria-label="Chọn máy quét">
            {devices.map((device) => {
              const active = device.id === selected?.id;
              return (
                <Chip
                  key={device.id}
                  aria-pressed={active}
                  clickable
                  color={active ? "primary" : "default"}
                  variant={active ? "filled" : "outlined"}
                  onClick={() => select(device.id)}
                  icon={<CircleIcon sx={{ fontSize: 10 }} color={device.connected ? "success" : "error"} />}
                  label={
                    <>
                      {device.name}
                      <Box component="span" sx={{ ml: 1, opacity: 0.7 }}>{TRANSPORT_LABELS[device.transport]}</Box>
                    </>
                  }
                />
              );
            })}
          </Stack>
        )}
      </Panel>

      {selected && (
        <>
          <Box sx={twoColumns("3fr")}>
            <ConnectionPanel state={selected.state} transport={selected.transport} />
            <Controls device={selected} toast={toast} onCommand={sendCommand} onForget={forget} />
          </Box>
          <DeviceSettings key={selected.id} device={selected} onRead={readSettings} onSave={saveSettings} />
          <Box sx={twoColumns("3fr")}>
            <TagTable tags={selected.tags} reads={selected.reads} rate={selected.rate} onClear={clear} />
            <WireLog key={selected.id} entries={selected.log} />
          </Box>
        </>
      )}
    </Page>
  );
}
