import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import RefreshIcon from "@mui/icons-material/Refresh";
import type { InventoryMode, ReaderSettings, Region, SettingsPatch } from "@shared/contract.js";
import type { Status } from "./bridge.js";

/** Cùng nhãn với khối cài đặt trên web (web/src/components/DeviceSettings.tsx). */
const REGIONS: { value: Region; label: string }[] = [
  { value: 4, label: "ETSI (865~868 MHz)" },
  { value: 8, label: "Mỹ (902~928 MHz)" },
  { value: 1, label: "Trung Quốc (840~845 MHz)" },
  { value: 2, label: "Trung Quốc (920~925 MHz)" },
  { value: 51, label: "Nam Phi (915~919 MHz)" },
  { value: 22, label: "Hàn Quốc" },
  { value: 50, label: "Nhật Bản" },
  { value: 128, label: "Morocco" },
  { value: 52, label: "New Zealand" },
];
const PROTOCOLS = ["ISO 18000-6C", "GB/T 29768", "GJB 7377.1", "ISO 18000-6B"];
const LINKS = ["DSB_ASK/FM0/40KHz", "PR_ASK/Miller4/250KHz", "PR_ASK/Miller4/300KHz", "DSB_ASK/FM0/400KHz"];
const SESSIONS = ["S0", "S1", "S2", "S3"];
const TARGETS = ["A", "B", "AB"];
const INVENTORY: { value: InventoryMode; label: string }[] = [
  { value: "epc", label: "EPC" },
  { value: "epc_tid", label: "EPC + TID" },
  { value: "epc_tid_user", label: "EPC + TID + User" },
];
const POWERS = Array.from({ length: 30 }, (_, index) => index + 1);

const SETTING_NAMES: Record<string, string> = {
  power: "công suất",
  region: "vùng tần số",
  protocol: "giao thức",
  rfLink: "tham số liên kết",
  session: "session",
  inventory: "chế độ đọc",
  fastId: "FastID",
  tagFocus: "TagFocus",
};
const SETTING_ERRORS: Record<string, string> = {
  busy_scanning: "App đang quét, dừng quét trước khi đổi cài đặt.",
  set_failed: "Module UHF không nhận giá trị này.",
  invalid_setting_value: "Giá trị không hợp lệ.",
  unknown_setting: "App chưa hỗ trợ cài đặt này, hãy cập nhật app.",
  reader_unavailable: "App chưa mở được module UHF.",
};

type Draft = Partial<ReaderSettings>;
type Key = keyof ReaderSettings;

/** Những mục đã sửa khác với giá trị hiện tại của máy. */
function buildPatch(draft: Draft, current: ReaderSettings | null): SettingsPatch {
  const changed = (key: Key) => draft[key] !== undefined && draft[key] !== current?.[key];
  const patch: SettingsPatch = {};
  for (const key of ["power", "region", "protocol", "rfLink", "fastId", "tagFocus"] as const) {
    if (changed(key)) Object.assign(patch, { [key]: draft[key] });
  }
  if (changed("session") || changed("target")) {
    patch.session = draft.session ?? current?.session ?? undefined;
    patch.target = draft.target ?? current?.target ?? undefined;
  }
  const inventory = draft.inventory ?? current?.inventory;
  if (changed("inventory") || (inventory === "epc_tid_user" && (changed("userOffset") || changed("userLength")))) {
    patch.inventory = inventory ?? undefined;
    if (inventory === "epc_tid_user") {
      patch.userOffset = draft.userOffset ?? current?.userOffset ?? 0;
      patch.userLength = draft.userLength ?? current?.userLength ?? 6;
    }
  }
  return patch;
}

const grid = { display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" } } as const;

export function ReaderSettingsPanel({ status }: { status: Status }) {
  const [draft, setDraft] = useState<Draft>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { settings, settingsError, state } = status;
  const appUp = status.running && (state === "app_ready" || state === "scanning");
  const scanning = state === "scanning";
  const editable = appUp && !scanning && settings !== null && !saving;
  const patch = buildPatch(draft, settings);
  const dirty = Object.keys(patch).length > 0;

  const value = <K extends Key>(key: K): ReaderSettings[K] | undefined =>
    (draft[key] as ReaderSettings[K] | undefined) ?? settings?.[key] ?? undefined;
  const set = <K extends Key>(key: K, next: ReaderSettings[K]) => setDraft((prev) => ({ ...prev, [key]: next }));

  const select = <K extends Key>(key: K, label: string, options: { value: ReaderSettings[K]; label: string }[]) => (
    <TextField
      select
      size="small"
      label={label}
      disabled={!editable}
      value={value(key) === undefined ? "" : String(value(key))}
      onChange={(event) => {
        const option = options.find((item) => String(item.value) === event.target.value);
        if (option) set(key, option.value);
      }}
    >
      {options.map((option) => (
        <MenuItem key={String(option.value)} value={String(option.value)}>{option.label}</MenuItem>
      ))}
    </TextField>
  );

  const number = (key: "userOffset" | "userLength", label: string, min: number, max: number) => (
    <TextField
      size="small"
      type="number"
      label={label}
      disabled={!editable}
      value={value(key) ?? ""}
      slotProps={{ htmlInput: { min, max } }}
      onChange={(event) => {
        const next = Number.parseInt(event.target.value, 10);
        if (Number.isInteger(next)) set(key, Math.min(max, Math.max(min, next)));
      }}
    />
  );

  const toggle = (key: "fastId" | "tagFocus", label: string) => (
    <FormControlLabel
      disabled={!editable}
      label={label}
      control={<Switch checked={value(key) ?? false} onChange={(event) => set(key, event.target.checked)} />}
    />
  );

  // Giữ bản nháp sau khi gửi: mục ghi được sẽ tự khớp khi app báo cài đặt mới, mục lỗi vẫn hiện để thử lại.
  const apply = async () => {
    setSaving(true);
    const result = await window.uhf.applySettings(patch);
    setSaving(false);
    setError(result.error);
  };

  let hint = "";
  if (!appUp) hint = "Mở app UHF trên máy quét để xem và đổi cài đặt.";
  else if (scanning) hint = "Dừng quét trước khi đổi cài đặt.";
  else if (!settings) hint = "Đang chờ app gửi cài đặt. Nếu lâu không thấy, bấm Đọc lại; app cũ chưa hỗ trợ cài đặt từ xa.";

  return (
    <Card component="section" aria-label="Cài đặt máy quét">
      <CardContent>
        <Stack direction="row" sx={{ alignItems: "center", mb: 1.5, minHeight: 28 }}>
          <Typography component="h2" sx={{ fontSize: 14, fontWeight: 600, mr: "auto", color: "var(--hui-text)" }}>
            Cài đặt máy quét
          </Typography>
          <Button size="small" variant="outlined" startIcon={<RefreshIcon />} disabled={!appUp} onClick={() => void window.uhf.readSettings()}>
            Đọc lại
          </Button>
        </Stack>
        <Stack spacing={2}>
          {hint && <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>{hint}</Typography>}
          <Box sx={grid}>
            {select("power", "Công suất (dBm)", POWERS.map((power) => ({ value: power, label: String(power) })))}
            {select("region", "Vùng tần số", REGIONS)}
            {select("protocol", "Giao thức", PROTOCOLS.map((label, index) => ({ value: index, label })))}
            {select("rfLink", "Tham số liên kết", LINKS.map((label, index) => ({ value: index, label })))}
            {select("session", "Session", SESSIONS.map((label, index) => ({ value: index, label })))}
            {select("target", "Target", TARGETS.map((label, index) => ({ value: index, label })))}
            {select("inventory", "Dữ liệu đọc", INVENTORY)}
            {value("inventory") === "epc_tid_user" && (
              <Stack direction="row" spacing={1}>
                {number("userOffset", "User từ word", 0, 255)}
                {number("userLength", "Số word", 1, 32)}
              </Stack>
            )}
          </Box>
          <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: "wrap" }}>
            {toggle("fastId", "FastID")}
            {toggle("tagFocus", "TagFocus")}
          </Stack>
          {error && <Alert severity="error">{error}</Alert>}
          {settingsError && (
            <Alert severity="error">
              Không ghi được {SETTING_NAMES[settingsError.key] ?? settingsError.key}:{" "}
              {SETTING_ERRORS[settingsError.error] ?? settingsError.error}
            </Alert>
          )}
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
            <Button variant="contained" disabled={!editable || !dirty} loading={saving} onClick={() => void apply()}>
              Áp dụng
            </Button>
            <Button variant="outlined" disabled={!dirty || saving} onClick={() => setDraft({})}>
              Hoàn tác
            </Button>
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}
