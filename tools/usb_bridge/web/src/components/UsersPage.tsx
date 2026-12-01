"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type MouseEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import { PROFILE_LIMITS, type UserRow, type UsersResponse } from "@/lib/protocol";
import { mono } from "@/theme";
import { dateTime, sendJson } from "./api";
import { Avatar } from "./Avatar";
import { ErrorNotice } from "./ErrorNotice";
import { StatusBadge } from "./StatusBadge";
import { Link, Page, Panel, useConfirm } from "./ui";
import { usePolling } from "./usePolling";

function Cards({ cards }: { cards: string[] }) {
  if (cards.length === 0) return <Typography variant="body2" color="text.secondary">Chưa có thẻ</Typography>;
  return (
    <Typography variant="body2" component="span">
      <Box component="span" sx={{ ...mono, fontSize: 12 }}>{cards[0]}</Box>
      {cards.length > 1 && <Box component="span" sx={{ color: "text.secondary" }}> và {cards.length - 1} thẻ khác</Box>}
    </Typography>
  );
}

function UserItem({ user, onDelete }: { user: UserRow; onDelete: (user: UserRow) => void }) {
  const router = useRouter();
  const profile = `/users/${user.id}`;

  const remove = (event: MouseEvent) => {
    // Không để cú bấm Xoá mở luôn trang hồ sơ.
    event.stopPropagation();
    onDelete(user);
  };

  // Bấm vào bất kỳ đâu trên dòng để mở hồ sơ; tên vẫn là link để dùng được bằng bàn phím.
  return (
    <TableRow hover sx={{ cursor: "pointer" }} onClick={() => router.push(profile)}>
      <TableCell align="right" sx={{ ...mono, fontSize: 12 }}>#{user.id}</TableCell>
      <TableCell>
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
          <Avatar id={user.id} name={user.name} version={user.avatarVersion} />
          <Link href={profile} onClick={(event) => event.stopPropagation()} sx={{ fontWeight: 500 }}>{user.name}</Link>
        </Stack>
      </TableCell>
      <TableCell>{user.department || "–"}</TableCell>
      <TableCell><Cards cards={user.cards} /></TableCell>
      <TableCell>{user.status ? <StatusBadge status={user.status} /> : "Chưa điểm danh"}</TableCell>
      <TableCell>{user.statusAt ? dateTime(user.statusAt) : "–"}</TableCell>
      <TableCell align="right">
        <Tooltip title="Xoá người dùng">
          <IconButton size="small" color="error" aria-label={`Xoá ${user.name}`} onClick={remove}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </TableCell>
    </TableRow>
  );
}

export function UsersPage() {
  const { data, failed, refresh } = usePolling<UsersResponse>("/api/users");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ id: number; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [dialog, confirm] = useConfirm();

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const result = await sendJson<{ id: number }>("POST", "/api/users", { name });
    setSaving(false);
    setError(result.error ?? "");
    if (result.error !== null) return;
    setCreated({ id: result.data.id, name: name.trim() });
    setName("");
    void refresh();
  };

  const remove = async (user: UserRow) => {
    const cards = user.cards.length > 0 ? ` ${user.cards.length} thẻ của người này sẽ được gỡ để giao cho người khác.` : "";
    const ok = await confirm({
      title: `Xoá ${user.name} (#${user.id})?`,
      text: `Lịch sử điểm danh vẫn được giữ.${cards}`,
    });
    if (!ok) return;
    const { error } = await sendJson("DELETE", `/api/users/${user.id}`);
    setError(error ?? "");
    if (!error) void refresh();
  };

  const users = data?.users ?? [];

  return (
    <Page title="Người dùng">
      <ErrorNotice failed={failed} />

      <Panel title="Tạo người dùng">
        <Stack component="form" onSubmit={create} direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "flex-start" } }}>
          <TextField
            label="Họ tên"
            value={name}
            required
            fullWidth
            placeholder="Nguyễn Văn B"
            helperText="ID được tạo ngẫu nhiên. Thêm thẻ và thông tin khác trong trang hồ sơ."
            onChange={(event) => setName(event.target.value)}
            slotProps={{ htmlInput: { maxLength: PROFILE_LIMITS.name } }}
          />
          <Button type="submit" variant="contained" size="large" startIcon={<AddIcon />} disabled={saving || name.trim() === ""} sx={{ height: 56, flex: "none" }}>
            Tạo
          </Button>
        </Stack>
        {created && !error && (
          <Alert severity="success" sx={{ mt: 2 }} role="status">
            Đã tạo {created.name} (#{created.id}). <Link href={`/users/${created.id}`} underline="always">Mở hồ sơ để thêm thẻ</Link>
          </Alert>
        )}
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </Panel>

      <Panel title={`Danh sách (${users.length})`}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell align="right">ID</TableCell>
                <TableCell>Họ tên</TableCell>
                <TableCell>Phòng ban</TableCell>
                <TableCell>Thẻ</TableCell>
                <TableCell>Trạng thái</TableCell>
                <TableCell>Lần cuối</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {users.map((user) => <UserItem key={user.id} user={user} onDelete={remove} />)}
            </TableBody>
          </Table>
        </TableContainer>
        {data && users.length === 0 && <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>Chưa có người dùng nào</Typography>}
      </Panel>
      {dialog}
    </Page>
  );
}
