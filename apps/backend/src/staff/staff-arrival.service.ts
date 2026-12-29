import { Injectable, UnauthorizedException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { AuthService } from "../auth/auth.service";
import { RedisCacheService } from "../common/redis-cache.service";
import { UsersService } from "../users/users.service";
import { adminHost } from "./admin-host";
import { StaffAccess } from "./staff-access.service";
import type { StaffActor } from "./staff.guard";

const ARRIVAL_SECONDS = 60;
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const key = (code: string) => `staff_arrival:${digest(code)}`;

interface Arrival {
  userId: number;
  accessVersion: number;
  agent: string;
}

@Injectable()
export class StaffArrival {
  constructor(
    private readonly cache: RedisCacheService,
    private readonly access: StaffAccess,
    private readonly users: UsersService,
    private readonly auth: AuthService,
  ) {}

  async leave(actor: StaffActor) {
    const address = adminHost();
    if (!address) return { url: "/admin" };
    const code = randomBytes(32).toString("base64url");
    const arrival: Arrival = {
      userId: actor.userId,
      accessVersion: actor.accessVersion,
      agent: digest(actor.userAgent ?? ""),
    };
    await this.cache.set(key(code), arrival, ARRIVAL_SECONDS);
    return { url: `${address}/sign-in#code=${code}` };
  }

  async arrive(code: string, request: { headers?: Record<string, unknown> }) {
    const arrival = await this.cache.take<Arrival>(key(code));
    const agent = request.headers?.["user-agent"];
    const known =
      arrival &&
      arrival.agent ===
        digest(typeof agent === "string" ? agent.slice(0, 512) : "");
    const member = known ? await this.access.member(arrival.userId) : null;
    if (
      !member ||
      member.status !== "active" ||
      member.accessVersion !== arrival?.accessVersion
    )
      throw new UnauthorizedException("This link has expired. Sign in again.");
    const user = await this.users.findAuthUserById(member.userId);
    if (!user) throw new UnauthorizedException("Sign in again.");
    return this.auth.login(user, request);
  }
}
