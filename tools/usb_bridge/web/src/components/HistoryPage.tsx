"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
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
import type { HistoryResponse } from "@/lib/protocol";
import { mono } from "@/theme";
import { dateTime } from "./api";
import { ErrorNotice } from "./ErrorNotice";
import { StatusBadge } from "./StatusBadge";
import { Link, Page, Panel } from "./ui";
import { usePolling } from "./usePolling";

const PAGE_SIZE = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Đổi ngày trên bộ chọn thành mốc giờ địa phương. */
const startOfDay = (date: string) => new Date(`${date}T00:00:00`).getTime();

const filterWidth = { minWidth: 180, flex: { xs: "1 1 100%", sm: "0 1 auto" } };

export function HistoryPage() {
  const [person, setPerson] = useState<HistoryResponse["people"][number] | null>(null);
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const query = new URLSearchParams({ limit: String(limit) });
  if (person) query.set("user", String(person.userId));
  if (status) query.set("status", status);
  if (from) query.set("from", String(startOfDay(from)));
  if (to) query.set("to", String(startOfDay(to) + DAY_MS));

  const { data, failed } = usePolling<HistoryResponse>(`/api/attendance?${query}`);
  const records = data?.records ?? [];
  const people = data?.people ?? [];
  const filtered = Boolean(person || status || from || to);
  const personIndex = person ? people.findIndex(({ userId, name }) => userId === person.userId && name === person.name) : -1;

  const reset = () => {
    setPerson(null);
    setStatus("");
    setFrom("");
    setTo("");
    setLimit(PAGE_SIZE);
  };

  return (
    <Page title="Lịch sử điểm danh">
      <ErrorNotice failed={failed} />

      <Panel title="Bộ lọc">
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
          <TextField
            select
            label="Người dùng"
            value={personIndex >= 0 ? String(personIndex) : ""}
            onChange={(event) => setPerson(event.target.value === "" ? null : people[Number(event.target.value)] ?? null)}
            sx={{ ...filterWidth, minWidth: 240 }}
            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          >
            <MenuItem value="">Tất cả</MenuItem>
            {people.map(({ userId, name }, index) => (
              <MenuItem key={`${userId}-${name}`} value={String(index)}>{`${name} (#${userId})`}</MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Trạng thái"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            sx={filterWidth}
            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          >
            <MenuItem value="">Tất cả</MenuItem>
            <MenuItem value="checkin">Check-in</MenuItem>
            <MenuItem value="checkout">Check-out</MenuItem>
          </TextField>
          <TextField type="date" label="Từ ngày" value={from} onChange={(event) => setFrom(event.target.value)} sx={filterWidth} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField type="date" label="Đến ngày" value={to} onChange={(event) => setTo(event.target.value)} sx={filterWidth} slotProps={{ inputLabel: { shrink: true } }} />
          {filtered && <Button onClick={reset}>Xoá lọc</Button>}
        </Stack>
      </Panel>

      <Panel title={data ? `${data.total} lượt` : "Đang tải"} label="Các lượt điểm danh">
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Thời gian</TableCell>
                <TableCell>Họ tên</TableCell>
                <TableCell>EPC</TableCell>
                <TableCell>Máy quét</TableCell>
                <TableCell>Trạng thái</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {records.map((record) => (
                <TableRow key={record.id} hover>
                  <TableCell>{dateTime(record.at)}</TableCell>
                  <TableCell>{record.userId ? <Link href={`/users/${record.userId}`}>{record.name}</Link> : record.name}</TableCell>
                  <TableCell sx={{ ...mono, fontSize: 12 }}>{record.epc}</TableCell>
                  <TableCell>{record.device || "–"}</TableCell>
                  <TableCell><StatusBadge status={record.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        {data && records.length === 0 && (
          <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>
            {filtered ? "Không có lượt nào khớp bộ lọc" : "Chưa có lượt điểm danh nào"}
          </Typography>
        )}
        {data && data.total > records.length && (
          <Box sx={{ mt: 1.5, display: "flex", alignItems: "center", gap: 1.5 }}>
            <Typography variant="body2" color="text.secondary">Đang hiện {records.length} trên {data.total} lượt</Typography>
            <Button size="small" variant="outlined" onClick={() => setLimit(limit + PAGE_SIZE)}>Xem thêm</Button>
          </Box>
        )}
      </Panel>
    </Page>
  );
}
