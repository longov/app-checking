import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { DataModule } from "../data/data.module.js";
import { DeviceRegistry } from "./device-registry.service.js";
import { DevicesGateway } from "./devices.gateway.js";
import { LiveController } from "./live.controller.js";

@Module({
  imports: [DataModule, AuthModule],
  controllers: [LiveController],
  providers: [DeviceRegistry, DevicesGateway],
  exports: [DeviceRegistry],
})
export class LiveModule {}
