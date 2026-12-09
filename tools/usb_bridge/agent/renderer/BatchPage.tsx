import { useEffect, useMemo, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import ReplayIcon from "@mui/icons-material/Replay";
import StopIcon from "@mui/icons-material/Stop";
import type { ReservedRequest, ReservedResult, Status, TagRow } from "./bridge.js";
import { mono } from "./theme.js";
import { Badge, PageHeader, Panel, type Tone } from "./ui.js";

/** Mật khẩu Kill và Access ghi vào mọi thẻ, rồi khoá Reserved bằng Access này. */
const NEW_PASSWORD = "87654321";
const ZERO = "00000000";
const PATH_KEY = "uhf-agent.batch.path";
const PROGRESS_KEY = "uhf-agent.batch.progress";

export type Step = "password" | "epc" | "reserved" | "lock";
export const STEP_TEXT: Record<Step, string> = {
  password: "Đọc mật khẩu hiện tại",
  epc: "Ghi EPC",
  reserved: "Ghi Kill/Access",
  lock: "Khoá Reserved",
};

interface Progress {
  state: "done" | "error";
  at: number;
  /** Bước bị lỗi và lý do, khi state là error. */
  step?: Step;
  error?: string;
}

const ERRORS: Record<string, string> = {
  busy_scanning: "máy đang quét",
  reader_unavailable: "đầu đọc chưa sẵn sàng",
  invalid_command: "lệnh không hợp lệ",
  read_failed: "không đọc được (sai mật khẩu hoặc thẻ ra khỏi vùng đọc)",
  write_failed: "không ghi được",
  verify_failed: "ghi xong nhưng đọc lại không khớp",
  lock_failed: "không khoá được",
  no_contact: "không liên lạc được với thẻ",
  zero_password: "Access đang là 00000000",
};

export class StepError extends Error {
  constructor(
    readonly step: Step,
    message: string,
  ) {
    super(message);
  }
}

function loadProgress(): Record<string, Progress> {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "{}") as Record<string, Progress>;
  } catch {
    return {};
  }
}

/** Gửi một lệnh Reserved/EPC, trả về kết quả hoặc ném StepError. */
async function command(step: Step, request: ReservedRequest): Promise<ReservedResult> {
  const response = await window.uhf.reserved(request);
  if (response.error) throw new StepError(step, response.error);
  const result = response.result!;
  if (!result.ok) {
    const reason = ERRORS[result.error ?? ""] ?? result.error ?? "lỗi";
    throw new StepError(step, `${reason}${result.err_code ? ` (mã ${result.err_code})` : ""}`);
  }
  return result;
}

/** Thử đọc Reserved, trả null nếu đọc không được (không ném lỗi). */
async function tryRead(tid: string, password: string): Promise<ReservedResult | null> {
  const response = await window.uhf.reserved({ op: "read", tid, password });
  return response.result?.ok ? response.result : null;
}

/** Cả quy trình cho một thẻ: tìm mật khẩu hiện tại, ghi EPC, ghi Kill/Access, khoá. */
export async function processTag(tid: string, epc: string, onStep: (step: Step) => void) {
  onStep("password");
  // Đọc bằng 00000000 được khi Reserved chưa khoá, và lấy luôn Access hiện tại. Đã khoá thì thử mật khẩu mới.
  let current = await tryRead(tid, ZERO);
  let password = current ? current.reserved.slice(8, 16) : null;
  if (!current) {
    current = await tryRead(tid, NEW_PASSWORD);
    if (current) password = NEW_PASSWORD;
  }
  if (!current || !password) throw new StepError("password", "không đọc được Reserved bằng 00000000 lẫn 87654321");

  onStep("epc");
  await command("epc", { op: "epc", tid, password, epc });

  onStep("reserved");
  if (current.reserved !== NEW_PASSWORD + NEW_PASSWORD) {
    await command("reserved", { op: "write", tid, password, kill: NEW_PASSWORD, access: NEW_PASSWORD });
  }

  onStep("lock");
  await command("lock", { op: "lock", tid, password: NEW_PASSWORD });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Props {
  status: Status;
  tags: TagRow[];
}

/**
 * Tab Ghi hàng loạt: quét, gặp thẻ có TID trong file CSV thì dừng quét, ghi EPC theo file,
 * ghi Kill/Access 87654321, khoá Reserved, rồi quét tiếp.
 */
export function BatchPage({ status, tags }: Props) {
  const [path, setPath] = useState<string | null>(() => localStorage.getItem(PATH_KEY));
  const [rows, setRows] = useState<{ tid: string; epc: string }[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [progress, setProgress] = useState<Record<string, Progress>>(loadProgress);
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState<{ tid: string; step: Step } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unknownTid, setUnknownTid] = useState<string | null>(null);

  const runningRef = useRef(false);
  const busyRef = useRef(false);
  const scanStartedRef = useRef(0);
  const statusRef = useRef(status);
  statusRef.current = status;

  const targets = useMemo(() => new Map(rows.map((row) => [row.tid, row.epc])), [rows]);

  const saveProgress = (tid: string, value: Progress | null) => {
    setProgress((previous) => {
      const next = { ...previous };
      if (value) next[tid] = value;
      else delete next[tid];
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const load = async (file?: string) => {
    setFileError(null);
    const result = await window.uhf.loadBatch(file);
    if (!result.path) return;
    setPath(result.path);
    localStorage.setItem(PATH_KEY, result.path);
    setRows(result.rows);
    setFileError(result.error);
  };

  useEffect(() => {
    if (path) void load(path);
    // Chỉ nạp lại file đã chọn lần trước khi mở tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startScan = async () => {
    scanStartedRef.current = Date.now();
    const started = await window.uhf.scan(true, false, true);
    if (started.error) {
      setError(started.error);
      runningRef.current = false;
      setRunning(false);
    }
  };

  /** Dừng quét và chờ máy quét báo đã dừng, vì lệnh đọc/ghi bị từ chối khi đang quét. */
  const stopScan = async () => {
    await window.uhf.scan(false);
    for (let i = 0; i < 30 && statusRef.current.state === "scanning"; i++) await sleep(100);
  };

  const start = async () => {
    setError(null);
    runningRef.current = true;
    setRunning(true);
    await startScan();
  };

  const stop = async () => {
    runningRef.current = false;
    setRunning(false);
    if (!busyRef.current) await stopScan();
  };

  // Mỗi khi danh sách thẻ đổi: tìm thẻ vừa quét có TID trong file mà chưa làm.
  useEffect(() => {
    if (!runningRef.current || busyRef.current) return;
    const fresh = tags.filter((tag) => tag.tid && tag.lastSeen >= scanStartedRef.current);
    const next = fresh.find((tag) => targets.has(tag.tid) && !progress[tag.tid]);
    const stranger = fresh.find((tag) => !targets.has(tag.tid));
    if (stranger) setUnknownTid(stranger.tid);
    if (!next) return;
    const tid = next.tid;
    const epc = targets.get(tid)!;
    busyRef.current = true;
    void (async () => {
      try {
        await stopScan();
        await processTag(tid, epc, (step) => setCurrent({ tid, step }));
        saveProgress(tid, { state: "done", at: Date.now() });
      } catch (caught) {
        const stepError = caught instanceof StepError ? caught : new StepError("password", String(caught));
        saveProgress(tid, { state: "error", at: Date.now(), step: stepError.step, error: stepError.message });
      } finally {
        setCurrent(null);
        busyRef.current = false;
        if (runningRef.current) await startScan();
      }
    })();
  }, [tags, targets, progress]);

  const done = rows.filter((row) => progress[row.tid]?.state === "done").length;
  const failed = rows.filter((row) => progress[row.tid]?.state === "error").length;
  const ready = status.state === "app_ready" || status.state === "scanning";

  const retryFailed = () => {
    for (const row of rows) if (progress[row.tid]?.state === "error") saveProgress(row.tid, null);
  };

  return (
    <>
      <PageHeader
        title="Ghi hàng loạt theo file"
        description={`Quét thẻ. Thẻ có TID trong file thì ghi EPC theo file, ghi Kill và Access ${NEW_PASSWORD}, rồi khoá Reserved. Làm xong một thẻ thì quét tiếp.`}
        actions={
          <>
            <Button variant="contained" startIcon={<PlayArrowIcon />} disabled={running || !ready || rows.length === 0} onClick={() => void start()}>
              Bắt đầu
            </Button>
            <Button variant="contained" color="error" startIcon={<StopIcon />} disabled={!running} onClick={() => void stop()}>
              Dừng
            </Button>
          </>
        }
      />
      <Stack spacing={2}>
        {!ready && <Alert severity="info">Chưa kết nối app UHF trên máy quét.</Alert>}
        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        <Panel
          title="File CSV (cột TID, EPC)"
          actions={
            <Button size="small" variant="outlined" startIcon={<FolderOpenIcon />} disabled={running} onClick={() => void load()}>
              Chọn file
            </Button>
          }
        >
          <Typography sx={{ ...mono, fontSize: 13, wordBreak: "break-all" }}>{path ?? "Chưa chọn file"}</Typography>
          {fileError && <Alert severity="error" sx={{ mt: 1 }}>{fileError}</Alert>}
          {rows.length > 0 && (
            <Typography sx={{ fontSize: 13, color: "var(--hui-muted)", mt: 1 }}>
              {rows.length} thẻ trong file · xong {done} · lỗi {failed} · còn {rows.length - done - failed}
            </Typography>
          )}
        </Panel>

        <Panel title="Đang làm">
          {current ? (
            <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
              <Badge tone="accent" pulse>
                {STEP_TEXT[current.step]}
              </Badge>
              <Typography sx={{ ...mono, fontSize: 13 }}>TID {current.tid}</Typography>
              <Typography sx={{ ...mono, fontSize: 13, color: "var(--hui-muted)" }}>→ EPC {targets.get(current.tid)}</Typography>
            </Stack>
          ) : (
            <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>
              {running ? "Đang quét, đưa thẻ vào vùng đọc (cách máy 10–30 cm, mỗi lần một thẻ)." : "Chưa chạy."}
            </Typography>
          )}
          {unknownTid && running && (
            <Typography sx={{ fontSize: 12, color: "var(--hui-faint)", mt: 1 }}>
              Thẻ không có trong file gần nhất: <Box component="span" sx={mono}>{unknownTid}</Box>
            </Typography>
          )}
        </Panel>

        <Panel
          title="Danh sách"
          actions={
            failed > 0 ? (
              <Button size="small" variant="outlined" startIcon={<ReplayIcon />} disabled={running} onClick={retryFailed}>
                Làm lại thẻ lỗi
              </Button>
            ) : undefined
          }
        >
          {rows.length === 0 ? (
            <Box sx={{ py: 4, textAlign: "center", color: "var(--hui-faint)", fontSize: 13 }}>Chọn file CSV để bắt đầu.</Box>
          ) : (
            <TableContainer sx={{ maxHeight: 520, mx: -1 }}>
              <Table size="small" stickyHeader sx={{ "& th, & td": { whiteSpace: "nowrap" } }}>
                <TableHead>
                  <TableRow>
                    <TableCell>#</TableCell>
                    <TableCell>TID</TableCell>
                    <TableCell>EPC sẽ ghi</TableCell>
                    <TableCell>Trạng thái</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((row, index) => {
                    const item = progress[row.tid];
                    const working = current?.tid === row.tid;
                    const tone: Tone = working ? "accent" : item?.state === "done" ? "success" : item?.state === "error" ? "error" : "neutral";
                    const text = working
                      ? STEP_TEXT[current.step]
                      : item?.state === "done"
                        ? `Xong ${new Date(item.at).toLocaleTimeString("vi-VN", { hour12: false })}`
                        : item?.state === "error"
                          ? `Lỗi: ${STEP_TEXT[item.step ?? "password"]}`
                          : "Chờ";
                    return (
                      <TableRow key={row.tid} hover>
                        <TableCell sx={{ color: "var(--hui-faint)" }}>{index + 1}</TableCell>
                        <TableCell sx={{ ...mono, fontSize: 12 }}>{row.tid}</TableCell>
                        <TableCell sx={{ ...mono, fontSize: 12 }}>{row.epc}</TableCell>
                        <TableCell>
                          <Badge tone={tone} pulse={working}>
                            {text}
                          </Badge>
                          {item?.state === "error" && item.error && (
                            <Typography sx={{ fontSize: 12, color: "var(--hui-muted)", mt: 0.5, whiteSpace: "normal" }}>{item.error}</Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          {item && !working && (
                            <Button size="small" disabled={running} onClick={() => saveProgress(row.tid, null)}>
                              Làm lại
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Panel>
      </Stack>
    </>
  );
}
