import { HttpException, HttpStatus } from "@nestjs/common";
import { createHash } from "crypto";
import type { RedisCacheService } from "../common/redis-cache.service";

const LIMIT = 10;
const WINDOW_SECONDS = 15 * 60;

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

export class SignInAttempts {
  constructor(private readonly cache?: RedisCacheService) {}

  private key(subject: string, device?: string) {
    return `sign_in_attempts:${digest(subject.trim().toLowerCase())}:${device ?? "any"}`;
  }

  async check(subject: string, device?: string) {
    const used = Number(
      (await this.cache?.get<number>(this.key(subject, device))) ?? 0,
    );
    if (used >= LIMIT)
      throw new HttpException(
        "Too many attempts. Wait 15 minutes or reset your password.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }

  async failed(subject: string, device?: string) {
    await this.cache?.count(this.key(subject, device), WINDOW_SECONDS);
  }

  async passed(subject: string, device?: string) {
    await this.cache?.del(this.key(subject, device));
  }
}
