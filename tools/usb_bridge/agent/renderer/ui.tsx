import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

// ---------- Component chung theo Harness UI ----------

export type Tone = "success" | "error" | "warn" | "info" | "neutral" | "accent";
export const TONE_VARS: Record<Tone, string> = {
  success: "var(--hui-success)",
  error: "var(--hui-error)",
  warn: "var(--hui-warn)",
  info: "var(--hui-info)",
  neutral: "var(--hui-neutral)",
  accent: "var(--hui-accent)",
};

/** Status Badge: viên thuốc, nền 8% và viền 23% màu trạng thái, chấm đèn phía trước. */
export function Badge({ tone, children, pulse }: { tone: Tone; children: ReactNode; pulse?: boolean }) {
  const color = TONE_VARS[tone];
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.75,
        height: 26,
        px: 1.25,
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 500,
        whiteSpace: "nowrap",
        color,
        bgcolor: `color-mix(in srgb, ${color} 8%, transparent)`,
        border: `1px solid color-mix(in srgb, ${color} 23%, transparent)`,
      }}
    >
      <Box
        component="span"
        sx={{
          width: 6,
          height: 6,
          borderRadius: "50%",
          bgcolor: color,
          flex: "none",
          ...(pulse && {
            animation: "hui-lamp 1.6s ease-in-out infinite",
            "@keyframes hui-lamp": { "0%, 100%": { opacity: 1 }, "50%": { opacity: 0.35 } },
          }),
        }}
      />
      {children}
    </Box>
  );
}

/** Page header: H1 22px/600, mô tả 13px màu phụ, thao tác bên phải. */
export function PageHeader({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start", mb: 2.5 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography component="h1" sx={{ fontSize: 22, fontWeight: 600, lineHeight: 1.25, color: "var(--hui-text)" }}>{title}</Typography>
        <Typography sx={{ fontSize: 13, color: "var(--hui-muted)", mt: 0.5 }}>{description}</Typography>
      </Box>
      {actions && <Stack direction="row" spacing={1} sx={{ flex: "none" }}>{actions}</Stack>}
    </Stack>
  );
}

export function Panel({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Card component="section" aria-label={title}>
      <CardContent>
        <Stack direction="row" sx={{ alignItems: "center", mb: 1.5, minHeight: 28 }}>
          <Typography component="h2" sx={{ fontSize: 14, fontWeight: 600, flex: 1, color: "var(--hui-text)" }}>{title}</Typography>
          {actions}
        </Stack>
        {children}
      </CardContent>
    </Card>
  );
}

export function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: 12, color: "var(--hui-muted)", mb: 0.75 }}>{label}</Typography>
      {children}
    </Box>
  );
}
