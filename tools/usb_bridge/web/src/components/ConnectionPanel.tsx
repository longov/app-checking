import Step from "@mui/material/Step";
import StepLabel from "@mui/material/StepLabel";
import Stepper from "@mui/material/Stepper";
import { stepsFor } from "@/lib/copy";
import type { ConnectionState, Transport } from "@/lib/protocol";
import { Panel } from "./ui";

export function ConnectionPanel({ state, transport }: { state: ConnectionState; transport: Transport }) {
  const failed = state === "busy";
  const steps = stepsFor(transport);
  const shown = steps.findIndex((step) => step.state === (failed ? "usb_open" : state));

  return (
    <Panel title="Trạng thái kết nối">
      <Stepper activeStep={shown} alternativeLabel sx={{ overflowX: "auto", pb: 1 }}>
        {steps.map((step, index) => (
          <Step key={step.state} completed={index < shown}>
            <StepLabel error={failed && index === shown}>{step.name}</StepLabel>
          </Step>
        ))}
      </Stepper>
    </Panel>
  );
}
