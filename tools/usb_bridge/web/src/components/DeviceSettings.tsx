import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import RefreshIcon from "@mui/icons-material/Refresh";
import { isAppUp } from "@/lib/copy";
import type { DeviceSummary, InventoryMode, ReaderSettings, Region, SettingsPatch } from "@/lib/protocol";
import { Panel } from "./ui";

interface Props {
  device: DeviceSummary;
  onRead: () => void;
  onSave: (patch: SettingsPatch) => Promise<unknown>;
}

/** Cùng thứ tự và nhãn với tab Cài đặt trong app. */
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

/** Những mục người dùng đã sửa khác với giá trị hiện tại của máy. */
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

const field = { minWidth: 0 } as const;
const grid = {
  display: "grid",
  gap: 2,
  gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" },
} as const;

export function DeviceSettings({ device, onRead, onSave }: Props) {
  const [draft, setDraft] = useState<Draft>({});
  const [saving, setSaving] = useState(false);
  const { settings, settingsError, connected, state } = device;
  const appUp = connected && isAppUp(state);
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
      sx={field}
      disabled={!editable}
      value={value(key) ?? ""}
      onChange={(event) => {
        const raw = event.target.value;
        const option = options.find((item) => String(item.value) === String(raw));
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
      sx={field}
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

  const save = async () => {
    setSaving(true);
    // Giữ bản nháp: khi app báo cài đặt mới thì mục đã ghi tự hết "đã sửa", mục ghi lỗi vẫn hiện để thử lại.
    await onSave(patch);
    setSaving(false);
  };

  let hint = "";
  if (!appUp) hint = "Mở app UHF trên máy quét để xem và đổi cài đặt.";
  else if (scanning) hint = "Dừng quét trước khi đổi cài đặt.";
  else if (!settings) hint = "Đang chờ app gửi cài đặt. Nếu lâu không thấy, bấm Đọc lại; app cũ chưa hỗ trợ cài đặt từ xa.";

  return (
    <Panel
      title="Cài đặt máy quét"
      action={
        <Button size="small" startIcon={<RefreshIcon />} disabled={!appUp} onClick={onRead}>
          Đọc lại
        </Button>
      }
    >
      <Stack spacing={2}>
        {hint && <Typography variant="body2" color="text.secondary">{hint}</Typography>}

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

        {settingsError && (
          <Alert severity="error" role="status">
            Không ghi được {SETTING_NAMES[settingsError.key] ?? settingsError.key}:{" "}
            {SETTING_ERRORS[settingsError.error] ?? settingsError.error}
          </Alert>
        )}

        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
          <Button variant="contained" disabled={!editable || !dirty} onClick={save}>
            {saving ? "Đang gửi..." : "Áp dụng"}
          </Button>
          <Button variant="outlined" disabled={!dirty || saving} onClick={() => setDraft({})}>Hoàn tác</Button>
        </Stack>
      </Stack>
    </Panel>
  );
}
