"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Slide from "@mui/material/Slide";
import Snackbar from "@mui/material/Snackbar";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import LoginIcon from "@mui/icons-material/Login";
import LogoutIcon from "@mui/icons-material/Logout";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import type { CheckInEvent } from "@/lib/protocol";
import { mono } from "@/theme";
import { Avatar } from "./Avatar";
import { StatusBadge } from "./StatusBadge";
import { Link, Panel } from "./ui";

const POPUP_MS = 5000;

const clock = (at: number) => new Date(at).toLocaleTimeString("vi-VN", { hour12: false });

/** ID người dùng, kèm mã nhân viên nếu có. */
function PersonId({ event, variant = "body2" }: { event: CheckInEvent; variant?: "body1" | "body2" }) {
  return (
    <Typography variant={variant} color="text.secondary" sx={mono} noWrap>
      ID #{event.userId}
      {event.employeeCode && ` · Mã NV ${event.employeeCode}`}
    </Typography>
  );
}

/** Thẻ lớn hiện vài giây mỗi khi có người vừa check-in hoặc check-out. */
export function CheckInPopup({ event, onClose }: { event: CheckInEvent | null; onClose: () => void }) {
  // Giữ lượt cuối để nội dung không biến mất khi thẻ đang trượt ra.
  const [shown, setShown] = useState(event);
  useEffect(() => {
    if (event) setShown(event);
  }, [event]);
  if (!shown) return null;
  const checkin = shown.status === "checkin";

  return (
    <Snackbar
      key={shown.id}
      open={event !== null}
      autoHideDuration={POPUP_MS}
      onClose={(_event, reason) => reason !== "clickaway" && onClose()}
      anchorOrigin={{ vertical: "top", horizontal: "center" }}
      slots={{ transition: Slide }}
      slotProps={{ transition: { direction: "down" } as object }}
    >
      <Paper
        elevation={8}
        role="status"
        aria-live="polite"
        onClick={onClose}
        sx={{
          p: 3,
          minWidth: { xs: "calc(100vw - 32px)", sm: 420 },
          borderTop: 6,
          borderColor: checkin ? "success.main" : "warning.main",
          cursor: "pointer",
        }}
      >
        <Stack direction="row" spacing={2.5} sx={{ alignItems: "center" }}>
          <Avatar id={shown.userId} name={shown.name} version={shown.avatarVersion} size={96} />
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: checkin ? "success.main" : "warning.main" }}>
              {checkin ? <LoginIcon /> : <LogoutIcon />}
              <Typography variant="overline" sx={{ fontWeight: 700, lineHeight: 1.5 }}>
                {checkin ? "Check-in" : "Check-out"} · {clock(shown.at)}
              </Typography>
            </Stack>
            <Typography variant="h5" component="p" noWrap sx={{ fontWeight: 600 }}>{shown.name}</Typography>
            <PersonId event={shown} variant="body1" />
            <Typography variant="caption" color="text.secondary">{shown.deviceName}</Typography>
          </Box>
        </Stack>
      </Paper>
    </Snackbar>
  );
}

/** Danh sách lượt điểm danh gần đây, lượt mới nhất ở trên và lớn hơn. */
export function CheckInFeed({ events }: { events: CheckInEvent[] }) {
  const [first, ...rest] = events;

  return (
    <Panel
      title="Điểm danh gần đây"
      action={
        <Button size="small" href="/checkin" target="_blank" rel="noopener" endIcon={<OpenInNewIcon fontSize="small" />}>
          Mở màn hình điểm danh
        </Button>
      }
    >
      {!first ? (
        <Typography color="text.secondary">
          Chưa có lượt điểm danh nào. Bật điểm danh cho máy quét rồi quét thẻ đã gắn với người dùng.
        </Typography>
      ) : (
        <Stack spacing={2}>
          <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
            <Avatar id={first.userId} name={first.name} version={first.avatarVersion} size={72} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Link href={`/users/${first.userId}`} variant="h6" sx={{ display: "block" }} noWrap>{first.name}</Link>
              <PersonId event={first} />
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", mt: 0.5 }}>
                <StatusBadge status={first.status} />
                <Typography variant="body2" color="text.secondary">{clock(first.at)} · {first.deviceName}</Typography>
              </Stack>
            </Box>
          </Stack>
          {rest.length > 0 && (
            <Stack component="ul" spacing={1} sx={{ m: 0, p: 0, listStyle: "none", borderTop: 1, borderColor: "divider", pt: 2 }}>
              {rest.map((event) => (
                <Stack component="li" key={event.id} direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                  <Avatar id={event.userId} name={event.name} version={event.avatarVersion} size={36} />
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Link href={`/users/${event.userId}`} variant="body2" sx={{ display: "block", fontWeight: 500 }} noWrap>
                      {event.name}
                    </Link>
                    <PersonId event={event} />
                  </Box>
                  <StatusBadge status={event.status} />
                  <Typography variant="body2" color="text.secondary" sx={{ ...mono, flex: "none" }}>{clock(event.at)}</Typography>
                </Stack>
              ))}
            </Stack>
          )}
        </Stack>
      )}
    </Panel>
  );
}
