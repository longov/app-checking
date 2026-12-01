import { createTheme } from "@mui/material/styles";

/**
 * Theo quy chuẩn thiết kế của LoopForge (design.md, web/app/harness-ui.css): token --hui-*,
 * màu nhấn tím, thẻ bo 14px, nút bo 7px cao 32px, sáng/tối theo hệ điều hành.
 */
export const hui = {
  light: {
    accent: "#7b61ff",
    accentHover: "#684ce9",
    accentSoft: "#f0edff",
    text: "#252529",
    textSecondary: "#62626c",
    muted: "#6f6f79",
    faint: "#9a9aa4",
    border: "#eae9ee",
    borderSoft: "#f1f0f4",
    borderStrong: "#dcdbe3",
    canvas: "#fafafb",
    soft: "#f5f6f7",
    surface: "#ffffff",
    rail: "#f6f6f6",
    selected: "#ebebee",
    info: "#597dcc",
    success: "#338768",
    error: "#c15161",
    warn: "#b7791f",
    neutral: "#6b6b76",
    onAccent: "#ffffff",
    panelShadow: "0 1px 2px #0000000a, 0 2px 8px #00000004",
    popoverShadow: "0 8px 28px rgba(0, 0, 0, .07), 0 2px 8px rgba(0, 0, 0, .024)",
  },
  dark: {
    accent: "#a08aff",
    accentHover: "#b2a0ff",
    accentSoft: "#242033",
    text: "#ededf0",
    textSecondary: "#b1b1ba",
    muted: "#a1a1ac",
    faint: "#6e6e78",
    border: "#26262b",
    borderSoft: "#1f1f24",
    borderStrong: "#393940",
    canvas: "#111114",
    soft: "#1c1c21",
    surface: "#141417",
    rail: "#0a0a0b",
    selected: "#26262c",
    info: "#8aa8ee",
    success: "#34d399",
    error: "#f0899a",
    warn: "#f2c46d",
    neutral: "#a1a1ac",
    onAccent: "#141417",
    panelShadow: "0 1px 2px #0000002e",
    popoverShadow: "0 16px 44px rgba(0, 0, 0, .32), 0 3px 10px rgba(0, 0, 0, .12)",
  },
} as const;

type Tokens = Record<keyof (typeof hui)["light"], string>;

const palette = (t: Tokens) => ({
  primary: { main: t.accent, dark: t.accentHover, light: t.accentSoft, contrastText: t.onAccent },
  success: { main: t.success },
  error: { main: t.error },
  warning: { main: t.warn },
  info: { main: t.info },
  text: { primary: t.text, secondary: t.textSecondary, disabled: t.faint },
  divider: t.border,
  background: { default: t.canvas, paper: t.surface },
});

/** Token Harness dạng biến CSS, đặt ở :root theo chế độ màu để component dùng var(--hui-*). */
const cssVars = (t: Tokens) => ({
  "--hui-accent": t.accent,
  "--hui-accent-soft": t.accentSoft,
  "--hui-text": t.text,
  "--hui-muted": t.muted,
  "--hui-faint": t.faint,
  "--hui-border": t.border,
  "--hui-border-soft": t.borderSoft,
  "--hui-border-strong": t.borderStrong,
  "--hui-canvas": t.canvas,
  "--hui-soft": t.soft,
  "--hui-surface": t.surface,
  "--hui-rail": t.rail,
  "--hui-selected": t.selected,
  "--hui-info": t.info,
  "--hui-success": t.success,
  "--hui-error": t.error,
  "--hui-warn": t.warn,
  "--hui-neutral": t.neutral,
  "--hui-panel-shadow": t.panelShadow,
  "--hui-popover-shadow": t.popoverShadow,
  "--hui-focus-ring": `color-mix(in srgb, ${t.accent} 55%, transparent)`,
});

const FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif';

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: "media" },
  colorSchemes: {
    light: { palette: palette(hui.light) },
    dark: { palette: palette(hui.dark) },
  },
  typography: {
    fontFamily: FONT,
    fontSize: 13,
    button: { textTransform: "none", fontWeight: 500 },
  },
  shape: { borderRadius: 7 },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ":root": cssVars(hui.light),
        "@media (prefers-color-scheme: dark)": { ":root": cssVars(hui.dark) },
        body: { backgroundColor: "var(--hui-canvas)" },
        "@media (prefers-reduced-motion: reduce)": {
          "*, *::before, *::after": { transition: "none !important", animation: "none !important" },
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          minHeight: 32,
          borderRadius: 7,
          padding: "4px 14px",
          transition: "background-color .15s, border-color .15s, color .15s",
          "&.Mui-focusVisible": { boxShadow: "0 0 0 3px var(--hui-focus-ring)" },
          "&.Mui-disabled": { opacity: 0.45 },
        },
        sizeSmall: { minHeight: 28, padding: "2px 10px" },
        outlined: {
          borderColor: "var(--hui-border-strong)",
          backgroundColor: "var(--hui-surface)",
          color: "var(--hui-text)",
          "&:hover": { backgroundColor: "var(--hui-soft)", borderColor: "var(--hui-border-strong)" },
        },
      },
    },
    MuiCard: {
      defaultProps: { variant: "outlined" },
      styleOverrides: {
        root: {
          borderRadius: 14,
          borderColor: "var(--hui-border)",
          backgroundColor: "var(--hui-surface)",
          boxShadow: "var(--hui-panel-shadow)",
        },
      },
    },
    MuiCardContent: { styleOverrides: { root: { padding: 18, "&:last-child": { paddingBottom: 18 } } } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          backgroundColor: "var(--hui-surface)",
          "& .MuiOutlinedInput-notchedOutline": { borderColor: "var(--hui-border-strong)" },
          "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: "var(--hui-border-strong)" },
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: "var(--hui-accent)", borderWidth: 1 },
          "&.Mui-focused": { boxShadow: "0 0 0 3px var(--hui-accent-soft)" },
        },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          textTransform: "none",
          borderColor: "var(--hui-border-strong)",
          "&.Mui-selected": { backgroundColor: "var(--hui-accent-soft)", color: "var(--hui-accent)" },
        },
      },
    },
    MuiTooltip: {
      defaultProps: { enterDelay: 400, disableInteractive: true },
      styleOverrides: { tooltip: { fontSize: 12, borderRadius: 6, maxWidth: 280 } },
    },
    MuiAlert: { styleOverrides: { root: { borderRadius: 8 } } },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: "var(--hui-border-soft)", fontSize: 13 },
        head: { color: "var(--hui-muted)", fontWeight: 500, fontSize: 12, backgroundColor: "var(--hui-surface)" },
      },
    },
  },
});

/** Font chữ đều cho log, EPC, TID. */
export const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' } as const;
