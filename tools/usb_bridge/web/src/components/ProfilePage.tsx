"use client";

import NextLink from "next/link";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Grid from "@mui/material/Grid";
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
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import PhotoCameraIcon from "@mui/icons-material/PhotoCamera";
import { squareImage } from "@/lib/image";
import { PROFILE_LIMITS, type CardRow, type ProfileFields, type UserDetailResponse } from "@/lib/protocol";
import { mono } from "@/theme";
import { dateTime, sendBlob, sendJson } from "./api";
import { Avatar } from "./Avatar";
import { ErrorNotice } from "./ErrorNotice";
import { StatusBadge } from "./StatusBadge";
import { Link, Page, Panel, useConfirm } from "./ui";
import { usePolling } from "./usePolling";

const clock = (at: number) => new Date(at).toLocaleTimeString("vi-VN", { hour12: false });

type Confirm = ReturnType<typeof useConfirm>[1];

const FIELDS: { key: keyof ProfileFields; label: string; type?: string; full?: boolean; placeholder?: string }[] = [
  { key: "name", label: "Họ tên", placeholder: "Nguyễn Văn A" },
  { key: "employeeCode", label: "Mã nhân viên", placeholder: "NV001" },
  { key: "department", label: "Phòng ban", placeholder: "Kho vận" },
  { key: "title", label: "Chức vụ", placeholder: "Nhân viên" },
  { key: "phone", label: "Điện thoại", type: "tel", placeholder: "0901 234 567" },
  { key: "email", label: "Email", type: "email", placeholder: "ten@congty.vn" },
  { key: "note", label: "Ghi chú", full: true },
];

const pickFields = (source: ProfileFields) =>
  Object.fromEntries(FIELDS.map(({ key }) => [key, source[key]])) as unknown as ProfileFields;

const trimFields = (source: ProfileFields) =>
  Object.fromEntries(FIELDS.map(({ key }) => [key, source[key].trim()])) as unknown as ProfileFields;

const sameFields = (a: ProfileFields, b: ProfileFields) => FIELDS.every(({ key }) => a[key].trim() === b[key].trim());

const BackLink = () => (
  <div>
    <Button component={NextLink} href="/users" startIcon={<ArrowBackIcon />} color="inherit" size="small">Người dùng</Button>
  </div>
);

function AvatarPicker({ id, name, version, confirm, onChange }: {
  id: number;
  name: string;
  version: number | null;
  confirm: Confirm;
  onChange: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    let blob: Blob;
    try {
      blob = await squareImage(file);
    } catch {
      setBusy(false);
      setError("Không đọc được ảnh này, hãy chọn ảnh JPEG hoặc PNG.");
      return;
    }
    const message = await sendBlob("PUT", `/api/users/${id}/avatar`, blob);
    setBusy(false);
    setError(message ?? "");
    if (!message) onChange();
  };

  const remove = async () => {
    if (!(await confirm({ title: "Xoá ảnh đại diện?" }))) return;
    const { error: message } = await sendJson("DELETE", `/api/users/${id}/avatar`);
    setError(message ?? "");
    if (!message) onChange();
  };

  return (
    <Stack direction="row" spacing={2.5} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
      <Avatar id={id} name={name} version={version} size={96} />
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
          <Button variant="contained" startIcon={<PhotoCameraIcon />} loading={busy} loadingPosition="start" onClick={() => input.current?.click()}>
            {busy ? "Đang tải ảnh" : version ? "Đổi ảnh" : "Tải ảnh lên"}
          </Button>
          {version !== null && (
            <Button color="error" variant="outlined" disabled={busy} onClick={remove}>Xoá ảnh</Button>
          )}
        </Stack>
        <Typography variant="body2" color="text.secondary">Ảnh được cắt vuông và thu nhỏ trước khi tải lên.</Typography>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/*" hidden onChange={upload} />
        {error && <Alert severity="error">{error}</Alert>}
      </Stack>
    </Stack>
  );
}

function CardsPanel({ userId, cards, unregistered, confirm, onChange }: {
  userId: number;
  cards: CardRow[];
  unregistered: string[];
  confirm: Confirm;
  onChange: () => void;
}) {
  const [epc, setEpc] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const { error } = await sendJson("POST", `/api/users/${userId}/cards`, { epc });
    setBusy(false);
    setError(error ?? "");
    if (error) return;
    setEpc("");
    onChange();
  };

  const remove = async (card: CardRow) => {
    const ok = await confirm({
      title: `Gỡ thẻ ${card.epc}?`,
      text: "Thẻ có thể giao cho người khác sau đó, lịch sử điểm danh vẫn giữ.",
      confirm: "Gỡ thẻ",
    });
    if (!ok) return;
    const { error } = await sendJson("DELETE", `/api/users/${userId}/cards/${encodeURIComponent(card.epc)}`);
    setError(error ?? "");
    if (!error) onChange();
  };

  return (
    <Panel title={`Thẻ RFID (${cards.length})`}>
      {cards.length > 0 ? (
        <TableContainer>
          <Table size="small">
            <TableHead><TableRow><TableCell>EPC</TableCell><TableCell>Ngày gán</TableCell><TableCell /></TableRow></TableHead>
            <TableBody>
              {cards.map((card) => (
                <TableRow key={card.epc} hover>
                  <TableCell sx={{ ...mono, fontSize: 13 }}>{card.epc}</TableCell>
                  <TableCell>{dateTime(card.assignedAt)}</TableCell>
                  <TableCell align="right">
                    <Tooltip title="Gỡ thẻ">
                      <IconButton size="small" color="error" aria-label={`Gỡ thẻ ${card.epc}`} onClick={() => remove(card)}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : (
        <Typography color="text.secondary">Người này chưa có thẻ nào nên chưa điểm danh được. Thêm thẻ bên dưới.</Typography>
      )}
      <Stack component="form" onSubmit={add} direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 2, alignItems: { sm: "flex-start" } }}>
        <TextField
          label="Thêm thẻ"
          value={epc}
          fullWidth
          placeholder="E200001A530100392090102F"
          onChange={(event) => setEpc(event.target.value)}
          slotProps={{ htmlInput: { spellCheck: false, style: mono } }}
        />
        <Button type="submit" variant="contained" size="large" startIcon={<AddIcon />} disabled={busy || epc.trim() === ""} sx={{ height: 56, flex: "none" }}>
          Thêm thẻ
        </Button>
      </Stack>
      {unregistered.length > 0 && (
        <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1.5, alignItems: "center", flexWrap: "wrap" }}>
          <Typography variant="body2" color="text.secondary">Thẻ vừa quét, chưa gắn với ai:</Typography>
          {unregistered.map((value) => (
            <Chip key={value} label={value} variant="outlined" size="small" onClick={() => setEpc(value)} sx={{ ...mono, borderStyle: "dashed" }} />
          ))}
        </Stack>
      )}
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
    </Panel>
  );
}

function ReadOnly({ label, value, monospace = false }: { label: string; value: string; monospace?: boolean }) {
  return (
    <TextField
      label={label}
      value={value}
      fullWidth
      variant="filled"
      slotProps={{ input: { readOnly: true, disableUnderline: true }, htmlInput: { style: monospace ? mono : undefined } }}
    />
  );
}

export function ProfilePage({ id }: { id: string }) {
  // Thẻ và điểm danh tự làm mới, còn form chỉ lấy dữ liệu một lần để không ghi đè lúc đang sửa.
  const { data, failed, status, refresh } = usePolling<UserDetailResponse>(`/api/users/${encodeURIComponent(id)}`);
  const [saved, setSaved] = useState<ProfileFields | null>(null);
  const [draft, setDraft] = useState<ProfileFields | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [dialog, confirm] = useConfirm();

  if (data && saved === null) {
    const fields = pickFields(data.profile);
    setSaved(fields);
    setDraft(fields);
  }

  const dirty = draft !== null && saved !== null && !sameFields(draft, saved);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft || !data || !dirty) return;
    setSaving(true);
    const result = await sendJson("PUT", `/api/users/${data.profile.id}`, draft);
    setSaving(false);
    setError(result.error ?? "");
    if (result.error !== null) return;
    const trimmed = trimFields(draft);
    setSaved(trimmed);
    setDraft(trimmed);
    setSavedAt(Date.now());
    void refresh();
  };

  // Mã không phải số thì API trả 400, coi như không tìm thấy.
  const missing = status === 404 || status === 400;

  if (missing) {
    return (
      <Page before={<BackLink />} title="Không tìm thấy người dùng">
        <Typography>
          Không có người dùng mang mã <Box component="code" sx={mono}>{id}</Box>, hoặc người này đã bị xoá.
        </Typography>
      </Page>
    );
  }

  return (
    <Page
      before={<BackLink />}
      title={saved?.name ?? "Hồ sơ"}
      extra={data && <Chip label={`#${data.profile.id}`} size="small" sx={mono} />}
    >
      <ErrorNotice failed={failed && !missing} />

      {data && (
        <Panel label="Ảnh đại diện">
          <AvatarPicker
            id={data.profile.id}
            name={saved?.name ?? data.profile.name}
            version={data.profile.avatarVersion}
            confirm={confirm}
            onChange={refresh}
          />
        </Panel>
      )}

      <Panel title="Thông tin cá nhân">
        {draft === null || !data ? <Typography>Đang tải hồ sơ</Typography> : (
          <form onSubmit={save}>
            <Grid container spacing={2}>
              {FIELDS.map(({ key, label, type, full, placeholder }) => (
                <Grid key={key} size={full ? 12 : { xs: 12, sm: 6 }}>
                  <TextField
                    label={label}
                    type={type ?? "text"}
                    value={draft[key]}
                    required={key === "name"}
                    placeholder={placeholder}
                    fullWidth
                    multiline={key === "note"}
                    minRows={key === "note" ? 3 : undefined}
                    onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                    slotProps={{ htmlInput: { maxLength: PROFILE_LIMITS[key] } }}
                  />
                </Grid>
              ))}
              <Grid size={{ xs: 12, sm: 6 }}>
                <ReadOnly label="Mã người dùng" value={`#${data.profile.id}`} monospace />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <ReadOnly label="Ngày tạo" value={data.profile.createdAt > 0 ? dateTime(data.profile.createdAt) : "–"} />
              </Grid>
            </Grid>
            <Stack direction="row" spacing={1.5} useFlexGap sx={{ mt: 3, alignItems: "center", flexWrap: "wrap" }}>
              <Button type="submit" variant="contained" size="large" loading={saving} disabled={!dirty}>Lưu</Button>
              <Button size="large" variant="outlined" disabled={!dirty || saving} onClick={() => setDraft(saved)}>Hoàn tác</Button>
              {dirty && <Typography variant="body2" color="text.secondary">Có thay đổi chưa lưu</Typography>}
              {!dirty && savedAt !== null && (
                <Typography variant="body2" color="success.main" role="status">Đã lưu lúc {clock(savedAt)}</Typography>
              )}
            </Stack>
            {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
          </form>
        )}
      </Panel>

      {data && (
        <CardsPanel userId={data.profile.id} cards={data.cards} unregistered={data.unregistered} confirm={confirm} onChange={refresh} />
      )}

      <Panel title="Điểm danh">
        {data && (
          <>
            <Stack direction="row" spacing={3} useFlexGap sx={{ mb: 1.5, flexWrap: "wrap", alignItems: "center" }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <Typography color="text.secondary">Trạng thái:</Typography>
                {data.status ? <StatusBadge status={data.status} /> : <Typography>Chưa điểm danh</Typography>}
              </Stack>
              <Typography><Box component="span" sx={{ color: "text.secondary" }}>Lần cuối: </Box>{data.statusAt ? dateTime(data.statusAt) : "–"}</Typography>
              <Typography><Box component="span" sx={{ color: "text.secondary" }}>Tổng số lượt: </Box>{data.total}</Typography>
            </Stack>
            <TableContainer>
              <Table size="small">
                <TableHead><TableRow><TableCell>Thời gian</TableCell><TableCell>Thẻ đã quét</TableCell><TableCell>Máy quét</TableCell><TableCell>Trạng thái</TableCell></TableRow></TableHead>
                <TableBody>
                  {data.recent.map((record) => (
                    <TableRow key={record.id} hover>
                      <TableCell>{dateTime(record.at)}</TableCell>
                      <TableCell sx={{ ...mono, fontSize: 12 }}>{record.epc}</TableCell>
                      <TableCell>{record.device || "–"}</TableCell>
                      <TableCell><StatusBadge status={record.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {data.recent.length === 0 && <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>Chưa có lượt điểm danh nào</Typography>}
            {data.total > data.recent.length && (
              <Box sx={{ mt: 1.5 }}><Link href="/history" color="primary">Xem toàn bộ lịch sử</Link></Box>
            )}
          </>
        )}
      </Panel>
      {dialog}
    </Page>
  );
}
