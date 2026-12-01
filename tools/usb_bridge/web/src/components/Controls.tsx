import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import { isAppUp } from "@/lib/copy";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import type { CheckInMode, Command, DeviceSummary } from "@/lib/protocol";
import { Panel } from "./ui";

interface Props {
  device: DeviceSummary;
  toast: string;
  onCommand: (command: Command) => void;
  onForget: () => void;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Stack spacing={1}>
      <Typography variant="subtitle2" component="h3" color="text.secondary">{title}</Typography>
      {children}
    </Stack>
  );
}

const row = { flexWrap: "wrap" } as const;

const MODES: { mode: CheckInMode; label: string; hint: string }[] = [
  { mode: "off", label: "Tắt", hint: "Chỉ hiện thẻ, không ghi điểm danh." },
  { mode: "toggle", label: "Tự đổi", hint: "Lần đầu là check-in, quét lại sau 30 giây sẽ đổi trạng thái." },
  { mode: "checkin", label: "Chỉ check-in", hint: "Mỗi lượt quét đều ghi check-in, người đã check-in thì bỏ qua." },
  { mode: "checkout", label: "Chỉ check-out", hint: "Mỗi lượt quét đều ghi check-out, người đã check-out thì bỏ qua." },
];


export function Controls({ device, toast, onCommand, onForget }: Props) {
  const { state, mode, connected } = device;
  const appUp = connected && isAppUp(state);
  const scanning = state === "scanning";

  return (
    <Panel label="Điều khiển">
      <Stack spacing={2.5}>
        <Group title="Lệnh gửi tới app">
          <Stack direction="row" spacing={1} useFlexGap sx={row}>
            <Button variant="contained" startIcon={<PlayArrowIcon />} disabled={!appUp || scanning} onClick={() => onCommand("start")}>
              Bắt đầu quét
            </Button>
            <Button variant="outlined" startIcon={<StopIcon />} disabled={!appUp} onClick={() => onCommand("stop")}>Dừng</Button>
            <Button variant="outlined" disabled={!appUp} onClick={() => onCommand("status")}>Hỏi trạng thái</Button>
          </Stack>
        </Group>

        <Group title="Điểm danh">
          <ToggleButtonGroup
            exclusive
            size="small"
            color="primary"
            value={mode}
            aria-label="Chế độ điểm danh"
            onChange={(_event, value: CheckInMode | null) => value && onCommand(`mode ${value}`)}
            sx={row}
          >
            {MODES.map((item) => (
              <ToggleButton key={item.mode} value={item.mode} sx={{ textTransform: "none", px: 1.5 }}>{item.label}</ToggleButton>
            ))}
          </ToggleButtonGroup>
          <Typography variant="body2" color="text.secondary">
            {MODES.find((item) => item.mode === mode)?.hint}
          </Typography>
        </Group>

        {!connected && (
          <Group title="Máy quét mất kết nối">
            <Typography variant="body2" color="text.secondary">
              Agent hoặc app sẽ tự kết nối lại khi chạy. Nếu máy này không dùng nữa, bỏ nó khỏi danh sách.
            </Typography>
            <div>
              <Button color="error" variant="outlined" onClick={onForget}>Bỏ khỏi danh sách</Button>
            </div>
          </Group>
        )}

        {toast && <Alert severity="error" role="status">{toast}</Alert>}
      </Stack>
    </Panel>
  );
}
