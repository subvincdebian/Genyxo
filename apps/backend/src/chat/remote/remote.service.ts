import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { RedisService } from "@liaoliaots/nestjs-redis";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import type Redis from "ioredis";

export const REMOTE_SECONDS = 12 * 60 * 60;
export const PAIR_SECONDS = 180;
const VIEW_SECONDS = 20;
const MAX_VIEW = 64 * 1024;
const MAX_INBOX = 20;
const MAX_TEXT = 2_000;
const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/;
const SECRET = /^[A-Za-z0-9_-]{32}$/;
const STEP = /^[\w:.-]{1,120}$/;

export type RemoteCommand = Readonly<{
  id: string;
  type: "message" | "approve" | "reject" | "stop";
  text?: string;
  step?: string;
}>;
type Info = Readonly<{ title: string; until: number }>;

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(24).toString("base64url");
const same = (left: string, right: string) =>
  left.length === right.length &&
  timingSafeEqual(Buffer.from(left), Buffer.from(right));

function readCommand(value: unknown): RemoteCommand {
  const row = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  const { id, type, text, step } = row;
  if (typeof id !== "string" || !UUID.test(id))
    throw new BadRequestException("Invalid command");
  if (type === "stop") return { id, type };
  if (type === "message") {
    const message = typeof text === "string" ? text.trim() : "";
    if (!message || message.length > MAX_TEXT)
      throw new BadRequestException("Invalid message");
    return { id, type, text: message };
  }
  if (type === "approve" || type === "reject") {
    if (typeof step !== "string" || !STEP.test(step))
      throw new BadRequestException("Invalid step");
    return { id, type, step };
  }
  throw new BadRequestException("Invalid command");
}

@Injectable()
export class RemoteService {
  private readonly redis: Redis;

  constructor(redis: RedisService) {
    this.redis = redis.getOrThrow();
  }

  async open(userId: number, id: unknown, title: unknown) {
    const keys = this.keys(userId, id);
    const name =
      (typeof title === "string" ? title : "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120) || "Genyxo";
    const now = Date.now();
    const known = await this.info(keys.info);
    const until = known?.until ?? now + REMOTE_SECONDS * 1_000;
    const info: Info = { title: name, until };
    await this.redis.set(
      keys.info,
      JSON.stringify(info),
      "PX",
      Math.max(1, until - now),
    );
    const code = secret();
    await this.redis.set(keys.code, digest(code), "EX", PAIR_SECONDS);
    return { code, codeUntil: now + PAIR_SECONDS * 1_000, until };
  }

  async sync(userId: number, id: unknown, view: unknown) {
    const keys = this.keys(userId, id);
    const info = await this.required(keys.info);
    if (view !== undefined) {
      const raw =
        view && typeof view === "object" && !Array.isArray(view)
          ? JSON.stringify(view)
          : "";
      if (!raw || Buffer.byteLength(raw) > MAX_VIEW)
        throw new BadRequestException("Invalid view");
      await this.redis.set(keys.view, raw, "EX", VIEW_SECONDS);
    } else await this.redis.expire(keys.view, VIEW_SECONDS);
    const [commands, phone] = await Promise.all([
      this.redis.lpop(keys.inbox, MAX_INBOX),
      this.redis.exists(keys.phone),
    ]);
    return {
      until: info.until,
      paired: phone === 1,
      commands: (commands ?? []).map(
        (command) => JSON.parse(command) as RemoteCommand,
      ),
    };
  }

  async close(userId: number, id: unknown) {
    await this.redis.del(...Object.values(this.keys(userId, id)));
    return { success: true };
  }

  async pair(userId: number, id: unknown, code: unknown) {
    const keys = this.keys(userId, id);
    const info = await this.required(keys.info);
    if (typeof code !== "string" || !SECRET.test(code))
      throw new ForbiddenException("This code no longer works");
    const saved = await this.redis.getdel(keys.code);
    if (!saved || !same(saved, digest(code)))
      throw new ForbiddenException("This code no longer works");
    const token = secret();
    await this.redis.del(keys.inbox);
    await this.redis.set(
      keys.phone,
      digest(token),
      "PX",
      Math.max(1, info.until - Date.now()),
    );
    return { token, until: info.until, title: info.title };
  }

  async view(userId: number, id: unknown, token: unknown) {
    const keys = this.keys(userId, id);
    const info = await this.phone(keys, token);
    const raw = await this.redis.get(keys.view);
    return {
      title: info.title,
      until: info.until,
      view: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
    };
  }

  async send(userId: number, id: unknown, token: unknown, body: unknown) {
    const keys = this.keys(userId, id);
    const info = await this.phone(keys, token);
    const command = readCommand(body);
    if (!(await this.redis.exists(keys.view)))
      throw new ConflictException("The computer is offline");
    if ((await this.redis.llen(keys.inbox)) >= MAX_INBOX)
      throw new ConflictException("The computer is still busy");
    await this.redis.rpush(keys.inbox, JSON.stringify(command));
    await this.redis.pexpire(
      keys.inbox,
      Math.min(60_000, Math.max(1, info.until - Date.now())),
    );
    return { id: command.id };
  }

  async leave(userId: number, id: unknown, token: unknown) {
    const keys = this.keys(userId, id);
    await this.phone(keys, token);
    await this.redis.del(keys.phone, keys.inbox);
    return { success: true };
  }

  private keys(userId: number, id: unknown) {
    if (typeof id !== "string" || !UUID.test(id))
      throw new BadRequestException("Invalid session");
    const base = `desktop_remote:{${userId}:${id}}`;
    return {
      info: `${base}:info`,
      code: `${base}:code`,
      phone: `${base}:phone`,
      view: `${base}:view`,
      inbox: `${base}:inbox`,
    };
  }

  private async info(key: string): Promise<Info | null> {
    const raw = await this.redis.get(key);
    return raw ? (JSON.parse(raw) as Info) : null;
  }

  private async required(key: string) {
    const info = await this.info(key);
    if (!info || info.until <= Date.now())
      throw new NotFoundException("Remote control is off");
    return info;
  }

  private async phone(keys: ReturnType<RemoteService["keys"]>, token: unknown) {
    const info = await this.required(keys.info);
    const saved = await this.redis.get(keys.phone);
    if (
      typeof token !== "string" ||
      !SECRET.test(token) ||
      !saved ||
      !same(saved, digest(token))
    )
      throw new ForbiddenException("This phone is not connected");
    return info;
  }
}
