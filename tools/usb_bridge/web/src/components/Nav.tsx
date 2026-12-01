"use client";

import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import SensorsIcon from "@mui/icons-material/Sensors";
import { redirectToLogin, sendJson } from "./api";

const LINKS = [
  { href: "/", label: "Giám sát" },
  { href: "/checkin", label: "Điểm danh" },
  { href: "/users", label: "Người dùng" },
  { href: "/history", label: "Lịch sử điểm danh" },
];

const currentHref = (pathname: string | undefined) => {
  if (!pathname) return false;
  const match = LINKS.find(({ href }) => pathname === href || (href !== "/" && pathname.startsWith(`${href}/`)));
  return match?.href ?? false;
};

/** Hiện khi chưa biết URL, ví dụ lúc dựng sẵn trang có tham số động. */
export function NavLinks({ pathname, authEnabled = false }: { pathname?: string; authEnabled?: boolean }) {
  if (pathname === "/login") return null;
  const logout = async () => {
    await sendJson("POST", "/api/auth/logout");
    window.location.assign("/login");
  };
  return (
    <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }}>
      <Toolbar sx={{ gap: 2, minHeight: { xs: 56 } }}>
        <Box sx={{ display: { xs: "none", md: "flex" }, alignItems: "center", gap: 1 }}>
          <SensorsIcon color="primary" />
          <Typography variant="subtitle1" component="span" sx={{ fontWeight: 700, whiteSpace: "nowrap" }}>
            UHF Bridge
          </Typography>
        </Box>
        <Tabs
          component="nav"
          aria-label="Điều hướng chính"
          value={currentHref(pathname)}
          variant="scrollable"
          scrollButtons={false}
          sx={{ flex: 1, minWidth: 0 }}
        >
          {LINKS.map(({ href, label }) => (
            <Tab key={href} value={href} label={label} component={NextLink} href={href} />
          ))}
        </Tabs>
        {authEnabled && <Button onClick={logout}>Đăng xuất</Button>}
      </Toolbar>
    </AppBar>
  );
}

export function Nav() {
  const pathname = usePathname();
  const [authEnabled, setAuthEnabled] = useState(false);

  // Luồng sự kiện không báo được lỗi 401, nên hỏi trước để biết còn đăng nhập không.
  useEffect(() => {
    if (pathname === "/login") return;
    void fetch("/api/auth/me", { cache: "no-store" }).then(async (response) => {
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { authEnabled?: boolean };
      setAuthEnabled(body.authEnabled === true);
    });
  }, [pathname]);

  return <NavLinks pathname={pathname} authEnabled={authEnabled} />;
}
