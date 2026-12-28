import { createHmac, randomInt } from "node:crypto";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { SignInAttempts } from "../auth/sign-in-attempts";
import { UserLimits } from "../common/limits/user-limits.service";
import { RedisCacheService } from "../common/redis-cache.service";
import { EmailService } from "../email/email.service";
import { UsersService } from "../users/users.service";

const SECONDS = 600;

@Injectable()
export class OwnerProof {
  private readonly attempts: SignInAttempts;

  constructor(
    private readonly cache: RedisCacheService,
    private readonly users: UsersService,
    private readonly email: EmailService,
    private readonly limits: UserLimits,
  ) {
    this.attempts = new SignInAttempts(cache);
  }

  private code(userId: number) {
    return `owner-code:${userId}`;
  }
  private passed(userId: number, place: string) {
    return `owner-proof:${userId}:${place}`;
  }
  private digest(userId: number, code: string) {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new ServiceUnavailableException("Try again later");
    return createHmac("sha256", secret)
      .update(`owner:${userId}:${code}`)
      .digest("hex");
  }

  async given(userId: number, place: string) {
    return Boolean(await this.cache.get(this.passed(userId, place)));
  }

  async ask(userId: number, place: string) {
    if (await this.given(userId, place)) return { confirmed: true };
    await this.limits.spend(userId, {
      name: "owner-code",
      minute: 2,
      day: 20,
    });
    const user = await this.users.findOneById(userId);
    if (!user) throw new ForbiddenException("Account not found");
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    await this.cache.set(this.code(userId), this.digest(userId, code), SECONDS);
    await this.email.sendOwnerCode(user.email, code);
    return { confirmed: false };
  }

  async confirm(userId: number, place: string, code: string) {
    const subject = `owner:${userId}`;
    await this.attempts.check(subject);
    const digits = code.replace(/\s/g, "");
    if (
      !/^\d{6}$/.test(digits) ||
      (await this.cache.get(this.code(userId))) !== this.digest(userId, digits)
    ) {
      await this.attempts.failed(subject);
      throw new BadRequestException("This code is wrong or has expired.");
    }
    await this.cache.del(this.code(userId));
    await this.attempts.passed(subject);
    await this.cache.set(this.passed(userId, place), "1", SECONDS);
    return { confirmed: true };
  }

  async require(userId: number, place: string) {
    if (!(await this.given(userId, place)))
      throw new ForbiddenException("Confirm it with a code from your email");
  }
}
