import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import FormControl from "@mui/material/FormControl";
import FormHelperText from "@mui/material/FormHelperText";
import FormLabel from "@mui/material/FormLabel";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import BluetoothIcon from "@mui/icons-material/Bluetooth";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DeleteSweepIcon from "@mui/icons-material/DeleteSweep";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import LinkOffIcon from "@mui/icons-material/LinkOff";
import LoginIcon from "@mui/icons-material/Login";
import LogoutIcon from "@mui/icons-material/Logout";
import ManageSearchIcon from "@mui/icons-material/ManageSearch";
import KeyIcon from "@mui/icons-material/Key";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import SensorsIcon from "@mui/icons-material/Sensors";
import StopIcon from "@mui/icons-material/Stop";
import UsbIcon from "@mui/icons-material/Usb";
import ViewListIcon from "@mui/icons-material/ViewList";
import type { CheckInMode, ConnectionState } from "@shared/contract.js";
import type { AppSettings, Status, TagRow, Transport } from "./bridge.js";
import { ReaderSettingsPanel } from "./ReaderSettingsPanel.js";
import { PasswordPage } from "./PasswordPage.js";
import { BatchPage } from "./BatchPage.js";
import PlaylistAddCheckIcon from "@mui/icons-material/PlaylistAddCheck";
import { Badge, PageHeader, Panel, Stat } from "./ui.js";
import { CheckinStatusBanner, ConceryCheckinPanel, LookupPage, OwnerCell, useCardOwners, useConceryCheckin } from "./Lookup.js";
import { chipName } from "./tagChip.js";
import { mono } from "./theme.js";

const LOG_LIMIT = 300;
/** Mật khẩu đọc Kill/Access lưu trong máy này để mở app lần sau không phải nhập lại. */
const PASSWORD_KEY = "scanPassword";
const STICK_TO_BOTTOM_PX = 24;
const TAB_KEY = "uhf-agent.tab";

type Tab = "scan" | "read" | "lookup" | "password" | "batch";

const HINTS: Record<Transport, string> = {
  usb: "Cắm cáp USB từ máy quét vào máy tính này. Lần đầu có thể phải chấp nhận hộp thoại trên máy quét.",
  ble: "Mở app UHF trên máy quét. Lần đầu phải chấp nhận ghép nối Bluetooth trên máy tính và máy quét.",
};

const STATE_LABELS: Record<ConnectionState, string | Record<Transport, string>> = {
  starting: "Đang khởi động",
  stopped: "Đã dừng",
  busy: "Cổng USB đang bị chương trình khác giữ",
  waiting: { usb: "Chờ cắm máy quét", ble: "Đang tìm máy quét" },
  handshake: { usb: "Đang bắt tay USB", ble: "Đang kết nối, chờ ghép nối" },
  usb_open: "Chờ app UHF mở",
  app_ready: "App sẵn sàng",
  scanning: "Đang quét",
};

const INITIAL_STATUS: Status = {
  running: false,
  server: false,
  state: "stopped",
  reads: 0,
  mode: "off",
  settings: null,
  settingsError: null,
};

const MODE_TEXT: Record<CheckInMode, string> = {
  off: "Đang tắt: chỉ đọc thẻ, không ghi điểm danh.",
  toggle: "Tự đổi: lần đầu check-in, quét lại sau 30 giây sẽ đổi trạng thái (đặt từ trang quản lý).",
  checkin: "Đang bật chỉ check-in: mỗi lượt quét đều ghi check-in.",
  checkout: "Đang bật chỉ check-out: mỗi lượt quét đều ghi check-out.",
};
const EMPTY_SETTINGS: AppSettings = { serverUrl: "", token: "", transport: "usb", name: "" };

function RailButton({ label, selected, onClick, children }: { label: string; selected?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip title={label} placement="right">
      <ButtonBase
        onClick={onClick}
        aria-label={label}
        aria-current={selected ? "page" : undefined}
        sx={{
          width: 40,
          height: 40,
          borderRadius: "10px",
          color: selected ? "var(--hui-text)" : "var(--hui-muted)",
          bgcolor: selected ? "var(--hui-selected)" : "transparent",
          transition: "background-color .15s, color .15s",
          "&:hover": { bgcolor: "var(--hui-selected)", color: "var(--hui-text)" },
          "&.Mui-focusVisible": { boxShadow: "0 0 0 2px var(--hui-focus-ring)" },
          "& svg": { fontSize: 20 },
        }}
      >
        {children}
      </ButtonBase>
    </Tooltip>
  );
}

function Log({ lines }: { lines: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  useLayoutEffect(() => {
    if (box.current && atBottom.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);

  return (
    <Box
      ref={box}
      onScroll={(event) => {
        const el = event.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_TO_BOTTOM_PX;
      }}
      sx={{
        ...mono,
        height: 200,
        overflow: "auto",
        fontSize: 12,
        lineHeight: 1.6,
        color: "var(--hui-muted)",
        bgcolor: "var(--hui-soft)",
        borderRadius: "8px",
        px: 1.5,
        py: 1,
      }}
    >
      {lines.length === 0 && <Typography sx={{ fontSize: 12, color: "var(--hui-faint)" }}>Chưa có nhật ký.</Typography>}
      {lines.map((line, index) => (
        <Box key={index} sx={{ overflowWrap: "anywhere" }}>{line}</Box>
      ))}
    </Box>
  );
}

function readTab(): Tab {
  try {
    const saved = localStorage.getItem(TAB_KEY);
    return saved === "read" || saved === "lookup" || saved === "password" || saved === "batch" ? saved : "scan";
  } catch {
    return "scan";
  }
}

// ---------- App ----------

export function App() {
  const [tab, setTab] = useState<Tab>(readTab);
  const [form, setForm] = useState<AppSettings>(EMPTY_SETTINGS);
  const [defaults, setDefaults] = useState<Record<Transport, string>>({ usb: "", ble: "" });
  const [status, setStatus] = useState<Status>(INITIAL_STATUS);
  const [logs, setLogs] = useState<string[]>([]);
  const [tags, setTags] = useState<TagRow[]>([]);
  const [connected, setConnected] = useState(false);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const addLog = (line: string) => setLogs((prev) => [...prev, line].slice(-LOG_LIMIT));
    void (async () => {
      const { settings, defaults: names, locked: fixed } = await window.uhf.getSettings();
      setForm(settings);
      setDefaults(names);
      setLocked(fixed);
      setConnected(Boolean(settings.serverUrl));
      const current = await window.uhf.getStatus();
      setLogs(current.logs.slice(-LOG_LIMIT));
      setTags(current.tags);
      setStatus(current.status);
      window.uhf.onStatus(setStatus);
      window.uhf.onLog(addLog);
      window.uhf.onTags(setTags);
      window.uhf.onCleared(() => setLogs([]));
    })();
  }, []);

  const go = (next: Tab) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Không lưu được thì lần sau mở tab mặc định.
    }
  };

  const label = STATE_LABELS[status.state];
  const scannerText = typeof label === "object" ? label[form.transport] : label;
  const scannerReady = status.state === "app_ready" || status.state === "scanning";
  const serverBadge = (
    <Badge tone={status.server ? "success" : status.running ? "warn" : "error"} pulse={!status.server && status.running}>
      {status.server ? "Server đã kết nối" : status.running ? "Đang kết nối server" : "Chưa kết nối server"}
    </Badge>
  );
  const scannerBadge = (
    <Badge tone={status.state === "scanning" ? "accent" : scannerReady ? "success" : "neutral"} pulse={status.state === "scanning"}>
      {scannerText}
    </Badge>
  );

  return (
    <Box sx={{ display: "flex", height: "100vh", bgcolor: "var(--hui-canvas)" }}>
      <Box
        component="nav"
        aria-label="Điều hướng"
        sx={{
          width: 56,
          flex: "none",
          bgcolor: "var(--hui-rail)",
          borderRight: "1px solid var(--hui-border)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 0.75,
          py: 1.5,
        }}
      >
        <RailButton label="Scan: kết nối máy quét" selected={tab === "scan"} onClick={() => go("scan")}>
          <SensorsIcon />
        </RailButton>
        <RailButton label="Quét thẻ" selected={tab === "read"} onClick={() => go("read")}>
          <ViewListIcon />
        </RailButton>
        <RailButton label="Tra cứu Concery" selected={tab === "lookup"} onClick={() => go("lookup")}>
          <ManageSearchIcon />
        </RailButton>
        <RailButton label="Mật khẩu thẻ" selected={tab === "password"} onClick={() => go("password")}>
          <KeyIcon />
        </RailButton>
        <RailButton label="Ghi hàng loạt theo file" selected={tab === "batch"} onClick={() => go("batch")}>
          <PlaylistAddCheckIcon />
        </RailButton>
        <Box sx={{ flex: 1 }} />
        {connected && (
          <RailButton label="Mở trang quản lý" onClick={() => void window.uhf.openDashboard()}>
            <OpenInNewIcon />
          </RailButton>
        )}
      </Box>

      <Box component="main" sx={{ flex: 1, minWidth: 0, overflow: "auto" }}>
        <Box sx={{ maxWidth: 1200, mx: "auto", px: 3, py: 3 }}>
          {tab === "scan" ? (
            <ScanPage
              form={form}
              setForm={setForm}
              defaults={defaults}
              locked={locked}
              status={status}
              logs={logs}
              serverBadge={serverBadge}
              scannerBadge={scannerBadge}
              onConnected={setConnected}
            />
          ) : tab === "read" ? (
            <ReadPage status={status} tags={tags} serverBadge={serverBadge} scannerBadge={scannerBadge} />
          ) : tab === "password" ? (
            <PasswordPage status={status} tags={tags} />
          ) : tab === "lookup" ? (
            <LookupPage />
          ) : null}
          {/* Luôn giữ tab Ghi hàng loạt để đổi tab không làm dừng giữa chừng. */}
          <Box sx={{ display: tab === "batch" ? "block" : "none" }}>
            <BatchPage status={status} tags={tags} />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

// ---------- Tab Scan: kết nối máy quét ----------

interface ScanPageProps {
  form: AppSettings;
  setForm: React.Dispatch<React.SetStateAction<AppSettings>>;
  defaults: Record<Transport, string>;
  locked: boolean;
  status: Status;
  logs: string[];
  serverBadge: ReactNode;
  scannerBadge: ReactNode;
  onConnected: (connected: boolean) => void;
}

function ScanPage({ form, setForm, defaults, locked, status, logs, serverBadge, scannerBadge, onConnected }: ScanPageProps) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const { error: message } = await window.uhf.start(form);
    setSaving(false);
    setError(message);
    onConnected(!message && Boolean(form.serverUrl));
  };

  return (
    <>
      <PageHeader title="Scan" description="Tìm và kết nối máy quét cạnh máy tính này với server điểm danh." />
      <Stack spacing={2}>
        <Card component="section" aria-label="Trạng thái kết nối">
          <CardContent>
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
              <Stat label="Server">{serverBadge}</Stat>
              <Stat label="Máy quét">{scannerBadge}</Stat>
              <Stat label="Kết nối qua">
                <Badge tone="neutral">{form.transport === "usb" ? "USB" : "Bluetooth"}</Badge>
              </Stat>
            </Box>
          </CardContent>
        </Card>

        <Panel title="Kết nối">
          <Stack component="form" spacing={2.5} onSubmit={submit}>
            {locked ? (
              <Box>
                <Typography sx={{ fontSize: 12, color: "var(--hui-muted)" }}>Server</Typography>
                <Typography sx={{ ...mono, fontSize: 13, overflowWrap: "anywhere" }}>{form.serverUrl}</Typography>
              </Box>
            ) : (
              <TextField
                label="Địa chỉ server"
                required
                fullWidth
                size="small"
                value={form.serverUrl}
                onChange={(event) => update("serverUrl", event.target.value)}
                placeholder="http://10.40.0.157:8080"
                slotProps={{ htmlInput: { spellCheck: false } }}
              />
            )}
            <FormControl>
              <FormLabel id="transport-label" sx={{ mb: 1, fontSize: 13 }}>Kết nối máy quét qua</FormLabel>
              <ToggleButtonGroup
                exclusive
                size="small"
                aria-labelledby="transport-label"
                value={form.transport}
                onChange={(_event, value: Transport | null) => value && update("transport", value)}
                sx={{ alignSelf: "flex-start" }}
              >
                <ToggleButton value="usb" sx={{ px: 2, gap: 1 }}><UsbIcon fontSize="small" />USB</ToggleButton>
                <ToggleButton value="ble" sx={{ px: 2, gap: 1 }}><BluetoothIcon fontSize="small" />Bluetooth</ToggleButton>
              </ToggleButtonGroup>
              <FormHelperText sx={{ mx: 0 }}>{HINTS[form.transport]}</FormHelperText>
            </FormControl>
            <TextField
              label="Tên máy quét"
              fullWidth
              size="small"
              value={form.name}
              onChange={(event) => update("name", event.target.value)}
              placeholder={defaults[form.transport]}
              slotProps={{ htmlInput: { maxLength: 64 }, inputLabel: { shrink: true } }}
            />
            {!locked && (
              <TextField
                label="Token"
                type="password"
                fullWidth
                size="small"
                autoComplete="off"
                value={form.token}
                onChange={(event) => update("token", event.target.value)}
                helperText="Để trống nếu server không yêu cầu."
              />
            )}
            {error && <Alert severity="error">{error}</Alert>}
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              <Button type="submit" variant="contained" loading={saving}>Lưu và kết nối</Button>
              <Button variant="outlined" startIcon={<LinkOffIcon />} disabled={!status.running} onClick={() => void window.uhf.stop()}>
                Ngắt kết nối
              </Button>
            </Stack>
          </Stack>
        </Panel>

        <ReaderSettingsPanel status={status} />

        <Panel title="Nhật ký">
          <Log lines={logs} />
        </Panel>
      </Stack>
    </>
  );
}

// ---------- Tab Quét: quét thẻ, điểm danh, danh sách thẻ ----------

/** Kill password là 8 hex đầu của vùng Reserved, access là 8 hex sau. */
const kill = (tag: TagRow) => (tag.reserved.length >= 16 ? tag.reserved.slice(0, 8) : "");
const access = (tag: TagRow) => (tag.reserved.length >= 16 ? tag.reserved.slice(8, 16) : "");

function timeText(ms: number) {
  return new Date(ms).toLocaleTimeString("vi-VN", { hour12: false });
}

function ReadPage({ status, tags, serverBadge, scannerBadge }: { status: Status; tags: TagRow[]; serverBadge: ReactNode; scannerBadge: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const scanning = status.state === "scanning";
  const scannerReady = scanning || status.state === "app_ready";
  // Người giữ thẻ trên Concery theo TID, null nếu app không có concery.json.
  const owners = useCardOwners(tags);
  // Thẻ đọc gần nhất lên đầu.
  const rows = useMemo(() => [...tags].reverse(), [tags]);

  const [password, setPassword] = useState(() => localStorage.getItem(PASSWORD_KEY) ?? "");
  const passwordInvalid = password !== "" && !/^[0-9A-Fa-f]{8}$/.test(password);

  const changePassword = (value: string) => {
    const next = value.replace(/[^0-9A-Fa-f]/g, "").slice(0, 8).toUpperCase();
    setPassword(next);
    localStorage.setItem(PASSWORD_KEY, next);
  };

  const scan = async (on: boolean) => {
    const { error } = await window.uhf.scan(on, password);
    setScanError(error);
  };

  // verify: đọc kèm Reserved bằng mật khẩu để đối chiếu (chế độ đó đã có TID), không thì chỉ EPC + TID cho đọc nhanh.
  const startCheckin = async (verify: boolean) => (await window.uhf.scan(true, verify ? password : "", true)).error;
  const checkin = useConceryCheckin({ scanning, canStart: scannerReady && !scanning, password, onStart: startCheckin, onStop: () => scan(false) });

  const toggleMode = (mode: CheckInMode) => void window.uhf.setMode(status.mode === mode ? "off" : mode);

  const copyAll = async () => {
    const text = [
      "EPC,TID,Kill,Access",
      ...rows.map((tag) => [tag.epc, tag.tid, kill(tag), access(tag)].join(",")),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard bị chặn khi cửa sổ không có focus; bấm lại là được.
    }
  };

  const exportCsv = async () => {
    const result = await window.uhf.exportTags();
    if (result.error) setScanError(`Không xuất được CSV: ${result.error}`);
  };

  return (
    <>
      <PageHeader
        title="Quét"
        description="Quét thẻ, điểm danh và xem các thẻ máy quét vừa đọc."
        actions={
          <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
            <TextField
              size="small"
              label="Mật khẩu Kill/Access"
              placeholder="Để trống: không đọc"
              value={password}
              onChange={(event) => changePassword(event.target.value)}
              error={passwordInvalid}
              helperText={passwordInvalid ? "Cần đủ 8 ký tự hex" : undefined}
              disabled={scanning}
              slotProps={{ htmlInput: { spellCheck: false, autoComplete: "off", style: mono } }}
              sx={{ width: 200 }}
            />
            <Button
              variant="contained"
              size="small"
              startIcon={<PlayArrowIcon />}
              disabled={!scannerReady || scanning || passwordInvalid}
              onClick={() => void scan(true)}
              sx={{ height: 40 }}
            >
              Quét
            </Button>
            <Button variant="contained" size="small" color="error" startIcon={<StopIcon />} disabled={!scanning} onClick={() => void scan(false)} sx={{ height: 40 }}>
              Dừng
            </Button>
            <Button variant="outlined" size="small" startIcon={<DeleteSweepIcon />} onClick={() => void window.uhf.clear()} sx={{ height: 40 }}>
              Xoá
            </Button>
          </Stack>
        }
      />
      <Stack spacing={2}>
        <CheckinStatusBanner state={checkin} owners={owners} />
        {scanError && (
          <Alert severity="error" onClose={() => setScanError(null)}>
            {scanError}
          </Alert>
        )}
        <Card component="section" aria-label="Tổng quan">
          <CardContent>
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
              <Stat label="Server">{serverBadge}</Stat>
              <Stat label="Máy quét">{scannerBadge}</Stat>
              <Stat label="Số thẻ">
                <Typography sx={{ fontSize: 20, fontWeight: 600, lineHeight: "26px", color: "var(--hui-text)" }}>{tags.length.toLocaleString("vi-VN")}</Typography>
              </Stat>
              <Stat label="Lượt đọc">
                <Typography sx={{ fontSize: 20, fontWeight: 600, lineHeight: "26px", color: "var(--hui-text)" }}>{status.reads.toLocaleString("vi-VN")}</Typography>
              </Stat>
            </Box>
          </CardContent>
        </Card>

        <Panel title="Điểm danh">
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              <Button
                variant={status.mode === "checkin" ? "contained" : "outlined"}
                startIcon={<LoginIcon />}
                disabled={!status.server}
                aria-pressed={status.mode === "checkin"}
                onClick={() => toggleMode("checkin")}
              >
                Check-in
              </Button>
              <Button
                variant={status.mode === "checkout" ? "contained" : "outlined"}
                startIcon={<LogoutIcon />}
                disabled={!status.server}
                aria-pressed={status.mode === "checkout"}
                onClick={() => toggleMode("checkout")}
              >
                Check-out
              </Button>
            </Stack>
            <Typography sx={{ fontSize: 13, color: status.mode === "off" ? "var(--hui-muted)" : "var(--hui-text)" }}>
              {status.server ? MODE_TEXT[status.mode] : "Chưa kết nối server nên chưa đổi được chế độ điểm danh."}
            </Typography>
            <Typography sx={{ fontSize: 12, color: "var(--hui-faint)" }}>
              Bấm lại nút đang bật để tắt. Xoá: tắt điểm danh, xoá danh sách thẻ và nhật ký trong app, thẻ, log và các lượt
              check-in/check-out gần đây của máy này trên trang quản lý. Lịch sử điểm danh không bị xoá.
            </Typography>
          </Stack>
        </Panel>

        <ConceryCheckinPanel state={checkin} hasTid={tags.length === 0 || tags.some((tag) => tag.tid !== "")} />

        <Panel
          title="Thẻ đã quét"
          actions={
            <Stack direction="row" spacing={1}>
              <Button size="small" variant="outlined" startIcon={<FileDownloadIcon />} disabled={rows.length === 0} onClick={() => void exportCsv()}>
                Xuất CSV
              </Button>
              <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} disabled={rows.length === 0} onClick={() => void copyAll()}>
                {copied ? "Đã sao chép" : "Sao chép"}
              </Button>
            </Stack>
          }
        >
          {rows.length === 0 ? (
            <Box sx={{ py: 5, textAlign: "center", color: "var(--hui-faint)", fontSize: 13 }}>
              Chưa có thẻ. Bấm cò hoặc bắt đầu quét trên máy quét.
            </Box>
          ) : (
            <TableContainer sx={{ maxHeight: 440, mx: -1 }}>
              <Table size="small" stickyHeader sx={{ "& th, & td": { whiteSpace: "nowrap" } }}>
                <TableHead>
                  <TableRow>
                    <TableCell>EPC</TableCell>
                    <TableCell>TID</TableCell>
                    <TableCell>Chip</TableCell>
                    {owners && <TableCell>Profile</TableCell>}
                    <TableCell>
                      <Tooltip title='Chỉ có khi quét với "Kèm Reserved" và đúng mật khẩu. Không gửi lên server.'>
                        <span>Kill</span>
                      </Tooltip>
                    </TableCell>
                    <TableCell>Access</TableCell>
                    <TableCell align="right">RSSI</TableCell>
                    <TableCell align="right">Số lần</TableCell>
                    <TableCell align="right">Lần cuối</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((tag) => (
                    <TableRow key={tag.epc} hover sx={{ "& td": { userSelect: "text" } }}>
                      <TableCell sx={{ ...mono, fontSize: 12 }}>{tag.epc}</TableCell>
                      <TableCell sx={{ ...mono, fontSize: 12, color: tag.tid ? undefined : "var(--hui-faint)" }}>
                        {tag.tid || "—"}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap", color: "var(--hui-muted)" }}>{chipName(tag.tid) ?? "—"}</TableCell>
                      {owners && (
                        <TableCell>
                          <OwnerCell tag={tag} owners={owners} />
                        </TableCell>
                      )}
                      <TableCell sx={{ ...mono, fontSize: 12, color: kill(tag) ? undefined : "var(--hui-faint)" }}>{kill(tag) || "—"}</TableCell>
                      <TableCell sx={{ ...mono, fontSize: 12, color: access(tag) ? undefined : "var(--hui-faint)" }}>{access(tag) || "—"}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>{tag.rssi ?? "—"}</TableCell>
                      <TableCell align="right">{tag.count.toLocaleString("vi-VN")}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap", color: "var(--hui-muted)" }}>{timeText(tag.lastSeen)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Panel>
      </Stack>
    </>
  );
}
