import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  VERSION_NEUTRAL,
  type CanActivate,
  type ExecutionContext,
  type DynamicModule,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { DataSource } from "typeorm";
import { nativeSiteBffRequest } from "../auth/native-desktop/native-http.module";
import { nativeProfileEnabled } from "../auth/native-desktop/native-profile-gate";
import {
  bindVerifiedNativeBffOrigin,
  readNativeAccountAppOptions,
} from "../auth/native-desktop/real-native-ingress";
import {
  REAL_NATIVE_ACCOUNT_IDENTITY,
  CANONICAL_NATIVE_ACCOUNT_ORIGIN,
} from "../auth/native-desktop/real-native-account.module";
import type { RealNativeAccountSessions } from "../auth/native-desktop/real-native-account-sessions";
import { User } from "../users/user.entity";
import { Transaction } from "../transactions/transaction.entity";
import { readAccountUsage, type UsagePeriod } from "./profile-usage";
import type { Principal } from "../auth/native-desktop/native-login";

const KEY = Symbol("canonicalNativeProfileProof");
const maxModels = 64;
const required = () =>
  new UnauthorizedException("active_native_account_required");
const unavailable = () =>
  new ServiceUnavailableException("native_profile_unavailable");
const denied = () => new ForbiddenException("native_profile_consent_required");
const bearerFormat = /^Bearer (gx-native\.[A-Za-z0-9_-]{43})$/u;
const nativePath = /^\/auth\/native\/(?:profile|usage\/(7|30|90))$/u;
type ProfileIdentity = Pick<
  RealNativeAccountSessions,
  "fromNativeBearer" | "permitsProfileRead"
>;
function token(req: FastifyRequest) {
  const header = req.headers.authorization;
  if (
    !nativeSiteBffRequest(
      req,
      CANONICAL_NATIVE_ACCOUNT_ORIGIN,
      "verified-bff",
    ) ||
    Object.hasOwn(req.headers, "sec-fetch-user") ||
    typeof header !== "string" ||
    header.length !== 60
  )
    throw required();
  const match = bearerFormat.exec(header);
  if (!match) throw required();
  return match[1];
}
function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const safe = [...value.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, "").trim()]
    .slice(0, 120)
    .join("");
  return safe || null;
}
function email(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > 254 ||
    !/^[\x21-\x3f\x41-\x7e]+@[\x21-\x3f\x41-\x7e]+$/u.test(value)
  )
    return null;
  return value;
}
const amount = (v: number) =>
  Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
const count = (v: number) => Number.isSafeInteger(v) && v >= 0;
async function safe<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    throw unavailable();
  }
}

@Injectable()
class NativeProfileGuard implements CanActivate {
  constructor(@Inject(KEY) private readonly key: Buffer) {}
  canActivate(ctx: ExecutionContext) {
    const http = ctx.switchToHttp();
    http.getResponse<FastifyReply>().headers({
      "Cache-Control": "private, no-store",
      Vary: "Authorization, Cookie",
      "X-Content-Type-Options": "nosniff",
    });
    const req = http.getRequest<FastifyRequest>();
    if (
      !nativePath.test(req.originalUrl) ||
      !bindVerifiedNativeBffOrigin(req, this.key)
    )
      throw new NotFoundException("native_profile_not_found");
    token(req);
    return true;
  }
}
@Controller({ path: "auth/native", version: VERSION_NEUTRAL })
@UseGuards(NativeProfileGuard)
class NativeProfileController {
  constructor(
    @Inject(REAL_NATIVE_ACCOUNT_IDENTITY)
    private readonly identity: ProfileIdentity,
    private readonly db: DataSource,
  ) {}
  private async verify(
    accessToken: string,
    kind: "profile" | "usage",
    expected?: Principal,
  ) {
    const p = await safe(() => this.identity.fromNativeBearer(accessToken));
    if (
      !p ||
      !Number.isSafeInteger(p.accountId) ||
      p.accountId < 1 ||
      !/^native:[a-f0-9]{64}$/u.test(p.sessionId) ||
      (expected &&
        (p.accountId !== expected.accountId ||
          p.sessionId !== expected.sessionId))
    )
      throw required();
    if (!(await safe(() => this.identity.permitsProfileRead(p, kind)))) {
      // Distinguish missing consent from a session revoked concurrently.
      if (!(await safe(() => this.identity.fromNativeBearer(accessToken))))
        throw required();
      throw denied();
    }
    return p;
  }
  private async read(req: FastifyRequest, period: UsagePeriod | null) {
    const accessToken = token(req),
      kind = period === null ? "profile" : "usage";
    const p = await this.verify(accessToken, kind);
    const result = await safe(async () => {
      if (
        !this.db.isInitialized ||
        !["mysql", "mariadb", "postgres"].includes(this.db.options.type)
      )
        throw Error("invalid_database");
      const runner = this.db.createQueryRunner("master");
      try {
        await runner.connect();
        if (period === null) {
          const owner = await runner.manager.findOne(User, {
            where: { id: p.accountId },
            select: ["id", "name", "email"],
          });
          return owner?.id === p.accountId
            ? { version: 1, name: text(owner.name), email: email(owner.email) }
            : null;
        }
        const owner = await runner.manager.findOne(User, {
          where: { id: p.accountId },
          select: ["id", "credits"],
        });
        if (owner?.id !== p.accountId) return null;
        const creditsBalance = Number(owner.credits);
        const usage = await readAccountUsage(
          runner.manager.getRepository(Transaction),
          p.accountId,
          period,
          { modelLimit: maxModels },
        );
        if (
          !amount(creditsBalance) ||
          !amount(usage.totalCredits) ||
          !count(usage.requests) ||
          usage.days.length !== period ||
          usage.models.length > maxModels ||
          [...usage.days, ...usage.models].some(
            (row) => !amount(row.credits) || !count(row.requests),
          )
        )
          throw Error("invalid_usage_source");
        return {
          version: 1,
          ...usage,
          creditsBalance,
          models: usage.models.map((row) => ({
            ...row,
            name: text(row.name) ?? "AI usage",
          })),
        };
      } finally {
        await runner.release();
      }
    });
    if (!result) throw required();
    await this.verify(accessToken, kind, p);
    return result;
  }
  @Get("profile") profile(@Req() req: FastifyRequest) {
    return this.read(req, null);
  }
  @Get("usage/:period") usage(@Req() req: FastifyRequest) {
    const raw = nativePath.exec(req.originalUrl)?.[1];
    if (raw !== "7" && raw !== "30" && raw !== "90")
      throw new BadRequestException("invalid_period");
    return this.read(req, Number(raw) as UsagePeriod);
  }
}
@Module({})
export class NativeAccountProfileModule {
  static forAccount(
    account: DynamicModule,
    env: NodeJS.ProcessEnv,
  ): DynamicModule {
    const options = readNativeAccountAppOptions(env);
    if (!options || !nativeProfileEnabled(env))
      return { module: NativeAccountProfileModule };
    return {
      module: NativeAccountProfileModule,
      imports: [account],
      controllers: [NativeProfileController],
      providers: [
        NativeProfileGuard,
        { provide: KEY, useValue: options.ingressKey },
      ],
    };
  }
}
