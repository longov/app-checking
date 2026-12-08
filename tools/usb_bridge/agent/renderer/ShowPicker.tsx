import { useEffect, useState, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CloseIcon from "@mui/icons-material/Close";
import EventIcon from "@mui/icons-material/Event";
import PlaceIcon from "@mui/icons-material/Place";
import RefreshIcon from "@mui/icons-material/Refresh";
import type { ShowDetail, ShowSession, ShowSummary } from "./bridge.js";
import { mono } from "./theme.js";
import { Badge, type Tone } from "./ui.js";

/** Phiên đã chọn: id là eventId gửi lên Concery, phần còn lại để hiện lại trên panel. */
export interface PickedEvent {
  sessionId: string;
  showId: string;
  title: string;
  sessionName: string;
  startsAt: string;
  endsAt: string | null;
  venueName: string;
  city: string;
  posterUrl: string | null;
}

const SALE: Record<string, { label: string; tone: Tone }> = {
  onSale: { label: "Đang bán", tone: "success" },
  presale: { label: "Mở bán sớm", tone: "accent" },
  upcoming: { label: "Sắp mở bán", tone: "info" },
  soldOut: { label: "Hết vé", tone: "error" },
  ended: { label: "Đã kết thúc", tone: "neutral" },
  closed: { label: "Ngừng bán", tone: "neutral" },
};

function SaleBadge({ status }: { status: string }) {
  if (!status) return null;
  const sale = SALE[status] ?? { label: status, tone: "neutral" as Tone };
  return <Badge tone={sale.tone}>{sale.label}</Badge>;
}

const dateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
    : "—";
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false }) : "");
const price = (value: number | null) => (value === null ? null : value === 0 ? "Miễn phí" : `Từ ${value.toLocaleString("vi-VN")} ₫`);

/** Ảnh tỷ lệ cố định; chưa có ảnh hoặc lỗi tải thì hiện nền trơn. */
function Cover({ src, ratio, alt, radius = 10 }: { src: string | null; ratio: string; alt: string; radius?: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <Box sx={{ aspectRatio: ratio, width: "100%", borderRadius: `${radius}px`, overflow: "hidden", bgcolor: "var(--hui-soft)", flexShrink: 0 }}>
      {src && !failed ? (
        <Box component="img" src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : (
        <Stack sx={{ height: "100%", alignItems: "center", justifyContent: "center", color: "var(--hui-faint)" }}>
          <EventIcon />
        </Stack>
      )}
    </Box>
  );
}

function Line({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "flex-start", color: "var(--hui-muted)", fontSize: 13, lineHeight: 1.5, "& svg": { fontSize: 16, mt: "2px" } }}>
      {icon}
      <span>{children}</span>
    </Stack>
  );
}

// ---------- Danh sách ----------

function ShowCard({ show, onOpen }: { show: ShowSummary; onOpen: () => void }) {
  const next = show.nextSession;
  return (
    <Box
      component="button"
      type="button"
      onClick={onOpen}
      sx={{
        all: "unset",
        cursor: "pointer",
        display: "flex",
        flexDirection: "column",
        bgcolor: "var(--hui-surface)",
        border: "1px solid var(--hui-border)",
        borderRadius: "14px",
        overflow: "hidden",
        boxShadow: "var(--hui-panel-shadow)",
        transition: "border-color .15s, transform .15s",
        "&:hover": { borderColor: "var(--hui-accent)", transform: "translateY(-2px)" },
        "&:focus-visible": { outline: "2px solid var(--hui-focus-ring)" },
      }}
    >
      <Box sx={{ position: "relative" }}>
        <Cover src={show.heroUrl ?? show.posterUrl} ratio="16 / 9" alt={show.title} radius={0} />
        <Box sx={{ position: "absolute", left: 12, bottom: -28, width: 64, border: "3px solid var(--hui-surface)", borderRadius: "10px", overflow: "hidden", bgcolor: "var(--hui-surface)" }}>
          <Cover src={show.posterUrl} ratio="3 / 4" alt="" radius={7} />
        </Box>
        <Box sx={{ position: "absolute", top: 10, right: 10 }}>
          <SaleBadge status={show.saleStatus} />
        </Box>
      </Box>
      <Stack spacing={0.75} sx={{ p: 1.5, pt: 1, pl: "88px", minHeight: 44 }}>
        <Typography sx={{ fontWeight: 600, fontSize: 15, lineHeight: 1.35 }}>{show.title}</Typography>
        {show.subtitle && <Typography sx={{ fontSize: 13, color: "var(--hui-muted)" }}>{show.subtitle}</Typography>}
      </Stack>
      <Stack spacing={0.5} sx={{ px: 1.5, pb: 1.5 }}>
        <Line icon={<EventIcon />}>
          {dateTime(next?.startsAt ?? show.firstStartsAt)}
          {show.lastStartsAt && show.firstStartsAt && show.lastStartsAt !== show.firstStartsAt && ` → ${dateTime(show.lastStartsAt)}`}
        </Line>
        {next && (
          <Line icon={<PlaceIcon />}>
            {[next.venueName, next.city].filter(Boolean).join(", ")}
          </Line>
        )}
        {price(show.minPrice) && <Typography sx={{ fontSize: 13, fontWeight: 600, color: "var(--hui-accent)", pt: 0.5 }}>{price(show.minPrice)}</Typography>}
      </Stack>
    </Box>
  );
}

// ---------- Chi tiết ----------

function SessionRow({ session, selected, onPick }: { session: ShowSession; selected: boolean; onPick: () => void }) {
  return (
    <Stack
      direction="row"
      spacing={2}
      sx={{
        alignItems: "center",
        p: 1.5,
        borderRadius: "10px",
        border: "1px solid",
        borderColor: selected ? "var(--hui-accent)" : "var(--hui-border)",
        bgcolor: selected ? "var(--hui-accent-soft)" : "var(--hui-surface)",
      }}
    >
      <Stack sx={{ alignItems: "center", minWidth: 56, color: "var(--hui-accent)" }}>
        <Typography sx={{ fontSize: 22, fontWeight: 700, lineHeight: 1 }}>{new Date(session.startsAt).getDate()}</Typography>
        <Typography sx={{ fontSize: 12, fontWeight: 600 }}>Th{new Date(session.startsAt).getMonth() + 1}</Typography>
      </Stack>
      <Stack spacing={0.5} sx={{ flex: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Typography sx={{ fontWeight: 600, fontSize: 14 }}>{session.name || "Phiên"}</Typography>
          <SaleBadge status={session.saleStatus} />
        </Stack>
        <Line icon={<EventIcon />}>
          {dateTime(session.startsAt)}
          {session.endsAt && ` – ${time(session.endsAt)}`}
        </Line>
        <Line icon={<PlaceIcon />}>{[session.venueName, session.addressLine, session.city].filter(Boolean).join(", ")}</Line>
        {(session.salesStartAt || session.salesEndAt) && (
          <Typography sx={{ fontSize: 12, color: "var(--hui-faint)" }}>
            Bán vé: {dateTime(session.salesStartAt)} → {dateTime(session.salesEndAt)}
          </Typography>
        )}
        <Typography sx={{ ...mono, fontSize: 12, color: "var(--hui-faint)", userSelect: "text" }}>{session.id}</Typography>
      </Stack>
      <Button variant={selected ? "outlined" : "contained"} startIcon={selected ? <CheckCircleIcon /> : undefined} onClick={onPick}>
        {selected ? "Đang dùng" : "Chọn phiên này"}
      </Button>
    </Stack>
  );
}

function ShowDetailView({ id, currentId, onPick }: { id: string; currentId: string; onPick: (show: ShowDetail, session: ShowSession) => void }) {
  const [show, setShow] = useState<ShowDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setShow(null);
    setError(null);
    void window.uhf.getShow(id).then((result) => {
      if (!alive) return;
      setShow(result.data);
      setError(result.error);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) return <Alert severity="error">{error}</Alert>;
  if (!show) return <Loading />;

  return (
    <Stack spacing={3} sx={{ maxWidth: 1080, mx: "auto", width: "100%" }}>
      <Box sx={{ position: "relative" }}>
        <Cover src={show.heroUrl ?? show.posterUrl} ratio="21 / 8" alt={show.title} radius={14} />
        <Box sx={{ position: "absolute", left: 24, bottom: -48, width: 132, border: "4px solid var(--hui-canvas)", borderRadius: "12px", overflow: "hidden", bgcolor: "var(--hui-canvas)", boxShadow: "var(--hui-popover-shadow)" }}>
          <Cover src={show.posterUrl} ratio="3 / 4" alt="" radius={8} />
        </Box>
      </Box>
      <Stack spacing={0.75} sx={{ pl: "176px", minHeight: 48 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <Typography sx={{ fontSize: 22, fontWeight: 700, lineHeight: 1.3 }}>{show.title}</Typography>
          <SaleBadge status={show.saleStatus} />
        </Stack>
        {show.subtitle && <Typography sx={{ color: "var(--hui-muted)" }}>{show.subtitle}</Typography>}
        {show.tags.length > 0 && (
          <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: "wrap" }}>
            {show.tags.map((tag) => (
              <Badge key={tag} tone="neutral">
                {tag}
              </Badge>
            ))}
          </Stack>
        )}
      </Stack>

      <Section title={`Chọn phiên (${show.sessions.length})`}>
        {show.sessions.length === 0 ? (
          <Alert severity="warning">Sự kiện chưa có phiên nào.</Alert>
        ) : (
          <Stack spacing={1}>
            {show.sessions.map((session) => (
              <SessionRow key={session.id} session={session} selected={session.id === currentId} onPick={() => onPick(show, session)} />
            ))}
          </Stack>
        )}
      </Section>

      {show.organizers.length > 0 && (
        <Section title="Ban tổ chức">
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 1.5 }}>
            {show.organizers.map((org) => (
              <Stack key={org.id} direction="row" spacing={1.5} sx={{ p: 1.5, border: "1px solid var(--hui-border)", borderRadius: "10px", bgcolor: "var(--hui-surface)" }}>
                <Avatar src={org.avatarUrl ?? undefined} alt={org.name} sx={{ width: 44, height: 44 }}>
                  {org.name.slice(0, 1)}
                </Avatar>
                <Stack spacing={0.25} sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: 14 }}>{org.name}</Typography>
                  {org.description && <Typography sx={{ fontSize: 12.5, color: "var(--hui-muted)", lineHeight: 1.45 }}>{org.description}</Typography>}
                  {org.websiteUrl && <Typography sx={{ fontSize: 12, color: "var(--hui-faint)", overflowWrap: "anywhere", userSelect: "text" }}>{org.websiteUrl}</Typography>}
                </Stack>
              </Stack>
            ))}
          </Box>
        </Section>
      )}

      {show.gallery.length > 0 && (
        <Section title="Hình ảnh">
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 1 }}>
            {show.gallery.map((url) => (
              <Box key={url} component="button" type="button" onClick={() => setZoom(url)} sx={{ all: "unset", cursor: "zoom-in", "&:focus-visible": { outline: "2px solid var(--hui-focus-ring)" } }}>
                <Cover src={url} ratio="4 / 3" alt="" radius={8} />
              </Box>
            ))}
          </Box>
        </Section>
      )}

      {show.description && (
        <Section title="Giới thiệu">
          <Typography sx={{ whiteSpace: "pre-line", fontSize: 14, lineHeight: 1.65, color: "var(--hui-text)", userSelect: "text" }}>{show.description}</Typography>
        </Section>
      )}

      <Dialog open={zoom !== null} onClose={() => setZoom(null)} maxWidth="lg">
        {zoom && <Box component="img" src={zoom} alt="" onClick={() => setZoom(null)} sx={{ display: "block", maxWidth: "100%", maxHeight: "85vh", cursor: "zoom-out" }} />}
      </Dialog>
    </Stack>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack spacing={1.25}>
      <Typography sx={{ fontSize: 13, fontWeight: 600, color: "var(--hui-muted)", textTransform: "uppercase", letterSpacing: ".04em" }}>{title}</Typography>
      {children}
    </Stack>
  );
}

function Loading() {
  return (
    <Stack sx={{ alignItems: "center", py: 8 }}>
      <CircularProgress size={28} />
    </Stack>
  );
}

// ---------- Khung chọn ----------

/** Màn hình toàn cửa sổ chọn sự kiện rồi chọn phiên; phiên chọn được trả về qua onPick. */
export function ShowPicker({ open, currentId, onClose, onPick }: { open: boolean; currentId: string; onClose: () => void; onPick: (event: PickedEvent) => void }) {
  const [shows, setShows] = useState<ShowSummary[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = async (cursor?: string) => {
    setError(null);
    if (cursor) setLoadingMore(true);
    else setShows(null);
    const result = await window.uhf.listShows(cursor);
    setLoadingMore(false);
    if (!result.data) {
      setError(result.error);
      if (!cursor) setShows([]);
      return;
    }
    setShows((prev) => (cursor && prev ? [...prev, ...result.data.shows] : result.data.shows));
    setNextCursor(result.data.nextCursor);
  };

  useEffect(() => {
    if (open && shows === null) void load();
    if (!open) setOpenId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (show: ShowDetail, session: ShowSession) => {
    onPick({
      sessionId: session.id,
      showId: show.id,
      title: show.title,
      sessionName: session.name,
      startsAt: session.startsAt,
      endsAt: session.endsAt,
      venueName: session.venueName,
      city: session.city,
      posterUrl: show.posterUrl,
    });
    onClose();
  };

  return (
    <Dialog fullScreen open={open} onClose={onClose} slotProps={{ paper: { sx: { bgcolor: "var(--hui-canvas)" } } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", px: 2, py: 1.25, borderBottom: "1px solid var(--hui-border)", bgcolor: "var(--hui-surface)" }}>
        {openId ? (
          <IconButton aria-label="Quay lại danh sách" onClick={() => setOpenId(null)}>
            <ArrowBackIcon />
          </IconButton>
        ) : null}
        <Typography sx={{ flex: 1, fontWeight: 600, fontSize: 16 }}>{openId ? "Chi tiết sự kiện" : "Chọn sự kiện"}</Typography>
        {!openId && (
          <IconButton aria-label="Tải lại" onClick={() => void load()}>
            <RefreshIcon />
          </IconButton>
        )}
        <IconButton aria-label="Đóng" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Stack>
      <Box sx={{ flex: 1, overflow: "auto", p: 3 }}>
        {openId ? (
          <ShowDetailView id={openId} currentId={currentId} onPick={pick} />
        ) : (
          <Stack spacing={2} sx={{ maxWidth: 1200, mx: "auto" }}>
            {error && <Alert severity="error" action={<Button onClick={() => void load()}>Thử lại</Button>}>{error}</Alert>}
            {shows === null ? (
              <Loading />
            ) : shows.length === 0 && !error ? (
              <Alert severity="info">Chưa có sự kiện nào.</Alert>
            ) : (
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 2.5, rowGap: 3 }}>
                {shows.map((show) => (
                  <ShowCard key={show.id} show={show} onOpen={() => setOpenId(show.id)} />
                ))}
              </Box>
            )}
            {nextCursor && (
              <Button variant="outlined" loading={loadingMore} onClick={() => void load(nextCursor)} sx={{ alignSelf: "center" }}>
                Xem thêm
              </Button>
            )}
          </Stack>
        )}
      </Box>
    </Dialog>
  );
}

/** Thẻ nhỏ hiện sự kiện đang chọn trên panel Check-in. */
export function PickedEventCard({ event }: { event: PickedEvent }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", p: 1.25, border: "1px solid var(--hui-border)", borderRadius: "10px", bgcolor: "var(--hui-soft)" }}>
      <Box sx={{ width: 48 }}>
        <Cover src={event.posterUrl} ratio="3 / 4" alt="" radius={6} />
      </Box>
      <Stack spacing={0.25} sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
          {event.title}
          {event.sessionName && <Box component="span" sx={{ color: "var(--hui-muted)", fontWeight: 400 }}> · {event.sessionName}</Box>}
        </Typography>
        <Line icon={<EventIcon />}>
          {dateTime(event.startsAt)}
          {event.endsAt && ` – ${time(event.endsAt)}`}
          {" · "}
          {[event.venueName, event.city].filter(Boolean).join(", ")}
        </Line>
      </Stack>
    </Stack>
  );
}
