import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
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
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EventIcon from "@mui/icons-material/Event";
import HowToRegIcon from "@mui/icons-material/HowToReg";
import LoginIcon from "@mui/icons-material/Login";
import LogoutIcon from "@mui/icons-material/Logout";
import StopIcon from "@mui/icons-material/Stop";
import RefreshIcon from "@mui/icons-material/Refresh";
import type { CardStatus, ConceryCard, ConceryCheckin, ConceryQuery, ConceryMode, ConceryUser, ConceryUserDetail, ScanEntry, ScanResultCode, TagRow } from "./bridge.js";
import { PickedEventCard, ShowPicker, type PickedEvent } from "./ShowPicker.js";
import { chipName } from "./tagChip.js";
import { mono } from "./theme.js";
import { Badge, PageHeader, Panel, TONE_VARS, type Tone } from "./ui.js";

// ---------- Dữ liệu ----------

const CARD_STATUS: Record<CardStatus, { label: string; tone: Tone }> = {
  unclaimed: { label: "Chưa liên kết", tone: "neutral" },
  active: { label: "Đang dùng", tone: "success" },
  revoked: { label: "Đã báo mất", tone: "error" },
};

/** API trả giờ UTC, hiện theo giờ Việt Nam. */
export function vnTime(iso: string | null) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
}

type Load<T> = { data: T | null; error: string | null; loading: boolean };

/** Gọi một API Concery, gọi lại khi query đổi hoặc khi bấm Làm mới (reload). */
function useConcery<T>(query: ConceryQuery | null, reload: number): Load<T> {
  const [state, setState] = useState<Load<T>>({ data: null, error: null, loading: false });
  const key = JSON.stringify(query);
  useEffect(() => {
    if (!query) return;
    let alive = true;
    setState((prev) => ({ ...prev, loading: true }));
    void window.uhf.concery<T>(query).then((result) => {
      if (alive) setState({ data: result.data, error: result.error, loading: false });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload]);
  return state;
}

export interface CardOwner {
  status: CardStatus;
  name: string | null;
  card: ConceryCard;
}

const OWNER_REFRESH_MS = 15_000;

/**
 * Tra TID các thẻ vừa quét trong danh sách thẻ Concery. Tải lại khi có TID chưa biết, tối đa mỗi 15 giây một lần.
 * @returns null nếu không có concery.json.
 */
export function useCardOwners(tags: TagRow[]): Map<string, CardOwner> | null {
  const [available, setAvailable] = useState(false);
  const [owners, setOwners] = useState<Map<string, CardOwner>>(new Map());
  const lastFetch = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    void window.uhf.conceryAvailable().then(setAvailable);
  }, []);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    lastFetch.current = Date.now();
    const [cards, users] = await Promise.all([
      window.uhf.concery<ConceryCard[]>({ kind: "cards" }),
      window.uhf.concery<ConceryUser[]>({ kind: "users" }),
    ]);
    busy.current = false;
    if (!cards.data) return;
    const names = new Map((users.data ?? []).map((user) => [user.id, user.name]));
    setOwners(
      new Map(
        cards.data.map((card) => [
          card.tid.toUpperCase(),
          { status: card.status, name: card.user_id === null ? null : (names.get(card.user_id) ?? `#${card.user_id}`), card },
        ]),
      ),
    );
  }, []);

  useEffect(() => {
    if (!available) return;
    const unknown = tags.some((tag) => !findOwner(owners, tag));
    const stale = Date.now() - lastFetch.current > OWNER_REFRESH_MS;
    if ((unknown || lastFetch.current === 0) && stale) void refresh();
  }, [available, tags, owners, refresh]);

  return available ? owners : null;
}

/** Concery lưu mã thẻ trong trường tid, nhưng có thẻ được lưu bằng EPC, nên thử cả hai. */
function findOwner(owners: Map<string, CardOwner>, tag: Pick<TagRow, "tid" | "epc">) {
  return (tag.tid && owners.get(tag.tid.toUpperCase())) || owners.get(tag.epc.toUpperCase());
}

/** Ô Profile trong bảng thẻ đã quét. */
export function OwnerCell({ tag, owners }: { tag: TagRow; owners: Map<string, CardOwner> }) {
  const owner = findOwner(owners, tag);
  if (!owner) return <Box component="span" sx={{ color: "var(--hui-faint)" }}>Chưa đăng ký</Box>;
  const { label, tone } = CARD_STATUS[owner.status];
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
      {owner.name && <span>{owner.name}</span>}
      <Badge tone={tone}>{label}</Badge>
    </Stack>
  );
}

// ---------- Trang Tra cứu ----------

type Section = "users" | "cards" | "checkins";

const tableSx = { "& th, & td": { whiteSpace: "nowrap" } } as const;
const monoCell = { ...mono, fontSize: 12 } as const;

function Empty({ text }: { text: string }) {
  return <Box sx={{ py: 5, textAlign: "center", color: "var(--hui-faint)", fontSize: 13 }}>{text}</Box>;
}

function State<T>({ load, empty, children }: { load: Load<T[]>; empty: string; children: (rows: T[]) => ReactNode }) {
  if (load.error) return <Alert severity="error">{load.error}</Alert>;
  if (!load.data) return <Empty text="Đang tải…" />;
  if (load.data.length === 0) return <Empty text={empty} />;
  return <>{children(load.data)}</>;
}

export function LookupPage() {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [section, setSection] = useState<Section>("users");
  const [reload, setReload] = useState(0);
  const [userId, setUserId] = useState<number | null>(null);

  useEffect(() => {
    void window.uhf.conceryAvailable().then(setAvailable);
  }, []);

  return (
    <>
      <PageHeader
        title="Tra cứu"
        description="Profile, thẻ và lịch sử check-in trên Concery. Giờ hiển thị theo giờ Việt Nam."
        actions={
          <Button variant="outlined" size="small" startIcon={<RefreshIcon />} disabled={!available} onClick={() => setReload((n) => n + 1)}>
            Làm mới
          </Button>
        }
      />
      {available === false ? (
        <Alert severity="warning">
          Chưa cấu hình Concery. Tạo file concery.json (baseUrl, appToken, deviceToken) cạnh build-config.json rồi đóng gói lại app.
        </Alert>
      ) : available ? (
        <Stack spacing={2}>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={section}
            onChange={(_event, value: Section | null) => {
              if (!value) return;
              setSection(value);
              setUserId(null);
            }}
          >
            <ToggleButton value="users">Profile</ToggleButton>
            <ToggleButton value="cards">Thẻ</ToggleButton>
            <ToggleButton value="checkins">Lịch sử check-in</ToggleButton>
          </ToggleButtonGroup>
          {section === "users" &&
            (userId === null ? <UsersPanel reload={reload} onOpen={setUserId} /> : <UserPanel id={userId} reload={reload} onBack={() => setUserId(null)} />)}
          {section === "cards" && <CardsPanel reload={reload} />}
          {section === "checkins" && <CheckinsPanel reload={reload} />}
        </Stack>
      ) : null}
    </>
  );
}

function InsideBadge({ inside }: { inside: boolean }) {
  return <Badge tone={inside ? "success" : "neutral"}>{inside ? "Đang ở trong" : "Ở ngoài"}</Badge>;
}

function UsersPanel({ reload, onOpen }: { reload: number; onOpen: (id: number) => void }) {
  const load = useConcery<ConceryUser[]>({ kind: "users" }, reload);
  const [filter, setFilter] = useState("");
  const rows = useMemo(() => {
    const text = filter.trim().toLowerCase();
    if (!load.data || !text) return load.data;
    return load.data.filter((user) =>
      [user.name, user.phone, user.email, user.active_card?.tid ?? ""].some((value) => value.toLowerCase().includes(text)),
    );
  }, [load.data, filter]);

  return (
    <Panel
      title={`Profile${load.data ? ` (${load.data.length})` : ""}`}
      actions={
        <TextField size="small" placeholder="Tìm tên, SĐT, email, TID" value={filter} onChange={(event) => setFilter(event.target.value)} sx={{ width: 260 }} />
      }
    >
      <State load={{ ...load, data: rows }} empty={filter ? "Không có profile khớp." : "Chưa có profile."}>
        {(users) => (
          <TableContainer sx={{ maxHeight: 520, mx: -1 }}>
            <Table size="small" stickyHeader sx={tableSx}>
              <TableHead>
                <TableRow>
                  <TableCell>Tên</TableCell>
                  <TableCell>SĐT</TableCell>
                  <TableCell>Email</TableCell>
                  <TableCell>Trạng thái</TableCell>
                  <TableCell>Thẻ đang dùng (TID)</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id} hover onClick={() => onOpen(user.id)} sx={{ cursor: "pointer" }}>
                    <TableCell sx={{ fontWeight: 500 }}>{user.name}</TableCell>
                    <TableCell>{user.phone}</TableCell>
                    <TableCell sx={{ color: "var(--hui-muted)" }}>{user.email}</TableCell>
                    <TableCell>
                      <InsideBadge inside={user.inside} />
                    </TableCell>
                    <TableCell sx={{ ...monoCell, color: user.active_card ? undefined : "var(--hui-faint)" }}>
                      {user.active_card?.tid ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </State>
    </Panel>
  );
}

function CardTable({ cards, names }: { cards: ConceryCard[]; names?: Map<number, string> }) {
  return (
    <TableContainer sx={{ maxHeight: 520, mx: -1 }}>
      <Table size="small" stickyHeader sx={tableSx}>
        <TableHead>
          <TableRow>
            <TableCell>TID</TableCell>
            <TableCell>Trạng thái</TableCell>
            {names && <TableCell>Profile</TableCell>}
            <TableCell>EPC đã ghi</TableCell>
            <TableCell>Liên kết lúc</TableCell>
            <TableCell>Báo mất lúc</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {cards.map((card) => (
            <TableRow key={card.id} hover sx={{ "& td": { userSelect: "text" } }}>
              <TableCell sx={monoCell}>{card.tid}</TableCell>
              <TableCell>
                <Badge tone={CARD_STATUS[card.status]?.tone ?? "neutral"}>{CARD_STATUS[card.status]?.label ?? card.status}</Badge>
              </TableCell>
              {names && (
                <TableCell sx={{ color: card.user_id === null ? "var(--hui-faint)" : undefined }}>
                  {card.user_id === null ? "—" : (names.get(card.user_id) ?? `#${card.user_id}`)}
                </TableCell>
              )}
              <TableCell sx={{ color: card.epc_written ? undefined : "var(--hui-faint)" }}>{card.epc_written ? "Đã ghi" : "Chưa"}</TableCell>
              <TableCell sx={{ color: "var(--hui-muted)" }}>{vnTime(card.linked_at)}</TableCell>
              <TableCell sx={{ color: "var(--hui-muted)" }}>{vnTime(card.revoked_at)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function CheckinTable({ rows, showPerson }: { rows: (ConceryCheckin | ConceryUserDetail["checkins"][number])[]; showPerson: boolean }) {
  return (
    <TableContainer sx={{ maxHeight: 520, mx: -1 }}>
      <Table size="small" stickyHeader sx={tableSx}>
        <TableHead>
          <TableRow>
            <TableCell>Thời gian</TableCell>
            <TableCell>Chiều</TableCell>
            {showPerson && <TableCell>Profile</TableCell>}
            {showPerson && <TableCell>TID</TableCell>}
            <TableCell>Cổng / máy</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} hover sx={{ "& td": { userSelect: "text" } }}>
              <TableCell>{vnTime(row.at)}</TableCell>
              <TableCell>
                <Badge tone={row.direction === "in" ? "success" : "info"}>{row.direction === "in" ? "Vào" : "Ra"}</Badge>
              </TableCell>
              {showPerson && "name" in row && <TableCell>{row.name}</TableCell>}
              {showPerson && "tid" in row && <TableCell sx={monoCell}>{row.tid}</TableCell>}
              <TableCell sx={{ color: "var(--hui-muted)" }}>{row.device_id}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function UserPanel({ id, reload, onBack }: { id: number; reload: number; onBack: () => void }) {
  const load = useConcery<ConceryUserDetail>({ kind: "user", id }, reload);
  const detail = load.data;
  return (
    <Stack spacing={2}>
      <Box>
        <Button size="small" startIcon={<ArrowBackIcon />} onClick={onBack}>
          Danh sách profile
        </Button>
      </Box>
      {load.error ? (
        <Alert severity="error">{load.error}</Alert>
      ) : !detail ? (
        <Empty text="Đang tải…" />
      ) : (
        <>
          <Panel title={detail.user.name} actions={<InsideBadge inside={detail.inside} />}>
            <Box sx={{ display: "grid", gridTemplateColumns: "120px 1fr", rowGap: 0.75, fontSize: 13 }}>
              <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>Số điện thoại</Typography>
              <Typography sx={{ fontSize: 13 }}>{detail.user.phone || "—"}</Typography>
              <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>Email</Typography>
              <Typography sx={{ fontSize: 13 }}>{detail.user.email || "—"}</Typography>
            </Box>
          </Panel>
          <Panel title={`Thẻ (${detail.cards.length})`}>
            {detail.cards.length === 0 ? <Empty text="Chưa liên kết thẻ nào." /> : <CardTable cards={detail.cards} />}
          </Panel>
          <Panel title="20 lượt quét gần nhất">
            {detail.checkins.length === 0 ? <Empty text="Chưa có lượt quét." /> : <CheckinTable rows={detail.checkins} showPerson={false} />}
          </Panel>
        </>
      )}
    </Stack>
  );
}

const STATUS_FILTERS: { value: CardStatus | ""; label: string }[] = [
  { value: "", label: "Tất cả" },
  { value: "unclaimed", label: "Chưa liên kết" },
  { value: "active", label: "Đang dùng" },
  { value: "revoked", label: "Đã báo mất" },
];

function CardsPanel({ reload }: { reload: number }) {
  const [status, setStatus] = useState<CardStatus | "">("");
  const load = useConcery<ConceryCard[]>(status ? { kind: "cards", status } : { kind: "cards" }, reload);
  const users = useConcery<ConceryUser[]>({ kind: "users" }, reload);
  const names = useMemo(() => new Map((users.data ?? []).map((user) => [user.id, user.name])), [users.data]);
  return (
    <Panel
      title={`Thẻ${load.data ? ` (${load.data.length})` : ""}`}
      actions={
        <TextField select size="small" value={status} onChange={(event) => setStatus(event.target.value as CardStatus | "")} slotProps={{ select: { displayEmpty: true } }} sx={{ width: 180 }}>
          {STATUS_FILTERS.map((item) => (
            <MenuItem key={item.value} value={item.value}>
              {item.label}
            </MenuItem>
          ))}
        </TextField>
      }
    >
      <State load={load} empty="Không có thẻ nào.">
        {(cards) => <CardTable cards={cards} names={names} />}
      </State>
    </Panel>
  );
}

const LIMITS = [20, 50, 100];

function CheckinsPanel({ reload }: { reload: number }) {
  const [limit, setLimit] = useState(50);
  // Nhật ký ra/vào gọi bằng header thiết bị: dùng device_id và eventId đã nhập ở khối Check-in trong tab Quét.
  const deviceId = localStorage.getItem(DEVICE_KEY) || "cong-1";
  const eventId = localStorage.getItem(EVENT_KEY) || undefined;
  const load = useConcery<ConceryCheckin[]>({ kind: "checkins", deviceId, eventId, limit }, reload);
  return (
    <Panel
      title="Lịch sử check-in / check-out"
      actions={
        <TextField select size="small" value={limit} onChange={(event) => setLimit(Number(event.target.value))} sx={{ width: 150 }}>
          {LIMITS.map((value) => (
            <MenuItem key={value} value={value}>
              {value} lượt gần nhất
            </MenuItem>
          ))}
        </TextField>
      }
    >
      <State load={load} empty="Chưa có lượt check-in nào.">
        {(rows) => <CheckinTable rows={rows} showPerson />}
      </State>
    </Panel>
  );
}

// ---------- Check-in Concery trong tab Quét (SCANNER_DEMO.md) ----------

const RESULT_VIEW: Record<ScanResultCode, { title: string; tone: Tone; hint?: string }> = {
  checked_in: { title: "VÀO", tone: "success" },
  checked_out: { title: "RA", tone: "success" },
  duplicate: { title: "Quét lặp", tone: "neutral", hint: "Không thay đổi trạng thái." },
  already_checked_in: { title: "ĐÃ VÀO", tone: "error", hint: "Người này đã check-in, chưa checkout. Chuyển quầy." },
  not_checked_in: { title: "Chưa check-in", tone: "warn", hint: "Người này chưa check-in nên không checkout được." },
  revoked: { title: "Thẻ đã bị thu hồi", tone: "error", hint: "Chuyển quầy, đối chiếu CCCD." },
  no_ticket: { title: "Không có vé", tone: "error", hint: "Người giữ thẻ không có vé fast-track cho sự kiện này." },
  card_type_not_valid: { title: "Loại thẻ không hợp lệ", tone: "error", hint: "Loại thẻ này không được vào sự kiện này." },
  not_issued: { title: "Thẻ không hợp lệ", tone: "error", hint: "Thẻ chưa đăng ký hoặc chưa được liên kết trong app." },
  epc_mismatch: { title: "EPC không khớp TID", tone: "error", hint: "Nghi thẻ giả, hoặc đọc chip lỗi: cho quét lại một lần. Vẫn lỗi thì chuyển quầy." },
};

function resultView(entry: ScanEntry): { title: string; tone: Tone; hint?: string } {
  if (entry.result === "still_present") {
    const seconds = Math.round((entry.presentMs ?? 0) / 1000);
    const action = entry.mode === "out" ? "check-out" : "check-in";
    return {
      title: `Thẻ này đã ${action} rồi`,
      tone: "warn",
      hint: `Thẻ vẫn trong vùng quét ${seconds} giây sau lượt ${action}, không gửi lại. Mang thẻ ra khỏi vùng quét.`,
    };
  }
  if (entry.result === "password_mismatch") {
    return { title: "Sai mật khẩu thẻ", tone: "error", hint: "Không đọc được vùng Reserved bằng mật khẩu đã đặt. Nghi thẻ giả, không gửi check-in. Chuyển quầy." };
  }
  if (entry.result === "already_checked_in" && entry.checkedInAt) {
    const time = new Date(entry.checkedInAt).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false });
    return { title: `ĐÃ VÀO LÚC ${time}`, tone: "error", hint: "Người này đã check-in, chưa checkout. Chuyển quầy." };
  }
  if (entry.error || !entry.result) return { title: "Lỗi gửi", tone: "error" as Tone, hint: entry.error ?? undefined };
  return RESULT_VIEW[entry.result] ?? { title: entry.result, tone: "neutral" as Tone };
}

export const DEVICE_KEY = "conceryDeviceId";
export const EVENT_KEY = "conceryEventId";
const MODE_KEY = "conceryMode";
/** Thông tin sự kiện/phiên đã chọn (JSON PickedEvent) để hiện lại khi mở app. */
const EVENT_META_KEY = "conceryEventMeta";

function savedEvent(): PickedEvent | null {
  try {
    const value = JSON.parse(localStorage.getItem(EVENT_META_KEY) ?? "null") as PickedEvent | null;
    return value && typeof value.sessionId === "string" ? value : null;
  } catch {
    return null;
  }
}
const ENTRY_LIMIT = 100;

interface CheckinOptions {
  scanning: boolean;
  /** App UHF đang mở và chưa quét. */
  canStart: boolean;
  /** Có UHF_TAG_PASSWORD để đọc và đối chiếu Reserved. */
  hasPassword: boolean;
  /** Bắt đầu quét lặp có TID, đọc kèm Reserved bằng mật khẩu để đối chiếu; trả thông báo lỗi hoặc null. */
  onStart: () => Promise<string | null>;
  onStop: () => Promise<void>;
}

export type ConceryCheckinState = ReturnType<typeof useConceryCheckin>;

/**
 * Check-in/checkout tự động: nút Bắt đầu vừa bật gửi lượt quét lên Concery vừa cho máy quét lặp (có TID).
 * Chế độ Check-in/Check-out gửi làm action, đổi được cả khi đang chạy. Máy dừng quét (nút Dừng ở đâu cũng vậy) thì tắt gửi.
 */
export function useConceryCheckin({ scanning, canStart, hasPassword, onStart, onStop }: CheckinOptions) {
  const [available, setAvailable] = useState(false);
  const [deviceId, setDeviceId] = useState(() => localStorage.getItem(DEVICE_KEY) ?? "cong-1");
  const [eventId, setEventId] = useState(() => localStorage.getItem(EVENT_KEY) ?? "");
  const [picked, setPickedState] = useState<PickedEvent | null>(savedEvent);
  /** Chọn phiên từ màn hình sự kiện: id phiên là eventId. */
  const pickEvent = (event: PickedEvent) => {
    localStorage.setItem(EVENT_META_KEY, JSON.stringify(event));
    setPickedState(event);
    setEventId(event.sessionId);
  };
  const [auto, setAuto] = useState(false);
  const [mode, setModeState] = useState<ConceryMode>(() => (localStorage.getItem(MODE_KEY) === "out" ? "out" : "in"));
  const setMode = (next: ConceryMode) => {
    localStorage.setItem(MODE_KEY, next);
    setModeState(next);
  };
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<ScanEntry[]>([]);
  const wasScanning = useRef(scanning);

  useEffect(() => {
    void window.uhf.conceryAvailable().then(setAvailable);
    void window.uhf.getConceryScans().then(setEntries);
    window.uhf.onConceryScan((entry) => setEntries((prev) => [entry, ...prev].slice(0, ENTRY_LIMIT)));
    window.uhf.onCleared(() => setEntries([]));
  }, []);

  useEffect(() => {
    localStorage.setItem(DEVICE_KEY, deviceId);
    localStorage.setItem(EVENT_KEY, eventId);
    // Luôn đối chiếu access password trong Reserved với UHF_TAG_PASSWORD: thẻ không khớp không gửi check-in.
    void window.uhf.setConceryCheckin({ enabled: auto, deviceId, eventId, mode, verify: true });
  }, [auto, deviceId, eventId, mode]);

  // Máy vừa dừng quét thì tắt check-in tự động.
  useEffect(() => {
    if (wasScanning.current && !scanning) setAuto(false);
    wasScanning.current = scanning;
  }, [scanning]);

  const start = async () => {
    setError(null);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(deviceId.trim())) {
      setError("device_id phải 1–64 ký tự, chỉ gồm chữ, số, _ và -.");
      return;
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId.trim())) {
      setError("Chọn sự kiện và phiên mà cổng đang phục vụ.");
      return;
    }
    if (!hasPassword) {
      setError("Chưa có mật khẩu Kill/Access để đối chiếu thẻ (UHF_TAG_PASSWORD).");
      return;
    }
    await window.uhf.setConceryCheckin({ enabled: true, deviceId, eventId, mode, verify: true });
    setAuto(true);
    const failure = await onStart();
    if (failure) {
      setAuto(false);
      setError(failure);
    }
  };

  const stop = async () => {
    setAuto(false);
    await onStop();
  };

  return { available, deviceId, setDeviceId, eventId, setEventId, picked: picked?.sessionId === eventId ? picked : null, pickEvent, auto, mode, setMode, canStart, error, setError, entries, start, stop };
}

const MODE_LABEL: Record<ConceryMode, string> = {
  in: "Đang check-in",
  out: "Đang check-out",
};

const MODE_HINT: Record<ConceryMode, string> = {
  in: "Chế độ CHECK-IN: đưa thẻ vào vùng quét. Người đang ở trong sẽ bị từ chối (không check-in 2 lần).",
  out: "Chế độ CHECK-OUT: đưa thẻ vào vùng quét. Người chưa check-in sẽ được báo.",
};

/** Kết quả hiện nổi bật bao lâu rồi khung trạng thái quay về "Mời quét thẻ". */
const RESULT_SHOW_MS = 15_000;

function useNow(intervalMs: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Khung trạng thái lớn đầu tab Quét: kết quả check-in mới nhất, cảnh báo, và nút bật/tắt check-in tự động. */
export function CheckinStatusBanner({ state, owners }: { state: ConceryCheckinState; owners: Map<string, CardOwner> | null }) {
  const now = useNow(1000);
  if (!state.available) return null;
  const { auto, mode, setMode, canStart, entries } = state;
  // Quét lặp (duplicate) không thay khung; kết quả cũ hơn 15 giây thì thôi hiện.
  const latest = entries.find((entry) => entry.result !== "duplicate");
  const fresh = latest && now - latest.sentAt < RESULT_SHOW_MS ? latest : undefined;
  const view = fresh
    ? resultView(fresh)
    : auto
      ? { title: mode === "in" ? "Mời quét thẻ để VÀO" : "Mời quét thẻ để RA", tone: "accent" as Tone, hint: MODE_HINT[mode] }
      : { title: "Chưa bắt đầu", tone: "neutral" as Tone, hint: "Chọn chế độ Check-in hoặc Check-out rồi bấm Bắt đầu: máy quét lặp và gửi lượt quét lên Concery." };
  const color = TONE_VARS[view.tone];
  const owner = fresh && owners ? findOwner(owners, fresh) : undefined;
  const card = owner?.card;
  const chip = fresh ? chipName(fresh.tid) : null;

  return (
    <Box
      component="section"
      aria-label="Trạng thái check-in"
      aria-live="polite"
      sx={{
        p: 2.5,
        minHeight: 132,
        borderRadius: "14px",
        border: `2px solid color-mix(in srgb, ${color} 45%, transparent)`,
        bgcolor: `color-mix(in srgb, ${color} 10%, var(--hui-surface, transparent))`,
        display: "flex",
        alignItems: "flex-start",
        gap: 3,
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: "baseline", flexWrap: "wrap" }}>
          <Typography sx={{ fontSize: 34, fontWeight: 800, lineHeight: 1.15, color }}>{view.title}</Typography>
          {fresh && (
            <Typography sx={{ fontSize: 14, color: "var(--hui-muted)" }}>
              {fresh.at ? vnTime(fresh.at) : new Date(fresh.sentAt).toLocaleTimeString("vi-VN", { hour12: false })}
            </Typography>
          )}
        </Stack>
        {view.hint && <Typography sx={{ fontSize: 15, color: "var(--hui-text)", mt: 0.5 }}>{view.hint}</Typography>}
        {fresh && (
          <Box
            sx={{
              mt: 1.75,
              pt: 1.5,
              borderTop: `1px solid color-mix(in srgb, ${color} 25%, transparent)`,
              display: "grid",
              gap: 2.5,
              gridTemplateColumns: "minmax(200px, 1.2fr) minmax(220px, 1.2fr) minmax(220px, 1fr)",
            }}
          >
            <InfoBlock label="Người dùng">
              {fresh.user ? (
                <>
                  <Typography sx={{ fontSize: 20, fontWeight: 700, color: "var(--hui-text)", lineHeight: 1.3 }}>{fresh.user.name ?? "—"}</Typography>
                  {(fresh.user.seatZone || fresh.user.ticketCode) && (
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center", my: 0.5, flexWrap: "wrap" }}>
                      <Box
                        sx={{
                          px: 1.25,
                          py: 0.25,
                          borderRadius: "8px",
                          fontSize: 18,
                          fontWeight: 800,
                          color: fresh.user.seatZone ? "#fff" : "var(--hui-muted)",
                          bgcolor: fresh.user.seatZone ? "var(--hui-accent)" : "transparent",
                          border: fresh.user.seatZone ? "none" : "1px dashed var(--hui-border)",
                        }}
                      >
                        {fresh.user.seatZone ? `Khu ${fresh.user.seatZone}` : "Không có khu"}
                      </Box>
                      {fresh.user.ticketCode && (
                        <Typography sx={{ ...mono, fontSize: 15, fontWeight: 600, color: "var(--hui-text)" }}>{fresh.user.ticketCode}</Typography>
                      )}
                    </Stack>
                  )}
                  <InfoLine>{fresh.user.phone || "—"}</InfoLine>
                  <InfoLine muted>{fresh.user.email || "—"}</InfoLine>
                </>
              ) : owner?.name ? (
                <Typography sx={{ fontSize: 20, fontWeight: 700, color: "var(--hui-text)", lineHeight: 1.3 }}>{owner.name}</Typography>
              ) : (
                <InfoLine muted>Chưa có profile</InfoLine>
              )}
            </InfoBlock>
            <InfoBlock label={card ? `Thẻ #${card.id}` : "Thẻ"}>
              {card ? (
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
                  <Badge tone={CARD_STATUS[card.status]?.tone ?? "neutral"}>{CARD_STATUS[card.status]?.label ?? card.status}</Badge>
                  <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>{card.epc_written ? "Đã ghi EPC" : "Chưa ghi EPC"}</Typography>
                </Stack>
              ) : (
                <InfoLine muted>{owners ? "Không có trên Concery" : "—"}</InfoLine>
              )}
              <InfoLine mono>EPC {fresh.epc}</InfoLine>
              {card?.linked_at && <InfoLine muted>Liên kết {vnTime(card.linked_at)}</InfoLine>}
            </InfoBlock>
            <InfoBlock label="TID">
              <InfoLine mono strong>{fresh.tid}</InfoLine>
              <InfoLine muted>{chip ?? "Không rõ chip"}</InfoLine>
              {fresh.passwordOk !== null && (
                <Typography sx={{ fontSize: 14, fontWeight: 700, color: fresh.passwordOk ? "var(--hui-success)" : "var(--hui-error)", lineHeight: 1.5 }}>
                  {fresh.passwordOk ? "✓ Mật khẩu Reserved khớp" : "✗ Sai mật khẩu Reserved"}
                </Typography>
              )}
              {fresh.deviceId && <InfoLine muted>Cổng {fresh.deviceId}</InfoLine>}
            </InfoBlock>
          </Box>
        )}
      </Box>
      <Stack spacing={1} sx={{ alignItems: "stretch", flex: "none", width: 260 }}>
        {/* Đổi chế độ được cả khi đang chạy, lượt quét sau gửi theo chế độ mới. */}
        <ToggleButtonGroup
          exclusive
          fullWidth
          value={mode}
          onChange={(_event, value: ConceryMode | null) => value && setMode(value)}
          aria-label="Chế độ check-in"
          sx={{
            "& .MuiToggleButton-root": { py: 1, fontSize: 15, fontWeight: 700, gap: 0.75 },
            "& .Mui-selected[value=in]": { bgcolor: "var(--hui-success) !important", color: "#fff !important" },
            "& .Mui-selected[value=out]": { bgcolor: "var(--hui-info) !important", color: "#fff !important" },
          }}
        >
          <ToggleButton value="in">
            <LoginIcon fontSize="small" /> Check-in
          </ToggleButton>
          <ToggleButton value="out">
            <LogoutIcon fontSize="small" /> Check-out
          </ToggleButton>
        </ToggleButtonGroup>
        {auto ? (
          <>
            <Button variant="contained" color="error" size="large" startIcon={<StopIcon />} onClick={() => void state.stop()}>
              Dừng
            </Button>
            <Box sx={{ alignSelf: "center" }}>
              <Badge tone="accent" pulse>
                {MODE_LABEL[mode]}
              </Badge>
            </Box>
          </>
        ) : (
          <Button variant="contained" size="large" startIcon={<HowToRegIcon />} disabled={!canStart} onClick={() => void state.start()}>
            Bắt đầu
          </Button>
        )}
      </Stack>
    </Box>
  );
}

function InfoBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.4, textTransform: "uppercase", color: "var(--hui-muted)", mb: 0.5 }}>
        {label}
      </Typography>
      {children}
    </Box>
  );
}

function InfoLine({ children, muted, mono: isMono, strong }: { children: ReactNode; muted?: boolean; mono?: boolean; strong?: boolean }) {
  return (
    <Typography
      sx={{
        ...(isMono ? mono : {}),
        fontSize: isMono ? 13 : 14,
        fontWeight: strong ? 600 : 400,
        color: muted ? "var(--hui-muted)" : "var(--hui-text)",
        overflowWrap: "anywhere",
        lineHeight: 1.5,
      }}
    >
      {children}
    </Typography>
  );
}

/** Cài đặt device_id và danh sách các lượt đã gửi. */
export function ConceryCheckinPanel({ state, hasTid }: { state: ConceryCheckinState; hasTid: boolean }) {
  if (!state.available) return null;
  const { auto, deviceId, setDeviceId, eventId, picked, pickEvent, error, setError, entries } = state;
  const [picking, setPicking] = useState(false);
  return (
    <Panel
      title="Check-in Concery"
      actions={
        <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
          <TextField
            size="small"
            label="device_id"
            value={deviceId}
            disabled={auto}
            onChange={(event) => setDeviceId(event.target.value.slice(0, 64))}
            sx={{ width: 160 }}
          />
          <TextField
            size="small"
            label="eventId"
            placeholder="Bấm để chọn sự kiện"
            value={eventId}
            disabled={auto}
            onClick={() => !auto && setPicking(true)}
            slotProps={{
              htmlInput: { readOnly: true, style: { cursor: "pointer" } },
              input: { endAdornment: <EventIcon fontSize="small" sx={{ color: "var(--hui-muted)", cursor: "pointer" }} /> },
            }}
            sx={{ width: 390, "& *": { cursor: auto ? undefined : "pointer" } }}
          />
        </Stack>
      }
    >
      <Stack spacing={1.5}>
        <ShowPicker open={picking} currentId={eventId} onClose={() => setPicking(false)} onPick={pickEvent} />
        {picked && <PickedEventCard event={picked} />}
        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {auto && !hasTid && (
          <Alert severity="warning">Thẻ quét được chưa có TID. Bật chế độ EPC + TID trong cài đặt đầu đọc thì mới check-in được.</Alert>
        )}
        {entries.length > 0 && (
          <TableContainer sx={{ maxHeight: 260, mx: -1 }}>
            <Table size="small" stickyHeader sx={tableSx}>
              <TableHead>
                <TableRow>
                  <TableCell>Giờ</TableCell>
                  <TableCell>Chế độ</TableCell>
                  <TableCell>Kết quả</TableCell>
                  <TableCell>Profile</TableCell>
                  <TableCell>TID</TableCell>
                  <TableCell>EPC</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {entries.map((entry) => {
                  const row = resultView(entry);
                  return (
                    <TableRow key={entry.id} sx={{ opacity: entry.result === "duplicate" ? 0.55 : 1, "& td": { userSelect: "text" } }}>
                      <TableCell sx={{ color: "var(--hui-muted)" }}>{new Date(entry.sentAt).toLocaleTimeString("vi-VN", { hour12: false })}</TableCell>
                      <TableCell sx={{ color: "var(--hui-muted)" }}>{entry.mode === "out" ? "Check-out" : "Check-in"}</TableCell>
                      <TableCell>
                        <Tooltip title={row.hint ?? ""}>
                          <span>
                            <Badge tone={row.tone}>{row.title}</Badge>
                          </span>
                        </Tooltip>
                      </TableCell>
                      <TableCell>
                        {entry.user
                          ? [entry.user.name, entry.user.seatZone && `Khu ${entry.user.seatZone}`, entry.user.ticketCode, entry.user.phone].filter(Boolean).join(" · ")
                          : "—"}
                      </TableCell>
                      <TableCell sx={monoCell}>{entry.tid}</TableCell>
                      <TableCell sx={monoCell}>{entry.epc}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Stack>
    </Panel>
  );
}
