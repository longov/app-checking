import { keyframes } from "@emotion/react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import type { AttendanceStatus } from "@/lib/protocol";
import { mono } from "@/theme";
import { StatusBadge } from "./StatusBadge";
import { Link, Panel } from "./ui";
import type { SeenTag } from "./useMonitor";

// RSSI UHF thường nằm trong khoảng -80 đến -30 dBm.
const RSSI_FLOOR = -80;
const BAR_PX_PER_DB = 0.8;
const BAR_MIN_PX = 2;
const BAR_MAX_PX = 40;

const flash = keyframes`from { background-color: rgba(25, 118, 210, 0.18); }`;

interface Props {
  tags: SeenTag[];
  reads: number;
  rate: number;
  onClear: () => void;
}

const clock = (at: number) => new Date(at).toLocaleTimeString("vi-VN", { hour12: false });

function LastStatus({ status, at }: { status?: AttendanceStatus | null; at?: number | null }) {
  if (!status || !at) return "–";
  return <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}><StatusBadge status={status} /><span>{clock(at)}</span></Stack>;
}

function Rssi({ value }: { value?: number | null }) {
  if (value == null) return "–";
  const width = Math.max(BAR_MIN_PX, Math.min(BAR_MAX_PX, (value - RSSI_FLOOR) * BAR_PX_PER_DB));
  return (
    <>
      {value.toFixed(1)}
      <Box component="span" sx={{ display: "inline-block", height: 6, width, ml: 0.75, borderRadius: 3, bgcolor: "primary.main", verticalAlign: "middle" }} />
    </>
  );
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <Paper variant="outlined" sx={{ px: 1.5, py: 1, bgcolor: "action.hover", border: 0 }}>
      <Typography variant="h6" component="b" sx={{ display: "block", fontVariantNumeric: "tabular-nums" }}>{value}</Typography>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
    </Paper>
  );
}

export function TagTable({ tags, reads, rate, onClear }: Props) {
  return (
    <Panel title="Thẻ đọc được" action={<Button size="small" onClick={onClear}>Xoá màn hình</Button>}>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1, mb: 1.5 }}>
        <Stat value={tags.length} label="thẻ khác nhau" />
        <Stat value={reads} label="lượt đọc" />
        <Stat value={rate.toFixed(1)} label="lượt đọc/giây" />
      </Box>
      <TableContainer sx={{ height: 340 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>EPC</TableCell>
              <TableCell>Người dùng</TableCell>
              <TableCell align="right">RSSI (dBm)</TableCell>
              <TableCell align="right">Số lần</TableCell>
              <TableCell>Trạng thái</TableCell>
              <TableCell>Lần cuối</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {tags.map((tag) => (
              <TableRow key={tag.epc} hover>
                {/* Đổi key để chạy lại hiệu ứng nháy mỗi lần đọc được thẻ. */}
                <TableCell
                  key={tag.seen}
                  sx={{ ...mono, fontSize: 12, animation: `${flash} .35s ease-out`, "@media (prefers-reduced-motion: reduce)": { animation: "none" } }}
                >
                  {tag.epc}
                </TableCell>
                <TableCell>{tag.userId ? <Link href={`/users/${tag.userId}`}>{tag.name}</Link> : "–"}</TableCell>
                <TableCell align="right"><Rssi value={tag.rssi} /></TableCell>
                <TableCell align="right">{tag.count ?? "–"}</TableCell>
                <TableCell><LastStatus status={tag.status} at={tag.statusAt} /></TableCell>
                <TableCell>{tag.time ? tag.time.slice(11, 19) : "–"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {tags.length === 0 && <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>Chưa có thẻ nào</Typography>}
      </TableContainer>
    </Panel>
  );
}
