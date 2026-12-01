"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Container from "@mui/material/Container";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { sendJson } from "./api";

/** Chỉ cho quay về trang trong app, không cho chuyển sang trang ngoài. */
const safeNext = (value: string | null) => (value && value.startsWith("/") && !value.startsWith("//") ? value : "/");

export function LoginForm() {
  const next = safeNext(useSearchParams().get("next"));
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Đã đăng nhập, hoặc server tắt đăng nhập, thì vào thẳng trang cần mở.
  useEffect(() => {
    void fetch("/api/auth/me", { cache: "no-store" }).then((response) => {
      if (response.ok) window.location.replace(next);
    });
  }, [next]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const result = await sendJson("POST", "/api/auth/login", { password });
    setBusy(false);
    if (result.error !== null) {
      setError(result.error);
      return;
    }
    window.location.assign(next);
  };

  return (
    <Container component="main" maxWidth="xs" sx={{ pt: "12vh" }}>
      <Card aria-label="Đăng nhập">
        <CardContent sx={{ p: 3 }}>
          <Typography variant="h5" component="h1">UHF Bridge Monitor</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>Đăng nhập để quản lý máy quét và điểm danh.</Typography>
          <Stack component="form" onSubmit={submit} spacing={2} sx={{ mt: 3 }}>
            <TextField
              type="password"
              label="Mật khẩu quản trị"
              value={password}
              autoComplete="current-password"
              autoFocus
              required
              fullWidth
              onChange={(event) => setPassword(event.target.value)}
            />
            <Button type="submit" variant="contained" size="large" loading={busy} disabled={password === ""}>Đăng nhập</Button>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </CardContent>
      </Card>
    </Container>
  );
}
