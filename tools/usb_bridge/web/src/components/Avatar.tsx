import MuiAvatar from "@mui/material/Avatar";

/** Ảnh đại diện; chưa có ảnh thì hiện chữ cái đầu của tên gọi (từ cuối trong họ tên). */
export function Avatar({ id, name, version, size = 32 }: { id: number; name: string; version: number | null; size?: number }) {
  const initial = name.trim().split(/\s+/).at(-1)?.[0]?.toUpperCase() ?? "?";
  return (
    <MuiAvatar
      src={version !== null ? `/api/users/${id}/avatar?v=${version}` : undefined}
      alt=""
      sx={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
    >
      {initial}
    </MuiAvatar>
  );
}
