import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  PayloadTooLargeException,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UnsupportedMediaTypeException,
  UseGuards,
  VERSION_NEUTRAL,
  type CanActivate,
  type DynamicModule,
  type ExecutionContext,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { FastifyReply, FastifyRequest } from "fastify";
import { DataSource } from "typeorm";
import { nativeSiteBffRequest } from "../auth/native-desktop/native-http.module";
import { nativeDisplayNameEnabled } from "../auth/native-desktop/native-profile-gate";
import {
  CANONICAL_NATIVE_ACCOUNT_ORIGIN,
  REAL_NATIVE_ACCOUNT_IDENTITY,
} from "../auth/native-desktop/real-native-account.module";
import {
  bindVerifiedNativeBffOrigin,
  readNativeAccountAppOptions,
} from "../auth/native-desktop/real-native-ingress";
import type { RealNativeAccountSessions } from "../auth/native-desktop/real-native-account-sessions";
import { RedisCacheService } from "../common/redis-cache.service";
import {
  NativeDisplayNameService,
  type NativeDisplayNameAuthority,
} from "./native-display-name";

const PROOF = Symbol("canonicalNativeDisplayNameProof");
export const NAME_WRITE_BODY_MAX = 4096;
const PATH = "/auth/native/profile/name";
const nativeToken = /^Bearer (gx-native\.[A-Za-z0-9_-]{43})$/u;
const jsonType = /^application\/json(?: *; *charset=utf-8)?$/iu;
const unavailable = () =>
  new ServiceUnavailableException("native_display_name_unavailable");
const signedIn = () =>
  new UnauthorizedException("active_native_account_required");

function token(req: FastifyRequest): string {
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
    throw signedIn();
  const accessToken = nativeToken.exec(header)?.[1];
  if (!accessToken) throw signedIn();
  return accessToken;
}

@Injectable()
class NativeDisplayNameIngressGuard implements CanActivate {
  constructor(@Inject(PROOF) private readonly key: Buffer) {}
  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    http.getResponse<FastifyReply>().headers({
      "Cache-Control": "private, no-store",
      Vary: "Authorization, Cookie",
      "X-Content-Type-Options": "nosniff",
    });
    const req = http.getRequest<FastifyRequest>();
    if (
      (req.method !== "POST" && req.method !== "GET") ||
      req.originalUrl !== PATH ||
      !bindVerifiedNativeBffOrigin(req, this.key)
    )
      throw new NotFoundException("native_display_name_not_found");
    token(req);
    if (req.method === "GET") return true;
    const ct = req.headers["content-type"];
    if (
      typeof ct !== "string" ||
      ct.length > 64 ||
      !jsonType.test(ct) ||
      req.headers["content-encoding"] !== undefined
    )
      throw new UnsupportedMediaTypeException(
        "native_display_name_json_required",
      );
    const rawLength = req.headers["content-length"];
    if (
      rawLength !== undefined &&
      (typeof rawLength !== "string" ||
        !/^[0-9]{1,4}$/u.test(rawLength) ||
        Number(rawLength) > NAME_WRITE_BODY_MAX)
    )
      throw new PayloadTooLargeException(
        "native_display_name_payload_too_large",
      );
    return true;
  }
}

@Controller({ path: "auth/native/profile/name", version: VERSION_NEUTRAL })
@UseGuards(NativeDisplayNameIngressGuard)
class NativeDisplayNameController {
  constructor(
    @Inject(REAL_NATIVE_ACCOUNT_IDENTITY)
    private readonly identity: Pick<
      RealNativeAccountSessions,
      "fromNativeBearer"
    >,
    private readonly names: NativeDisplayNameService,
  ) {}

  private async authenticate(accessToken: string) {
    try {
      return await this.identity.fromNativeBearer(accessToken);
    } catch {
      throw unavailable();
    }
  }

  private async deny(accessToken: string): Promise<never> {
    if (!(await this.authenticate(accessToken))) throw signedIn();
    throw new ForbiddenException("native_display_name_consent_required");
  }

  @Get()
  async baseline(@Req() req: FastifyRequest) {
    const accessToken = token(req);
    const principal = await this.authenticate(accessToken);
    if (!principal) throw signedIn();
    const state = await this.names.baseline(principal);
    switch (state.status) {
      case "ready": {
        const current = await this.authenticate(accessToken);
        if (
          !current ||
          current.accountId !== principal.accountId ||
          current.sessionId !== principal.sessionId
        )
          throw signedIn();
        return { version: state.version, expectedName: state.expectedName };
      }
      case "conflict":
        throw new ConflictException("native_display_name_conflict");
      case "denied":
        return this.deny(accessToken);
      case "unavailable":
        throw unavailable();
    }
  }

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  async update(@Req() req: FastifyRequest, @Body() payload: unknown) {
    const accessToken = token(req);
    const principal = await this.authenticate(accessToken);
    if (!principal) throw signedIn();
    // Defensive cap for direct internal callers; the BFF additionally bounds
    // the raw byte stream before forwarding it to Fastify's common parser.
    if (
      Buffer.byteLength(JSON.stringify(payload ?? null)) > NAME_WRITE_BODY_MAX
    )
      throw new PayloadTooLargeException(
        "native_display_name_payload_too_large",
      );
    const result = await this.names.change(principal, payload);
    switch (result.status) {
      case "saved":
      case "unchanged":
        return result;
      case "invalid":
        throw new BadRequestException("invalid_native_display_name");
      case "conflict":
        throw new ConflictException("native_display_name_conflict");
      case "denied":
        return this.deny(accessToken);
      case "unavailable":
        throw unavailable();
    }
  }
}

/** No generic profile PATCH, no ability to edit other actors or policy. */
@Module({})
export class NativeDisplayNameModule {
  static forAccount(
    account: DynamicModule,
    env: NodeJS.ProcessEnv,
  ): DynamicModule {
    const security = readNativeAccountAppOptions(env);
    if (!security || !nativeDisplayNameEnabled(env))
      return { module: NativeDisplayNameModule };
    return {
      module: NativeDisplayNameModule,
      imports: [account],
      controllers: [NativeDisplayNameController],
      providers: [
        NativeDisplayNameIngressGuard,
        { provide: PROOF, useValue: security.ingressKey },
        {
          provide: NativeDisplayNameService,
          inject: [DataSource, REAL_NATIVE_ACCOUNT_IDENTITY, RedisCacheService],
          useFactory: (
            db: DataSource,
            identity: NativeDisplayNameAuthority,
            cache: RedisCacheService,
          ) => new NativeDisplayNameService(db, identity, cache),
        },
      ],
    };
  }
}
