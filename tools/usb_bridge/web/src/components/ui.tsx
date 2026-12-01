"use client";

import NextLink from "next/link";
import { useCallback, useRef, useState, type ReactNode } from "react";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Container from "@mui/material/Container";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import MuiLink, { type LinkProps } from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

/** Khung chung của mỗi trang. */
export function Page({ title, extra, before, children }: {
  title?: ReactNode;
  extra?: ReactNode;
  before?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Container component="main" maxWidth="xl" sx={{ py: 3 }}>
      <Stack spacing={2}>
        {before}
        {title !== undefined && (
          <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
            <Typography variant="h5" component="h1">{title}</Typography>
            {extra}
          </Stack>
        )}
        {children}
      </Stack>
    </Container>
  );
}

/** Một khối nội dung có tiêu đề nhỏ và nút ở góc phải. */
export function Panel({ title, action, label, children }: {
  title?: ReactNode;
  action?: ReactNode;
  label?: string;
  children: ReactNode;
}) {
  return (
    <Card component="section" aria-label={label ?? (typeof title === "string" ? title : undefined)} sx={{ minWidth: 0 }}>
      <CardContent>
        {(title !== undefined || action) && (
          <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", mb: 1.5, flexWrap: "wrap" }}>
            <Typography variant="subtitle2" component="h2" color="text.secondary" sx={{ mr: "auto" }}>{title}</Typography>
            {action}
          </Stack>
        )}
        {children}
      </CardContent>
    </Card>
  );
}

/** Link của Next.js mang giao diện MUI. */
export function Link(props: Omit<LinkProps, "href"> & { href: string }) {
  return <MuiLink component={NextLink} underline="hover" color="inherit" {...props} />;
}

interface ConfirmOptions {
  title: string;
  text?: string;
  confirm?: string;
}

/** Hộp thoại xác nhận thay cho window.confirm. */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<(ok: boolean) => void>(undefined);

  const ask = useCallback((next: ConfirmOptions) => {
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = undefined;
    setOptions(null);
  };

  const dialog = (
    <Dialog open={options !== null} onClose={() => close(false)} maxWidth="xs" fullWidth>
      <DialogTitle>{options?.title}</DialogTitle>
      {options?.text && (
        <DialogContent>
          <DialogContentText>{options.text}</DialogContentText>
        </DialogContent>
      )}
      <DialogActions>
        <Button onClick={() => close(false)}>Huỷ</Button>
        <Button color="error" variant="contained" onClick={() => close(true)} autoFocus>
          {options?.confirm ?? "Xoá"}
        </Button>
      </DialogActions>
    </Dialog>
  );

  return [dialog, ask] as const;
}
