import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import EditIcon from "@mui/icons-material/Edit";
import LabelIcon from "@mui/icons-material/Label";
import LockIcon from "@mui/icons-material/Lock";
import LockOpenIcon from "@mui/icons-material/LockOpen";
import SearchIcon from "@mui/icons-material/Search";
import VisibilityIcon from "@mui/icons-material/Visibility";
import type { ReservedRequest, ReservedResult, Status, TagRow } from "./bridge.js";
import { useCardOwners } from "./Lookup.js";
import { chipName } from "./tagChip.js";
import { mono } from "./theme.js";
import { Badge, PageHeader, Panel } from "./ui.js";

/** Quét nhanh để tìm thẻ trong vùng đọc rồi tự dừng. */
const FIND_MS = 3_000;

const ERRORS: Record<string, string> = {
  busy_scanning: "Máy đang quét. Bấm Dừng ở tab Quét trước.",
  reader_unavailable: "Đầu đọc UHF chưa sẵn sàng trên máy quét.",
  invalid_command: "Dữ liệu gửi xuống máy quét không hợp lệ.",
  read_failed: "Không đọc được: sai mật khẩu hiện tại, hoặc thẻ không nằm trong vùng đọc.",
  write_failed: "Không ghi được: kiểm tra mật khẩu hiện tại, để thẻ cách máy 10–30 cm và chỉ một thẻ trong vùng đọc.",
  verify_failed: "Máy báo đã xong nhưng kiểm tra lại không khớp. Xem giá trị đọc lại bên dưới rồi thử lại.",
  lock_failed: "Không khoá/mở khoá được: kiểm tra Access hiện tại, để thẻ cách máy 10–30 cm và chỉ một thẻ trong vùng đọc.",
  no_contact: "Không liên lạc được với thẻ: thẻ không nằm trong vùng đọc hoặc sai TID.",
  zero_password: "Access đang là 00000000 thì khoá không có tác dụng. Ghi Access khác trước rồi khoá.",
};

const OK_TEXT: Record<ReservedResult["op"], string> = {
  read: "Đọc được mật khẩu hiện tại.",
  write: "Đã ghi và đọc lại khớp.",
  lock: "Đã khoá: đọc bằng 00000000 bị từ chối, chỉ đọc/ghi được khi đúng Access.",
  unlock: "Đã mở khoá: ai cũng đọc được vùng Reserved.",
  epc: "Đã ghi EPC và đọc lại khớp.",
};

const hex8 = (value: string) => /^[0-9A-F]{8}$/.test(value);
const cleanHex = (value: string, max: number) => value.replace(/[^0-9A-Fa-f]/g, "").slice(0, max).toUpperCase();

interface Props {
  status: Status;
  tags: TagRow[];
}

/** Tab Mật khẩu thẻ: đọc và ghi lại mật khẩu Kill/Access (vùng Reserved) của một thẻ chọn theo TID. */
export function PasswordPage({ status, tags }: Props) {
  const owners = useCardOwners(tags);
  const [tid, setTid] = useState("");
  const [password, setPassword] = useState("");
  const [kill, setKill] = useState("");
  const [access, setAccess] = useState("");
  const [epc, setEpc] = useState("");
  const [confirmEpc, setConfirmEpc] = useState(false);
  const [busy, setBusy] = useState<"find" | ReservedResult["op"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReservedResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmLock, setConfirmLock] = useState(false);
  // Trạng thái khoá biết được gần nhất của thẻ đang chọn.
  const locked = result && result.tid === tid ? result.locked : undefined;

  const scanning = status.state === "scanning";
  const ready = status.state === "app_ready";
  // Thẻ có TID, đọc gần nhất lên đầu.
  const choices = useMemo(() => [...tags].filter((tag) => tag.tid).reverse(), [tags]);

  useEffect(() => {
    if (!tid && choices.length === 1) setTid(choices[0].tid);
  }, [choices, tid]);

  const ownerName = (tag: TagRow) => {
    const owner = owners?.get(tag.tid.toUpperCase()) ?? owners?.get(tag.epc.toUpperCase());
    return owner?.name ?? null;
  };

  const find = async () => {
    setError(null);
    setBusy("find");
    const started = await window.uhf.scan(true, false, true);
    if (started.error) {
      setError(started.error);
      setBusy(null);
      return;
    }
    setTimeout(() => {
      void window.uhf.scan(false).finally(() => setBusy(null));
    }, FIND_MS);
  };

  const run = async (request: ReservedRequest) => {
    setError(null);
    setResult(null);
    setBusy(request.op);
    const response = await window.uhf.reserved(request);
    setBusy(null);
    if (response.error) setError(response.error);
    else setResult(response.result);
  };

  const tidValid = /^[0-9A-F]{8,64}$/.test(tid) && tid.length % 4 === 0;
  const canRead = ready && !busy && tidValid && hex8(password);
  const canWrite = canRead && hex8(kill) && hex8(access);
  const epcValid = /^[0-9A-F]{4,64}$/.test(epc) && epc.length % 4 === 0;
  const canWriteEpc = canRead && epcValid;
  const currentEpc = tags.find((tag) => tag.tid === tid)?.epc ?? "";

  return (
    <>
      <PageHeader
        title="Mật khẩu thẻ"
        description="Đọc và ghi lại mật khẩu Kill / Access trong vùng Reserved của một thẻ. Chọn thẻ theo TID để không ghi nhầm thẻ khác trong vùng đọc."
      />
      <Stack spacing={2}>
        {scanning && <Alert severity="warning">Máy đang quét. Bấm Dừng ở tab Quét trước khi đọc/ghi mật khẩu.</Alert>}
        {!ready && !scanning && <Alert severity="info">Chưa kết nối app UHF trên máy quét.</Alert>}

        <Panel
          title="1. Chọn thẻ"
          actions={
            <Button size="small" variant="outlined" startIcon={<SearchIcon />} disabled={!ready || busy !== null} onClick={() => void find()}>
              {busy === "find" ? "Đang tìm…" : "Tìm thẻ (quét 3 giây)"}
            </Button>
          }
        >
          <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start", flexWrap: "wrap", rowGap: 2 }}>
            <TextField
              select
              size="small"
              label="Thẻ đã quét"
              value={choices.some((tag) => tag.tid === tid) ? tid : ""}
              onChange={(event) => setTid(event.target.value)}
              sx={{ minWidth: 420, flex: 1 }}
              slotProps={{ select: { displayEmpty: true } }}
            >
              <MenuItem value="" disabled>
                {choices.length ? "Chọn một thẻ" : "Chưa có thẻ có TID. Bấm Tìm thẻ."}
              </MenuItem>
              {choices.map((tag) => (
                <MenuItem key={tag.epc} value={tag.tid} sx={{ display: "block" }}>
                  <Typography sx={{ ...mono, fontSize: 13 }}>TID {tag.tid}</Typography>
                  <Typography sx={{ fontSize: 12, color: "var(--hui-muted)" }}>
                    {[chipName(tag.tid), ownerName(tag), `EPC ${tag.epc}`, tag.rssi !== null ? `RSSI ${tag.rssi}` : null].filter(Boolean).join(" · ")}
                  </Typography>
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              label="TID"
              value={tid}
              onChange={(event) => setTid(cleanHex(event.target.value, 64))}
              error={tid !== "" && !tidValid}
              helperText={tid !== "" && !tidValid ? "TID hex, độ dài bội số của 4" : "Hoặc gõ TID"}
              slotProps={{ htmlInput: { spellCheck: false, style: mono } }}
              sx={{ width: 300 }}
            />
          </Stack>
        </Panel>

        <Panel title="2. Mật khẩu Access hiện tại của thẻ">
          <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start" }}>
            <TextField
              size="small"
              label="Access hiện tại"
              placeholder="00000000"
              value={password}
              onChange={(event) => setPassword(cleanHex(event.target.value, 8))}
              helperText="Thẻ mới thường là 00000000"
              slotProps={{ htmlInput: { spellCheck: false, style: mono } }}
              sx={{ width: 220 }}
            />
            <Button
              variant="outlined"
              startIcon={<VisibilityIcon />}
              disabled={!canRead}
              onClick={() => void run({ op: "read", tid, password })}
              sx={{ height: 40 }}
            >
              {busy === "read" ? "Đang đọc…" : "Đọc mật khẩu hiện tại"}
            </Button>
          </Stack>
        </Panel>

        <Panel title="3. Mật khẩu mới">
          <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start", flexWrap: "wrap", rowGap: 2 }}>
            <TextField
              size="small"
              label="Kill mới"
              value={kill}
              onChange={(event) => setKill(cleanHex(event.target.value, 8))}
              error={kill !== "" && !hex8(kill)}
              helperText="8 ký tự hex"
              slotProps={{ htmlInput: { spellCheck: false, style: mono } }}
              sx={{ width: 200 }}
            />
            <TextField
              size="small"
              label="Access mới"
              value={access}
              onChange={(event) => setAccess(cleanHex(event.target.value, 8))}
              error={access !== "" && !hex8(access)}
              helperText="8 ký tự hex"
              slotProps={{ htmlInput: { spellCheck: false, style: mono } }}
              sx={{ width: 200 }}
            />
            <Button variant="contained" startIcon={<EditIcon />} disabled={!canWrite} onClick={() => setConfirming(true)} sx={{ height: 40 }}>
              {busy === "write" ? "Đang ghi…" : "Ghi mật khẩu"}
            </Button>
          </Stack>
          <Typography sx={{ fontSize: 12, color: "var(--hui-faint)", mt: 1.5 }}>
            Ghi xong máy đọc lại bằng Access mới để xác nhận. Nhớ lưu mật khẩu mới: quên Access thì không đọc/ghi lại được vùng này.
          </Typography>
        </Panel>

        <Panel title="Ghi EPC">
          <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start", flexWrap: "wrap", rowGap: 2 }}>
            <TextField
              size="small"
              label="EPC mới"
              placeholder={currentEpc || "24 ký tự hex"}
              value={epc}
              onChange={(event) => setEpc(cleanHex(event.target.value, 64))}
              error={epc !== "" && !epcValid}
              helperText={`${epc.length} ký tự hex${epc !== "" && !epcValid ? ", phải là bội số của 4" : epc.length === 24 ? " (96 bit)" : ""}`}
              slotProps={{ htmlInput: { spellCheck: false, autoComplete: "off", style: mono } }}
              sx={{ width: 340 }}
            />
            <Button variant="contained" startIcon={<LabelIcon />} disabled={!canWriteEpc} onClick={() => setConfirmEpc(true)} sx={{ height: 40 }}>
              {busy === "epc" ? "Đang ghi…" : "Ghi EPC"}
            </Button>
          </Stack>
          <Typography sx={{ fontSize: 12, color: "var(--hui-faint)", mt: 1.5 }}>
            {currentEpc ? `EPC hiện tại: ${currentEpc}. ` : ""}Ghi vào thẻ có TID đã chọn ở mục 1, dùng Access hiện tại ở mục 2. Ghi xong máy đọc lại để
            xác nhận.
          </Typography>
        </Panel>

        <Panel
          title="4. Khoá vùng Reserved"
          actions={
            locked === undefined ? (
              <Typography sx={{ fontSize: 12, color: "var(--hui-faint)" }}>Bấm Đọc để xem trạng thái khoá</Typography>
            ) : (
              <Badge tone={locked ? "success" : "warn"}>{locked ? "Đang khoá" : "Chưa khoá: ai cũng đọc được"}</Badge>
            )
          }
        >
          <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
            <Button
              variant="contained"
              startIcon={<LockIcon />}
              disabled={!canRead || password === "00000000"}
              onClick={() => setConfirmLock(true)}
              sx={{ height: 40, flex: "none", whiteSpace: "nowrap" }}
            >
              {busy === "lock" ? "Đang khoá…" : "Khoá"}
            </Button>
            <Button
              variant="outlined"
              startIcon={<LockOpenIcon />}
              disabled={!canRead}
              onClick={() => void run({ op: "unlock", tid, password })}
              sx={{ height: 40, flex: "none", whiteSpace: "nowrap" }}
            >
              {busy === "unlock" ? "Đang mở…" : "Mở khoá"}
            </Button>
            <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>
              Dùng Access hiện tại ở mục 2. Khoá đọc/ghi Kill và Access bằng mật khẩu (không khoá vĩnh viễn): sau khi khoá, chỉ người có
              đúng Access mới đọc, ghi hoặc mở khoá được.
            </Typography>
          </Stack>
        </Panel>

        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {result && <ResultView result={result} />}
      </Stack>

      <Dialog open={confirmLock} onClose={() => setConfirmLock(false)}>
        <DialogTitle>Khoá vùng Reserved?</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 14, mb: 1 }}>Thẻ có TID</Typography>
          <Typography sx={{ ...mono, fontSize: 14, fontWeight: 600, mb: 1.5 }}>{tid}</Typography>
          <Typography sx={{ fontSize: 14 }}>
            Sau khi khoá, phải có đúng Access <Box component="span" sx={{ ...mono, fontWeight: 700 }}>{password}</Box> mới đọc, ghi hoặc mở khoá được.
            Quên mật khẩu này thì không đổi được mật khẩu thẻ nữa.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmLock(false)}>Huỷ</Button>
          <Button
            variant="contained"
            onClick={() => {
              setConfirmLock(false);
              void run({ op: "lock", tid, password });
            }}
          >
            Khoá
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={confirmEpc} onClose={() => setConfirmEpc(false)}>
        <DialogTitle>Ghi EPC mới?</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 14, mb: 1 }}>Thẻ có TID</Typography>
          <Typography sx={{ ...mono, fontSize: 14, fontWeight: 600, mb: 1.5 }}>{tid}</Typography>
          {currentEpc && <Typography sx={{ ...mono, fontSize: 14 }}>EPC cũ {currentEpc}</Typography>}
          <Typography sx={{ ...mono, fontSize: 14, fontWeight: 600 }}>EPC mới {epc}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmEpc(false)}>Huỷ</Button>
          <Button
            variant="contained"
            onClick={() => {
              setConfirmEpc(false);
              void run({ op: "epc", tid, password, epc });
            }}
          >
            Ghi
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={confirming} onClose={() => setConfirming(false)}>
        <DialogTitle>Ghi mật khẩu mới?</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 14, mb: 1 }}>Thẻ có TID</Typography>
          <Typography sx={{ ...mono, fontSize: 14, fontWeight: 600, mb: 1.5 }}>{tid}</Typography>
          <Typography sx={{ ...mono, fontSize: 14 }}>Kill {kill}</Typography>
          <Typography sx={{ ...mono, fontSize: 14 }}>Access {access}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)}>Huỷ</Button>
          <Button
            variant="contained"
            onClick={() => {
              setConfirming(false);
              void run({ op: "write", tid, password, kill, access });
            }}
          >
            Ghi
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function ResultView({ result }: { result: ReservedResult }) {
  const killValue = result.reserved.length >= 16 ? result.reserved.slice(0, 8) : "";
  const accessValue = result.reserved.length >= 16 ? result.reserved.slice(8, 16) : "";
  const message = result.ok
    ? OK_TEXT[result.op]
    : `${ERRORS[result.error ?? ""] ?? `Lỗi ${result.error ?? ""}`}${result.err_code ? ` (mã lỗi ${result.err_code})` : ""}`;
  return (
    <Alert severity={result.ok ? "success" : "error"}>
      <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{message}</Typography>
      <Typography sx={{ ...mono, fontSize: 13, mt: 0.5 }}>
        TID {result.tid}
        {result.locked !== undefined && ` · ${result.locked ? "đang khoá" : "chưa khoá"}`}
      </Typography>
      {result.op === "epc" ? (
        result.epc ? (
          <Typography sx={{ ...mono, fontSize: 15, fontWeight: 600, mt: 0.5 }}>EPC {result.epc}</Typography>
        ) : (
          <Typography sx={{ fontSize: 13, mt: 0.5 }}>Không đọc lại được EPC.</Typography>
        )
      ) : result.reserved ? (
        <Box sx={{ display: "flex", gap: 3, mt: 0.5 }}>
          <Typography sx={{ ...mono, fontSize: 15, fontWeight: 600 }}>Kill {killValue}</Typography>
          <Typography sx={{ ...mono, fontSize: 15, fontWeight: 600 }}>Access {accessValue}</Typography>
        </Box>
      ) : (
        !result.ok && <Typography sx={{ fontSize: 13, mt: 0.5 }}>Không đọc lại được vùng Reserved.</Typography>
      )}
    </Alert>
  );
}
