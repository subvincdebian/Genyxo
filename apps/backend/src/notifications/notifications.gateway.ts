import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from "@nestjs/websockets";
import { handshakeToken } from "../auth/session-cookie";
import { Server, Socket } from "socket.io";
import { forwardRef, Inject, Logger } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { requestDevice } from "../auth/device";
import { NotificationsService } from "./notifications.service";
import { UsersService } from "../users/users.service";

const isProd = process.env.NODE_ENV === "production";
const allowedOrigins = (
  process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",").map((o) => o.trim())
    : isProd
      ? ["https://genyxo.com"]
      : ["https://genyxo.com", "http://localhost:3000", "http://localhost:3001"]
).filter((o) => {
  if (!o) return false;
  if (o === "*") return false;
  if (isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o)) {
    return false;
  }
  return true;
});

@WebSocketGateway({
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
  },
  namespace: "notifications",
  transports: ["websocket", "polling"],
  pingInterval: 10000,
  pingTimeout: 5000,
  maxHttpBufferSize: 1e5,
})
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() server!: Server;
  private logger = new Logger("NotificationsGateway");

  constructor(
    private jwtService: JwtService,
    @Inject(forwardRef(() => NotificationsService))
    private notificationsService: NotificationsService,
    private usersService: UsersService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token = handshakeToken(client.handshake);
      if (!token) return client.disconnect();

      const payload = await this.jwtService.verifyAsync(token, {
        secret: process.env.JWT_SECRET,
      });

      const userId = payload.sub || payload.id;

      if (
        !userId ||
        (payload.sessionVersion ?? 0) !==
          (await this.usersService.getSessionVersion(Number(userId)))
      )
        return client.disconnect();

      const sessionId = await this.usersService.verifySession(
        Number(userId),
        token,
        payload.deviceId || requestDevice(client.handshake),
      );
      if (!sessionId) return client.disconnect();
      await client.join(`session_${sessionId}`);
      if (userId) {
        const [, unreadCount] = await Promise.all([
          client.join(`user_${userId}`),
          this.notificationsService.getUnreadCount(Number(userId)),
        ]);
        // Covers a revocation racing the asynchronous room join.
        if (
          (payload.sessionVersion ?? 0) !==
          (await this.usersService.getSessionVersion(Number(userId)))
        )
          return client.disconnect();
        if (!(await this.usersService.verifySession(Number(userId), token)))
          return client.disconnect();
        client.emit("unread_count_update", { count: unreadCount });
      }
    } catch (_error) {
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.debug?.(`Socket ${client.id} disconnected`);
  }

  revokeSession(id: string) {
    this.server?.in(`session_${id}`).disconnectSockets(true);
  }

  revokeSessions(userId: number) {
    this.server?.in(`user_${userId}`).disconnectSockets(true);
  }

  sendUnreadCount(userId: number, count: number) {
    this.server?.to(`user_${userId}`).emit("unread_count_update", { count });
  }
  sendInteractionSettings(userId: number, settings: unknown) {
    this.server
      ?.to(`user_${userId}`)
      .emit("interaction_settings", { userId, settings });
  }

  sendNotificationToUser(userId: number, data: any) {
    this.server?.to(`user_${userId}`).emit("new_notification", data);
  }
}
