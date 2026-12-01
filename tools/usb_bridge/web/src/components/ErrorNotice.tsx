import Alert from "@mui/material/Alert";

export function ErrorNotice({ failed }: { failed: boolean }) {
  if (!failed) return null;
  return <Alert severity="warning">Không tải được dữ liệu từ server, đang thử lại.</Alert>;
}
