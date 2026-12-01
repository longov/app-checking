"use client";

import { createTheme } from "@mui/material/styles";

/** Theme Material UI. Theo chế độ sáng/tối của hệ điều hành qua prefers-color-scheme, không cần script. */
export const theme = createTheme({
  cssVariables: true,
  colorSchemes: {
    light: { palette: { background: { default: "#f5f6f8" } } },
    dark: true,
  },
  typography: {
    fontFamily: "var(--font-roboto), system-ui, sans-serif",
  },
  shape: { borderRadius: 8 },
  components: {
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { textTransform: "none" } } },
    MuiTab: { styleOverrides: { root: { textTransform: "none", minHeight: 56 } } },
    MuiCard: { defaultProps: { variant: "outlined" } },
    MuiTableCell: { styleOverrides: { root: { whiteSpace: "nowrap" } } },
  },
});

/** Font chữ đều cho EPC, mã và log. */
export const mono = { fontFamily: "var(--font-roboto-mono), ui-monospace, Menlo, monospace" } as const;
