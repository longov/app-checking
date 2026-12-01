"use client";

import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Grow from "@mui/material/Grow";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import CircleIcon from "@mui/icons-material/Circle";
import LoginIcon from "@mui/icons-material/Login";
import LogoutIcon from "@mui/icons-material/Logout";
import SensorsIcon from "@mui/icons-material/Sensors";
import type { CheckInEvent } from "@/lib/protocol";
import { mono } from "@/theme";
import { Avatar } from "./Avatar";
import { StatusBadge } from "./StatusBadge";
import { Link, Page, Panel } from "./ui";
import { useAttendanceFeed } from "./useAttendanceFeed";

const clock = (at: number) => new Date(at).toLocaleTimeString("vi-VN", { hour12: false });
const date = (at: number) =>
  new Date(at).toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });

const STATUS = {
  checkin: { label: "Check-in", color: "success", icon: <LoginIcon /> },
  checkout: { label: "Check-out", color: "warning", icon: <LogoutIcon /> },
} as const;

function Field({ label, children, code = false }: { label: string; children: ReactNode; code?: boolean }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="dt">{label}</Typography>
      <Typography component="dd" sx={{ m: 0, fontWeight: 500, overflowWrap: "anywhere", ...(code ? mono : {}) }}>
        {children || <Box component="span" sx={{ color: "text.disabled" }}>—</Box>}
      </Typography>
    </Box>
  );
}

/** Thẻ lớn của người vừa quét, đủ thông tin hồ sơ. */
function LatestCard({ event }: { event: CheckInEvent }) {
  const status = STATUS[event.status];
  return (
    <Grow in key={event.id} timeout={400}>
      <Card component="section" aria-label="Lượt điểm danh mới nhất" sx={{ borderTop: 8, borderColor: `${status.color}.main` }}>
        <CardContent sx={{ p: { xs: 2, md: 4 } }}>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 2, sm: 4 }} sx={{ alignItems: { xs: "center", sm: "flex-start" } }}>
            <Avatar id={event.userId} name={event.name} version={event.avatarVersion} size={180} />
            <Box sx={{ minWidth: 0, flex: 1, textAlign: { xs: "center", sm: "left" } }}>
              <Chip
                icon={status.icon}
                label={status.label}
                color={status.color}
                sx={{ fontWeight: 700, fontSize: 16, height: 36, px: 1 }}
              />
              <Typography variant="h3" component="p" sx={{ fontWeight: 600, mt: 1.5, overflowWrap: "anywhere" }}>
                {event.name}
              </Typography>
              <Typography variant="h6" component="p" color="text.secondary" sx={mono}>
                ID #{event.userId}
                {event.employeeCode && ` · Mã NV ${event.employeeCode}`}
              </Typography>
              <Typography variant="h4" component="p" sx={{ mt: 1.5, ...mono }}>{clock(event.at)}</Typography>
              <Typography color="text.secondary" sx={{ textTransform: "capitalize" }}>{date(event.at)}</Typography>
            </Box>
          </Stack>
          <Box
            component="dl"
            sx={{
              display: "grid",
              gap: 2,
              mt: 3,
              mb: 0,
              pt: 3,
              borderTop: 1,
              borderColor: "divider",
              gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(3, minmax(0, 1fr))" },
            }}
          >
            <Field label="Mã nhân viên">{event.employeeCode}</Field>
            <Field label="Phòng ban">{event.department}</Field>
            <Field label="Chức danh">{event.title}</Field>
            <Field label="Điện thoại">{event.phone}</Field>
            <Field label="Email">{event.email}</Field>
            <Field label="Máy quét">{event.deviceName}</Field>
            <Field label="Mã thẻ (EPC)" code>{event.epc}</Field>
          </Box>
          <Box sx={{ mt: 2 }}>
            <Link href={`/users/${event.userId}`} variant="body2">Xem hồ sơ</Link>
          </Box>
        </CardContent>
      </Card>
    </Grow>
  );
}

function Waiting() {
  return (
    <Card component="section" aria-label="Chờ quét thẻ">
      <CardContent sx={{ py: 10, textAlign: "center" }}>
        <SensorsIcon color="primary" sx={{ fontSize: 72 }} />
        <Typography variant="h5" component="p" sx={{ mt: 2 }}>Đang chờ quét thẻ</Typography>
        <Typography color="text.secondary" sx={{ mt: 1 }}>
          Bấm Check-in hoặc Check-out trong app UHF Agent, người vừa quét sẽ hiện ở đây.
        </Typography>
      </CardContent>
    </Card>
  );
}

function RecentList({ events }: { events: CheckInEvent[] }) {
  return (
    <Panel title={`Lượt trước (${events.length})`} action={<Link href="/history" variant="body2">Xem lịch sử</Link>}>
      {events.length === 0 ? (
        <Typography variant="body2" color="text.secondary">Chưa có lượt nào khác.</Typography>
      ) : (
        <Stack component="ul" spacing={1.5} sx={{ m: 0, p: 0, listStyle: "none" }}>
          {events.map((event) => (
            <Stack component="li" key={event.id} direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
              <Avatar id={event.userId} name={event.name} version={event.avatarVersion} size={48} />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Link href={`/users/${event.userId}`} sx={{ display: "block", fontWeight: 500 }} noWrap>{event.name}</Link>
                <Typography variant="body2" color="text.secondary" sx={mono} noWrap>
                  ID #{event.userId}
                  {event.employeeCode && ` · ${event.employeeCode}`}
                </Typography>
                {event.department && (
                  <Typography variant="caption" color="text.secondary" noWrap component="div">{event.department}</Typography>
                )}
              </Box>
              <Stack spacing={0.5} sx={{ alignItems: "flex-end", flex: "none" }}>
                <StatusBadge status={event.status} />
                <Typography variant="body2" color="text.secondary" sx={mono}>{clock(event.at)}</Typography>
              </Stack>
            </Stack>
          ))}
        </Stack>
      )}
    </Panel>
  );
}

export function CheckInPage() {
  const { events, connected } = useAttendanceFeed();
  const [latest, ...rest] = events;

  return (
    <Page
      title="Điểm danh"
      extra={
        <Chip
          sx={{ ml: "auto" }}
          variant="outlined"
          size="small"
          icon={<CircleIcon sx={{ fontSize: 10 }} color={connected ? "success" : "error"} />}
          label={connected ? "Đang nhận lượt quét" : "Mất kết nối với server, đang thử lại"}
        />
      }
    >
      <Box sx={{ display: "grid", gap: 2, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 2fr) minmax(0, 1fr)" } }}>
        {latest ? <LatestCard event={latest} /> : <Waiting />}
        <RecentList events={rest} />
      </Box>
    </Page>
  );
}
