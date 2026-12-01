import { Logger, type OnModuleDestroy } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from "@nestjs/websockets";
import type { IncomingMessage } from "node:http";
import type { WebSocket } from "ws";
import type { CheckInMode, Command, ConnectionState, DeviceDownlink, Transport } from "@shared/contract.js";
import { AuthService } from "../auth/auth.service.js";
import { DeviceRegistry, type DeviceLink } from "./device-registry.service.js";

const TRANSPORTS: Transport[] = ["usb", "ble", "wifi"];
const MODES: CheckInMode[] = ["off", "toggle", "checkin", "checkout"];
const STATES: ConnectionState[] = ["starting", "stopped", "busy", "waiting", "handshake", "usb_open", "app_ready", "scanning"];
const MAX_TEXT = 4096;
const ID_PATTERN = /^[\w.:-]{1,64}$/;
const PING_MS = 30000;
const UNAUTHORIZED = 4401;

interface Connection {
  id: string | null;
  link: DeviceLink;
  alive: boolean;
}

const text = (value: unknown) => (typeof value === "string" && value.length <= MAX_TEXT ? value : null);

/**
 * Máy quét kết nối tới đây, qua agent trên máy tính (USB, Bluetooth) hoặc thẳng từ app (Wi-Fi).
 * Tin nhắn dạng { event, data }, xem DeviceUplink trong shared/contract.d.ts.
 */
@WebSocketGateway({ path: "/devices" })
export class DevicesGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
  private readonly logger = new Logger(DevicesGateway.name);
  private readonly connections = new Map<WebSocket, Connection>();
  private readonly pinger = setInterval(() => this.ping(), PING_MS);

  constructor(
    private readonly registry: DeviceRegistry,
    private readonly auth: AuthService,
  ) {}

  onModuleDestroy() {
    clearInterval(this.pinger);
  }

  handleConnection(client: WebSocket, request: IncomingMessage) {
    const header = request.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
    if (!this.auth.isValidDeviceToken(token)) {
      this.logger.warn(`Từ chối máy quét không có token hợp lệ từ ${request.socket.remoteAddress}`);
      client.close(UNAUTHORIZED, "unauthorized");
      return;
    }
    const connection: Connection = {
      id: null,
      alive: true,
      link: {
        send: (command: Command) => {
          const message = { event: "command", data: { command } } as DeviceDownlink;
          client.send(JSON.stringify(message));
        },
        sendMode: (mode: CheckInMode) => {
          const message: DeviceDownlink = { event: "mode", data: { mode } };
          client.send(JSON.stringify(message));
        },
        close: () => client.close(1000, "replaced"),
      },
    };
    this.connections.set(client, connection);
    client.on("pong", () => {
      connection.alive = true;
    });
  }

  handleDisconnect(client: WebSocket) {
    const connection = this.connections.get(client);
    this.connections.delete(client);
    if (connection?.id) this.registry.detach(connection.id, connection.link);
  }

  @SubscribeMessage("hello")
  hello(@ConnectedSocket() client: WebSocket, @MessageBody() data: { id?: unknown; name?: unknown; transport?: unknown }) {
    const connection = this.connections.get(client);
    const id = text(data?.id);
    const name = text(data?.name)?.trim();
    const transport = TRANSPORTS.find((value) => value === data?.transport);
    if (!connection || !id || !ID_PATTERN.test(id) || !name || !transport) {
      client.close(1008, "invalid hello");
      return;
    }
    connection.id = id;
    this.registry.attach({ id, name, transport }, connection.link);
  }

  @SubscribeMessage("state")
  state(@ConnectedSocket() client: WebSocket, @MessageBody() data: { state?: unknown }) {
    const id = this.connections.get(client)?.id;
    const state = STATES.find((value) => value === data?.state);
    if (id && state) this.registry.setState(id, state);
  }

  @SubscribeMessage("log")
  log(@ConnectedSocket() client: WebSocket, @MessageBody() data: { line?: unknown }) {
    const id = this.connections.get(client)?.id;
    const line = text(data?.line);
    if (id && line) this.registry.log(id, line);
  }

  @SubscribeMessage("line")
  line(@ConnectedSocket() client: WebSocket, @MessageBody() data: { line?: unknown }) {
    const id = this.connections.get(client)?.id;
    const line = text(data?.line);
    if (id && line) this.registry.line(id, line);
  }

  @SubscribeMessage("mode")
  mode(@ConnectedSocket() client: WebSocket, @MessageBody() data: { mode?: unknown }) {
    const id = this.connections.get(client)?.id;
    const mode = MODES.find((value) => value === data?.mode);
    if (id && mode) this.registry.setModeFromDevice(id, mode);
  }

  @SubscribeMessage("clear")
  clear(@ConnectedSocket() client: WebSocket) {
    const id = this.connections.get(client)?.id;
    if (id) this.registry.clearFromDevice(id);
  }

  /** Phát hiện kết nối chết, ví dụ máy quét mất Wi-Fi mà không đóng socket. */
  private ping() {
    for (const [client, connection] of this.connections) {
      if (!connection.alive) {
        client.terminate();
        continue;
      }
      connection.alive = false;
      client.ping();
    }
  }
}
