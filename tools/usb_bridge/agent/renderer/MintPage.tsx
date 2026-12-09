import { useEffect, useMemo, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import NfcIcon from "@mui/icons-material/Nfc";
import type { CardType, MintedCard, Status, TagRow } from "./bridge.js";
import { processTag, STEP_TEXT, StepError, type Step } from "./BatchPage.js";
import { mono } from "./theme.js";
import { Badge, PageHeader, Panel, type Tone } from "./ui.js";

/**
 * Tab Mint thẻ (docs/fast-track-mint.html): hạ công suất, quét TID lô thẻ trắng, gửi BE mint lấy EPC + cardId,
 * ghi EPC (kèm Kill/Access 87654321 và khoá) vào chip UHF, rồi nhờ app trên máy quét ghi cardId vào chip NFC.
 * Màn kiểm tra quét lại và đối chiếu EPC trên chip với EPC BE đã trả.
 */

const CARDS_KEY = "uhf-agent.mint.cards";
const TYPE_KEY = "uhf-agent.mint.type";
const POWER_KEY = "uhf-agent.mint.power";
const NFC_KEY = "uhf-agent.mint.nfc";
const POWERS = [5, 8, 10, 12, 15, 18, 20, 25, 30];
const DEFAULT_POWER = 10;

type Phase = "pending" | "running" | "done" | "error" | "skipped";

interface CardRow extends MintedCard {
  type: string;
  mintedAt: number;
  uhf: Phase;
  nfc: Phase;
  uid?: string;
  error?: string;
}

type Mode = "idle" | "collect" | "write" | "verify";

const NFC_ERRORS: Record<string, string> = {
  cancelled: "đã huỷ",
  timeout: "hết giờ chờ chạm thẻ",
  tag_lost: "mất kết nối thẻ, giữ yên thẻ",
  busy_scanning: "máy đang quét",
  app_not_in_foreground: "app trên máy quét không ở màn hình chính",
  nfc_disabled: "NFC trên máy quét đang tắt",
  nfc_unavailable: "máy quét không có NFC",
  unsupported: "thẻ không phải MIFARE DESFire",
  desfire_status_error: "thẻ từ chối lệnh DESFire",
  write_error: "ghi thất bại",
  invalid_data: "dữ liệu không hợp lệ",
};

function loadCards(): Record<string, CardRow> {
  try {
    return JSON.parse(localStorage.getItem(CARDS_KEY) ?? "{}") as Record<string, CardRow>;
  } catch {
    return {};
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function PhaseBadge({ phase, label }: { phase: Phase; label?: string }) {
  const view: Record<Phase, { tone: Tone; text: string }> = {
    pending: { tone: "neutral", text: "Chờ" },
    running: { tone: "info", text: label ?? "Đang ghi" },
    done: { tone: "success", text: "Xong" },
    error: { tone: "error", text: "Lỗi" },
    skipped: { tone: "neutral", text: "Bỏ qua" },
  };
  return (
    <Badge tone={view[phase].tone} pulse={phase === "running"}>
      {view[phase].text}
    </Badge>
  );
}

const cellMono = { ...mono, fontSize: 12.5, userSelect: "text" as const };

export function MintPage({ status, tags, active }: { status: Status; tags: TagRow[]; active: boolean }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [types, setTypes] = useState<CardType[]>([]);
  const [type, setType] = useState(() => localStorage.getItem(TYPE_KEY) || "gold");
  const [power, setPower] = useState(() => Number(localStorage.getItem(POWER_KEY)) || DEFAULT_POWER);
  const [withNfc, setWithNfc] = useState(() => localStorage.getItem(NFC_KEY) !== "0");
  const [cards, setCards] = useState<Record<string, CardRow>>(loadCards);
  const [mode, setMode] = useState<Mode>("idle");
  const [collected, setCollected] = useState<string[]>([]);
  const [verifyFrom, setVerifyFrom] = useState(0);
  const [current, setCurrent] = useState<{ tid: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [minting, setMinting] = useState(false);

  const statusRef = useRef(status);
  statusRef.current = status;
  const stopRef = useRef(false);
  const collectFromRef = useRef(0);
  /** Công suất trước khi trang này hạ xuống, để trả lại khi rời trang. */
  const originalPowerRef = useRef<number | null>(null);

  const scanning = status.state === "scanning";
  const ready = status.state === "app_ready" || scanning;
  const readerPower = status.settings?.power ?? null;

  useEffect(() => {
    void window.uhf.mintAvailable().then((ok) => {
      setAvailable(ok);
      if (ok) void reloadTypes();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reloadTypes = async () => {
    const result = await window.uhf.mintTypes();
    if (result.error) setError(`Không lấy được loại thẻ: ${result.error}`);
    setTypes(result.data ?? []);
    if (result.data?.length && !result.data.some((item) => item.id === type)) setType(result.data[0].id);
  };

  useEffect(() => localStorage.setItem(TYPE_KEY, type), [type]);
  useEffect(() => localStorage.setItem(POWER_KEY, String(power)), [power]);
  useEffect(() => localStorage.setItem(NFC_KEY, withNfc ? "1" : "0"), [withNfc]);

  const saveCards = (update: (previous: Record<string, CardRow>) => Record<string, CardRow>) => {
    setCards((previous) => {
      const next = update(previous);
      localStorage.setItem(CARDS_KEY, JSON.stringify(next));
      return next;
    });
  };
  const patchCard = (tid: string, patch: Partial<CardRow>) => saveCards((previous) => (previous[tid] ? { ...previous, [tid]: { ...previous[tid], ...patch } } : previous));

  // ---------- Công suất ----------

  /** Hạ công suất trước khi quét/ghi để chỉ thấy thẻ đặt sát máy. Ghi nhớ mức cũ để trả lại. */
  const applyPower = async (): Promise<boolean> => {
    const before = statusRef.current.settings?.power ?? null;
    if (before === power) return true;
    if (originalPowerRef.current === null && before !== null) originalPowerRef.current = before;
    const result = await window.uhf.applySettings({ power });
    if (result.error) {
      setError(`Không đặt được công suất ${power} dBm: ${result.error}`);
      return false;
    }
    for (let i = 0; i < 30 && statusRef.current.settings?.power !== power; i++) await sleep(100);
    return true;
  };

  const restorePower = async () => {
    const original = originalPowerRef.current;
    if (original === null || statusRef.current.state !== "app_ready") return;
    originalPowerRef.current = null;
    if (statusRef.current.settings?.power !== original) await window.uhf.applySettings({ power: original });
  };

  // Rời trang khi đang rảnh thì trả công suất cũ.
  useEffect(() => {
    if (!active && mode === "idle") void restorePower();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode]);

  // ---------- Bước 1: quét TID ----------

  const startScan = async (next: "collect" | "verify") => {
    setError(null);
    setInfo(null);
    if (!(await applyPower())) return;
    const from = Date.now();
    if (next === "collect") collectFromRef.current = from;
    else setVerifyFrom(from);
    const result = await window.uhf.scan(true, false, true);
    if (result.error) {
      setError(result.error);
      return;
    }
    setMode(next);
  };

  const stopScan = async () => {
    await window.uhf.scan(false);
    setMode("idle");
  };

  // Gom TID của các thẻ đọc được trong lượt quét.
  useEffect(() => {
    if (mode !== "collect") return;
    const fresh = tags.filter((tag) => tag.tid && tag.lastSeen >= collectFromRef.current).map((tag) => tag.tid.toUpperCase());
    setCollected((previous) => {
      const seen = new Set(previous);
      const added = fresh.filter((tid) => !seen.has(tid));
      return added.length ? [...previous, ...added] : previous;
    });
  }, [tags, mode]);

  const newTids = useMemo(() => collected.filter((tid) => !cards[tid]), [collected, cards]);

  // ---------- Bước 2: mint ----------

  const mint = async () => {
    setError(null);
    setInfo(null);
    if (!type) {
      setError("Chọn loại thẻ trước.");
      return;
    }
    setMinting(true);
    const result = await window.uhf.mint({ type, tids: newTids });
    setMinting(false);
    if (!result.data) {
      setError(result.error);
      return;
    }
    const now = Date.now();
    saveCards((previous) => {
      const next = { ...previous };
      for (const card of result.data.cards) {
        next[card.tid] = { ...card, type, mintedAt: now, uhf: "pending", nfc: withNfc ? "pending" : "skipped" };
      }
      return next;
    });
    setInfo(`${result.data.recovered ? "Lấy lại" : "Mint"} ${result.data.cards.length} thẻ${result.data.batchId ? ` (lô ${result.data.batchId})` : ""}.`);
  };

  // ---------- Bước 3: ghi UHF rồi NFC ----------

  const writeNfc = async (card: CardRow) => {
    patchCard(card.tid, { nfc: "running", error: undefined });
    setCurrent({ tid: card.tid, text: "Chạm thẻ vào NFC của máy quét để ghi cardId…" });
    const response = await window.uhf.nfcWrite(card.cardId);
    const result = response.result;
    if (result?.ok) {
      patchCard(card.tid, { nfc: "done", uid: result.uid });
      return true;
    }
    const reason = response.error ?? NFC_ERRORS[result?.error ?? ""] ?? result?.message ?? result?.error ?? "lỗi";
    patchCard(card.tid, { nfc: "error", error: `NFC: ${reason}` });
    return false;
  };

  const writeOne = async (card: CardRow) => {
    if (card.uhf !== "done") {
      patchCard(card.tid, { uhf: "running", error: undefined });
      try {
        await processTag(card.tid, card.epc, (step: Step) => setCurrent({ tid: card.tid, text: STEP_TEXT[step] }));
        patchCard(card.tid, { uhf: "done" });
      } catch (failure) {
        const message = failure instanceof StepError ? `${STEP_TEXT[failure.step]}: ${failure.message}` : String(failure);
        patchCard(card.tid, { uhf: "error", error: `UHF: ${message}` });
        return;
      }
    }
    if (withNfc && card.nfc !== "done") await writeNfc({ ...card, uhf: "done" });
  };

  const writeAll = async (only?: string) => {
    setError(null);
    setInfo(null);
    if (scanning) await stopScan();
    if (!(await applyPower())) return;
    stopRef.current = false;
    setMode("write");
    const queue = Object.values(cards)
      .filter((card) => (only ? card.tid === only : card.uhf !== "done" || (withNfc && card.nfc !== "done")))
      .sort((a, b) => a.mintedAt - b.mintedAt);
    for (const card of queue) {
      if (stopRef.current) break;
      await writeOne(card);
    }
    setCurrent(null);
    setMode("idle");
  };

  const stopWrite = () => {
    stopRef.current = true;
    void window.uhf.nfcCancel();
  };

  // ---------- Kiểm tra ----------

  const verifyRows = useMemo(() => {
    if (mode !== "verify" && verifyFrom === 0) return [];
    return tags
      .filter((tag) => tag.lastSeen >= verifyFrom && tag.tid)
      .map((tag) => {
        const card = cards[tag.tid.toUpperCase()];
        const epc = tag.epc.toUpperCase();
        const result: { tone: Tone; text: string } = !card
          ? { tone: "warn", text: "Không có trong danh sách mint" }
          : card.epc === epc
            ? { tone: "success", text: "EPC khớp" }
            : { tone: "error", text: "EPC sai" };
        return { tag, card, result };
      })
      .sort((a, b) => b.tag.lastSeen - a.tag.lastSeen);
  }, [tags, cards, mode, verifyFrom]);

  const rows = useMemo(() => Object.values(cards).sort((a, b) => b.mintedAt - a.mintedAt), [cards]);
  const remaining = rows.filter((card) => card.uhf !== "done" || (withNfc && card.nfc !== "done")).length;
  const busy = mode !== "idle" || minting;

  const clearDone = () => saveCards((previous) => Object.fromEntries(Object.entries(previous).filter(([, card]) => !(card.uhf === "done" && (card.nfc === "done" || card.nfc === "skipped")))));

  if (available === false) {
    return (
      <>
        <PageHeader title="Mint thẻ" description="Quét TID, BE sinh EPC + cardId, ghi vào chip UHF và NFC." />
        <Alert severity="warning">
          Chưa cấu hình BE mint. Thêm FAST_TRACK_API_URL (vd. https://api.example.com) và FAST_TRACK_ADMIN_JWT (tài khoản SUPER_ADMIN hoặc
          SYSTEM) vào .env của agent, rồi đóng gói lại app.
        </Alert>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Mint thẻ"
        description="Hạ công suất, quét TID lô thẻ trắng, BE sinh EPC + cardId, ghi EPC vào chip UHF và cardId vào chip NFC."
        actions={
          <Stack direction="row" spacing={1}>
            {readerPower !== null && <Badge tone={readerPower === power ? "success" : "neutral"}>Đầu đọc {readerPower} dBm</Badge>}
          </Stack>
        }
      />
      <Stack spacing={2}>
        {!ready && <Alert severity="info">Chưa kết nối app UHF trên máy quét. Kết nối ở tab đầu tiên.</Alert>}
        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {info && (
          <Alert severity="success" onClose={() => setInfo(null)}>
            {info}
          </Alert>
        )}

        <Panel title="Cài đặt">
          <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
            <TextField select size="small" label="Loại thẻ" value={type} onChange={(event) => setType(event.target.value)} disabled={busy} sx={{ minWidth: 220 }}>
              {types.length === 0 && <MenuItem value={type || ""}>{type || "—"}</MenuItem>}
              {types.map((item) => (
                <MenuItem key={item.id} value={item.id}>
                  {item.name} ({item.id})
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Công suất khi mint"
              value={power}
              onChange={(event) => setPower(Number(event.target.value))}
              disabled={busy}
              helperText="Thấp để chỉ đọc thẻ đặt sát máy"
              sx={{ width: 190 }}
            >
              {POWERS.map((value) => (
                <MenuItem key={value} value={value}>
                  {value} dBm
                </MenuItem>
              ))}
            </TextField>
            <FormControlLabel
              control={<Checkbox checked={withNfc} disabled={busy} onChange={(event) => setWithNfc(event.target.checked)} />}
              label="Ghi cardId vào chip NFC (chạm thẻ vào máy quét)"
            />
            <Box sx={{ flex: 1 }} />
            <Button variant="text" onClick={() => void reloadTypes()} disabled={busy}>
              Tải lại loại thẻ
            </Button>
          </Stack>
        </Panel>

        <Panel
          title={`1. Quét TID (${collected.length} thẻ, ${newTids.length} chưa mint)`}
          actions={
            <Stack direction="row" spacing={1}>
              {mode === "collect" ? (
                <Button variant="contained" color="error" startIcon={<StopIcon />} onClick={() => void stopScan()}>
                  Dừng
                </Button>
              ) : (
                <Button variant="contained" startIcon={<PlayArrowIcon />} disabled={!ready || busy} onClick={() => void startScan("collect")}>
                  Quét TID
                </Button>
              )}
              <Button variant="outlined" disabled={busy || collected.length === 0} onClick={() => setCollected([])}>
                Xoá danh sách
              </Button>
              <Button variant="contained" disabled={busy || newTids.length === 0 || !type} loading={minting} onClick={() => void mint()}>
                Mint {newTids.length} thẻ
              </Button>
            </Stack>
          }
        >
          {collected.length === 0 ? (
            <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>
              Đặt thẻ trắng sát máy quét rồi bấm Quét TID. Công suất được hạ xuống {power} dBm để không đọc nhầm thẻ ở xa.
            </Typography>
          ) : (
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              {collected.map((tid) => (
                <Badge key={tid} tone={cards[tid] ? "neutral" : "accent"}>
                  <Box component="span" sx={{ ...mono, fontSize: 12 }}>
                    {tid}
                  </Box>
                  {cards[tid] ? " · đã mint" : ""}
                </Badge>
              ))}
            </Stack>
          )}
        </Panel>

        <Panel
          title={`2. Ghi thẻ (${rows.length} thẻ, còn ${remaining})`}
          actions={
            <Stack direction="row" spacing={1}>
              {mode === "write" ? (
                <Button variant="contained" color="error" startIcon={<StopIcon />} onClick={stopWrite}>
                  Dừng
                </Button>
              ) : (
                <Button variant="contained" startIcon={withNfc ? <NfcIcon /> : <PlayArrowIcon />} disabled={!ready || busy || remaining === 0} onClick={() => void writeAll()}>
                  Ghi {remaining} thẻ
                </Button>
              )}
              <Button variant="outlined" disabled={busy || rows.length === remaining} onClick={clearDone}>
                Ẩn thẻ đã xong
              </Button>
            </Stack>
          }
        >
          <Stack spacing={1.5}>
            {current && (
              <Alert severity="info" icon={<NfcIcon />}>
                <Box component="span" sx={{ ...mono, fontSize: 12.5 }}>
                  {current.tid}
                </Box>
                : {current.text}
              </Alert>
            )}
            <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>
              Mỗi thẻ: ghi EPC vào chip UHF theo TID, ghi Kill/Access 87654321 và khoá Reserved
              {withNfc ? ", rồi máy quét chờ chạm thẻ để ghi cardId vào chip NFC (tối đa 60 giây)" : ""}. Giữ một thẻ trong vùng đọc mỗi lần.
            </Typography>
            {rows.length > 0 && (
              <TableContainer sx={{ maxHeight: 420, mx: -1 }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell>TID</TableCell>
                      <TableCell>EPC</TableCell>
                      <TableCell>cardId</TableCell>
                      <TableCell>UHF</TableCell>
                      <TableCell>NFC</TableCell>
                      <TableCell />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((card) => (
                      <TableRow key={card.tid}>
                        <TableCell sx={cellMono}>{card.tid}</TableCell>
                        <TableCell sx={cellMono}>{card.epc}</TableCell>
                        <TableCell sx={cellMono}>{card.cardId}</TableCell>
                        <TableCell>
                          <PhaseBadge phase={card.uhf} label={current?.tid === card.tid ? current.text : undefined} />
                        </TableCell>
                        <TableCell>
                          <PhaseBadge phase={card.nfc} label="Chờ chạm" />
                          {card.uid && (
                            <Typography sx={{ ...mono, fontSize: 11, color: "var(--hui-faint)" }}>UID {card.uid}</Typography>
                          )}
                        </TableCell>
                        <TableCell sx={{ maxWidth: 260 }}>
                          {card.error && <Typography sx={{ fontSize: 12, color: "var(--hui-error)" }}>{card.error}</Typography>}
                          {(card.uhf === "error" || card.nfc === "error") && (
                            <Button size="small" disabled={busy || !ready} onClick={() => void writeAll(card.tid)}>
                              Ghi lại
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Stack>
        </Panel>

        <Panel
          title="3. Kiểm tra"
          actions={
            mode === "verify" ? (
              <Button variant="contained" color="error" startIcon={<StopIcon />} onClick={() => void stopScan()}>
                Dừng
              </Button>
            ) : (
              <Button variant="contained" startIcon={<PlayArrowIcon />} disabled={!ready || busy} onClick={() => void startScan("verify")}>
                Quét kiểm tra
              </Button>
            )
          }
        >
          {verifyRows.length === 0 ? (
            <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>
              Quét lại thẻ đã ghi ở {power} dBm: so EPC đọc được trên chip với EPC BE đã trả cho TID đó.
            </Typography>
          ) : (
            <Stack spacing={1}>
              <Stack direction="row" spacing={1}>
                <Badge tone="success">{verifyRows.filter((row) => row.result.tone === "success").length} khớp</Badge>
                <Badge tone="error">{verifyRows.filter((row) => row.result.tone === "error").length} sai</Badge>
                <Badge tone="warn">{verifyRows.filter((row) => row.result.tone === "warn").length} lạ</Badge>
              </Stack>
              <TableContainer sx={{ maxHeight: 360, mx: -1 }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell>Kết quả</TableCell>
                      <TableCell>TID</TableCell>
                      <TableCell>EPC trên chip</TableCell>
                      <TableCell>EPC từ BE</TableCell>
                      <TableCell>NFC</TableCell>
                      <TableCell align="right">RSSI</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {verifyRows.map(({ tag, card, result }) => (
                      <TableRow key={tag.tid}>
                        <TableCell>
                          <Badge tone={result.tone}>{result.text}</Badge>
                        </TableCell>
                        <TableCell sx={cellMono}>{tag.tid}</TableCell>
                        <TableCell sx={cellMono}>{tag.epc}</TableCell>
                        <TableCell sx={cellMono}>{card?.epc ?? "—"}</TableCell>
                        <TableCell>{card ? <PhaseBadge phase={card.nfc} /> : "—"}</TableCell>
                        <TableCell align="right">{tag.rssi ?? ""}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Stack>
          )}
        </Panel>
      </Stack>
    </>
  );
}
