import Chip from "@mui/material/Chip";
import type { AttendanceStatus } from "@/lib/protocol";

export function StatusBadge({ status }: { status: AttendanceStatus }) {
  return status === "checkin"
    ? <Chip size="small" color="success" variant="outlined" label="Check-in" />
    : <Chip size="small" color="warning" variant="outlined" label="Check-out" />;
}
