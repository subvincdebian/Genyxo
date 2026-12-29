import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Module,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  type DynamicModule,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { RedisService } from "@liaoliaots/nestjs-redis";
import { DataSource } from "typeorm";
import {
  Injectable,
  UseGuards,
  VERSION_NEUTRAL,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { AuthModule } from "../auth.module";
import {
  bindVerifiedNativeBffOrigin,
  readNativeAccountAppOptions,
  verifiedNativeBffOrigin,
} from "./real-native-ingress";
import type { FastifyReply, FastifyRequest } from "fastify";
import { readCookie } from "../session-cookie";
import { PrimaryAccountBrowserSessions } from "./lab-account-sessions";
import {
  NativeDesktopAuthModule,
  nativeSiteBffRequest,
  type NativeCredential,
} from "./native-http.module";
import {
  NativeLogin,
  NATIVE_DISPLAY_NAME_GRANT,
  PERSONAL_HISTORY_GRANT,
  PROFILE_GRANT,
  USAGE_GRANT,
  HISTORY_PROFILE_GRANT,
  HISTORY_USAGE_GRANT,
  WORKSPACE_GRANT,
  allowsAccountRead,
  type NativeAccountGrant,
  validNativeAuthorization,
  type AuthorizeInput,
  type CodeStore,
  type Principal,
} from "./native-login";
import {
  nativeDisplayNameEnabled,
  nativeProfileEnabled,
} from "./native-profile-gate";
import { nativeWorkspaceEnabled } from "./native-workspace-gate";
import { nativePageStyle } from "./native-page";
import {
  nativeConsentPage,
  nativeNoticePage,
  type NativeNotice,
} from "./native-workspace-consent";
import { personalHistoryEnabled } from "./native-personal-history-gate";
import { RealNativeAccountSessions } from "./real-native-account-sessions";
import { RealNativeRedisState, type AttemptSignals } from "./real-native-redis";

export const REAL_NATIVE_ACCOUNT_IDENTITY = Symbol(
  "verifiedRealNativeAccountIdentity",
);
export const CANONICAL_NATIVE_ACCOUNT_ORIGIN = "https://genyxo.com";
export const NATIVE_ACCOUNT_PROTOCOL = "genyxo-native-account-v1";
const AUTH_PUBLIC = "/api/auth/native";
const BROWSER_PUBLIC = AUTH_PUBLIC + "/browser/";
const ATTEMPT_TTL_MS = 600_000;
const APP_SILENCE_MS = 12_000;
const locatorPattern = /^[A-Za-z0-9_-]{43}$/;
const bearerPattern = /^Bearer (gx-native\.[A-Za-z0-9_-]{43})$/;
const id = (s: unknown): s is string =>
  typeof s === "string" && locatorPattern.test(s);
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const runtime = Symbol("realNativeAccountRuntime");

interface Disabled {
  realNativeAccount?: false;
}
interface Enabled {
  realNativeAccount: true;
  /** Do not set this until the real BFF handles the exact approval form CSP and
   * ingress authenticates/limits requests to this canonical same-origin site. */
  consentIngress: "verified-canonical-site-bff";
  origin: typeof CANONICAL_NATIVE_ACCOUNT_ORIGIN;
  jwt: Pick<JwtService, "verifyAsync">;
  /** Existing Account DataSource; the wrapper selects a master runner. */
  primaryAccount: ConstructorParameters<
    typeof PrimaryAccountBrowserSessions
  >[0];
  redis: ConstructorParameters<typeof RealNativeRedisState>[0];
  /** Distinct, deployment-generated secret shared by all Account replicas. */
  consentCsrfKey: Buffer;
  /** Direct isolated compositions must deliberately offer a distinct history consent. */
  offerPersonalHistory?: true;
  offerProfile?: true;
  offerDisplayNameWrite?: true;
  offerWorkspace?: true;
  now?: () => number;
}
interface Attempt {
  input: AuthorizeInput;
  verification: string;
  historyOffer?: typeof PERSONAL_HISTORY_GRANT;
  profileOffer?: typeof USAGE_GRANT;
  displayNameWriteOffer?: typeof NATIVE_DISPLAY_NAME_GRANT;
  workspaceOffer?: typeof WORKSPACE_GRANT;
  until: number;
}
const consentChoices = {
  "approve-workspace": WORKSPACE_GRANT,
  "approve-history": PERSONAL_HISTORY_GRANT,
  "approve-profile": PROFILE_GRANT,
  "approve-profile-name-write": NATIVE_DISPLAY_NAME_GRANT,
  "approve-usage": USAGE_GRANT,
  "approve-history-profile": HISTORY_PROFILE_GRANT,
  "approve-history-usage": HISTORY_USAGE_GRANT,
} as const;
type ScopedConsent = keyof typeof consentChoices;
function isScoped(decision: string): decision is ScopedConsent {
  return Object.hasOwn(consentChoices, decision);
}
function allowOffered(
  attempt: Attempt,
  options: Runtime,
  grant: NativeAccountGrant,
) {
  if (grant === WORKSPACE_GRANT)
    return options.offerWorkspace && attempt.workspaceOffer === WORKSPACE_GRANT;
  return (
    (grant !== NATIVE_DISPLAY_NAME_GRANT ||
      (options.offerDisplayNameWrite &&
        attempt.displayNameWriteOffer === NATIVE_DISPLAY_NAME_GRANT)) &&
    (!allowsAccountRead(grant, "history") ||
      (options.offerPersonalHistory &&
        attempt.historyOffer === PERSONAL_HISTORY_GRANT)) &&
    (!allowsAccountRead(grant, "profile") ||
      (options.offerProfile && attempt.profileOffer === USAGE_GRANT))
  );
}
interface Runtime {
  origin: string;
  now: () => number;
  attempts: CodeStore;
  waiting: AttemptSignals;
  outcome: AttemptSignals;
  rate: (address?: string) => Promise<boolean>;
  identity: RealNativeAccountSessions;
  grants: NativeLogin<NativeCredential>;
  csrfKey: Buffer;
  codes: CodeStore;
  offerPersonalHistory: boolean;
  offerProfile: boolean;
  offerDisplayNameWrite: boolean;
  offerWorkspace: boolean;
  ingressProofKey?: Buffer;
  ready?: () => Promise<boolean>;
}

function bodyFields(
  body: unknown,
  keys: readonly string[],
): Record<string, string> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  return Object.keys(b).length === keys.length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        typeof b[key] === "string" &&
        b[key].length <= 512,
    )
    ? (b as Record<string, string>)
    : null;
}

function metadata(
  reply: FastifyReply,
  action = "'none'",
  form = false,
  style = "",
) {
  reply.headers({
    "Cache-Control": "private, no-store",
    "Referrer-Policy": form ? "origin" : "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy":
      "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action " +
      action +
      style,
  });
}

function html(reply: FastifyReply, body: string) {
  reply.type("text/html; charset=utf-8");
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Genyxo Desktop consent</title>' +
    body +
    "</html>"
  );
}

async function scoped<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new ServiceUnavailableException("native_account_unavailable");
  }
}

@Injectable()
class RealNativeIngressGuard implements CanActivate {
  constructor(@Inject(runtime) private readonly options: Runtime) {}

  canActivate(context: ExecutionContext): boolean {
    const key = this.options.ingressProofKey;
    if (
      key &&
      !bindVerifiedNativeBffOrigin(
        context.switchToHttp().getRequest<FastifyRequest>(),
        key,
      )
    ) {
      throw new NotFoundException("native_account_not_found");
    }
    return true;
  }
}

@Controller({ path: "auth/native", version: VERSION_NEUTRAL })
@UseGuards(RealNativeIngressGuard)
class RealNativeAccountController {
  constructor(@Inject(runtime) private readonly options: Runtime) {}

  private publicHost(req: FastifyRequest) {
    const originMatches = this.options.ingressProofKey
      ? verifiedNativeBffOrigin(req) === this.options.origin
      : (req.headers["x-forwarded-host"] ?? req.headers.host) ===
        new URL(this.options.origin).host;
    if (!originMatches || req.url.includes("?"))
      throw new NotFoundException("native_account_not_found");
  }

  private native(req: FastifyRequest) {
    this.publicHost(req);
    if (
      !nativeSiteBffRequest(
        req,
        this.options.origin,
        this.options.ingressProofKey ? "verified-bff" : "direct-fixture",
      )
    )
      throw new ForbiddenException("native_request_required");
  }

  private async lookup(locator: string) {
    if (!id(locator)) throw new NotFoundException("native_attempt_not_found");
    const key = digest(locator);
    const raw = await scoped(() => this.options.attempts.readLive(key));
    let attempt: Attempt | null;
    try {
      attempt = raw ? (JSON.parse(raw) as Attempt) : null;
    } catch {
      throw new ServiceUnavailableException("native_account_unavailable");
    }
    if (
      !attempt ||
      !raw ||
      !Number.isSafeInteger(attempt.until) ||
      attempt.until <= this.options.now() ||
      (attempt.historyOffer !== undefined &&
        attempt.historyOffer !== PERSONAL_HISTORY_GRANT) ||
      (attempt.profileOffer !== undefined &&
        attempt.profileOffer !== USAGE_GRANT) ||
      (attempt.displayNameWriteOffer !== undefined &&
        attempt.displayNameWriteOffer !== NATIVE_DISPLAY_NAME_GRANT) ||
      (attempt.workspaceOffer !== undefined &&
        attempt.workspaceOffer !== WORKSPACE_GRANT) ||
      !attempt.input ||
      !validNativeAuthorization(attempt.input) ||
      !/^[0-9]{8}$/.test(attempt.verification)
    )
      throw new NotFoundException("native_attempt_not_found");
    return { key, raw, attempt };
  }

  private csrf(
    locator: string,
    raw: string,
    principal: Principal,
    grant?: NativeAccountGrant,
  ) {
    return createHmac("sha256", this.options.csrfKey)
      .update(
        JSON.stringify([
          NATIVE_ACCOUNT_PROTOCOL,
          this.options.origin,
          locator,
          digest(raw),
          principal.accountId,
          principal.sessionId,
          // Baseline form values remain unchanged during a rolling deploy. A history
          // form is a separate approval and can never reuse a login-only CSRF value.
          ...(grant ? [grant] : []),
        ]),
      )
      .digest("base64url");
  }

  private async web(req: FastifyRequest) {
    if (req.headers.authorization !== undefined)
      throw new ForbiddenException("browser_cookie_required");
    const cookie = readCookie(req.headers.cookie, "gx_session");
    return cookie
      ? scoped(() => this.options.identity.fromBrowserCookie(cookie))
      : null;
  }

  @Get("capabilities")
  async capabilities(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    metadata(reply);
    this.native(req);
    if (req.headers.authorization !== undefined)
      throw new BadRequestException("invalid_request");
    if (this.options.ready && !(await scoped(this.options.ready))) {
      throw new ServiceUnavailableException("native_account_unavailable");
    }
    return { protocol: NATIVE_ACCOUNT_PROTOCOL };
  }

  @Post("start")
  @HttpCode(201)
  async start(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Body() body: unknown,
  ) {
    metadata(reply);
    this.native(req);
    if (req.headers.authorization !== undefined)
      throw new BadRequestException("invalid_request");
    const b = bodyFields(body, [
      "client_id",
      "redirect_uri",
      "state",
      "code_challenge",
      "code_challenge_method",
    ]);
    if (!b) throw new BadRequestException("invalid_request");
    const input: AuthorizeInput = {
      clientId: b.client_id,
      redirectUri: b.redirect_uri,
      state: b.state,
      codeChallenge: b.code_challenge,
      codeChallengeMethod: b.code_challenge_method,
    };
    if (!validNativeAuthorization(input))
      throw new BadRequestException("invalid_request");
    if (!(await scoped(() => this.options.rate(req.ip))))
      throw new HttpException(
        "native_start_rate_limit",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const locator = randomBytes(32).toString("base64url");
    const verification = randomInt(0, 100_000_000).toString().padStart(8, "0");
    const attempt: Attempt = {
      input,
      verification,
      ...(this.options.offerPersonalHistory
        ? { historyOffer: PERSONAL_HISTORY_GRANT }
        : {}),
      ...(this.options.offerProfile ? { profileOffer: USAGE_GRANT } : {}),
      ...(this.options.offerDisplayNameWrite
        ? { displayNameWriteOffer: NATIVE_DISPLAY_NAME_GRANT }
        : {}),
      ...(this.options.offerWorkspace
        ? { workspaceOffer: WORKSPACE_GRANT }
        : {}),
      until: this.options.now() + ATTEMPT_TTL_MS,
    };
    if (
      !(await scoped(() =>
        this.options.attempts.create(
          digest(locator),
          JSON.stringify(attempt),
          ATTEMPT_TTL_MS,
        ),
      ))
    ) {
      throw new ServiceUnavailableException("native_account_unavailable");
    }
    return {
      browser_url: this.options.origin + BROWSER_PUBLIC + locator,
      verification_code: verification,
    };
  }

  @Post("wait")
  @HttpCode(200)
  async wait(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Body() body: unknown,
  ) {
    metadata(reply);
    this.native(req);
    const b = bodyFields(body, ["locator", "state", "action"]);
    if (
      req.headers.authorization !== undefined ||
      !b ||
      !id(b.locator) ||
      !id(b.state) ||
      (b.action !== "wait" && b.action !== "cancel")
    )
      throw new BadRequestException("invalid_request");
    const found = await this.lookup(b.locator).catch((error) => {
      if (error instanceof NotFoundException) return null;
      throw error;
    });
    if (!found) {
      const declined = await scoped(() =>
        this.options.outcome.read(digest(b.locator)),
      );
      return { status: declined === digest(b.state) ? "declined" : "closed" };
    }
    const { key, raw, attempt } = found;
    if (
      !timingSafeEqual(Buffer.from(attempt.input.state), Buffer.from(b.state))
    )
      return { status: "closed" };
    if (b.action === "cancel") {
      await scoped(() => this.options.attempts.deleteIfLiveAndEqual(key, raw));
      return { status: "closed" };
    }
    await scoped(() =>
      this.options.waiting.write(key, String(this.options.now())),
    );
    return { status: "pending" };
  }

  private async appIsGone(key: string) {
    const seen = await scoped(() => this.options.waiting.read(key));
    return seen !== null && this.options.now() - Number(seen) > APP_SILENCE_MS;
  }

  @Get("browser/:locator")
  async show(
    @Param("locator") locator: string,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.showBrowserConsent(locator, req, reply, false);
  }

  @Get("browser/:locator/resume")
  async resume(
    @Param("locator") locator: string,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.showBrowserConsent(locator, req, reply, true);
  }

  private async showBrowserConsent(
    locator: string,
    req: FastifyRequest,
    reply: FastifyReply,
    afterSignIn: boolean,
  ) {
    metadata(reply);
    this.publicHost(req);
    const found = await this.lookup(locator).catch((error) => {
      if (afterSignIn && error instanceof NotFoundException) return null;
      throw error;
    });
    if (!found) {
      return this.notice(req, reply, HttpStatus.GONE, "expired", locator);
    }
    const { key, raw, attempt } = found;
    const p = await this.web(req);
    if (!p) {
      if (afterSignIn) {
        return this.notice(
          req,
          reply,
          HttpStatus.UNAUTHORIZED,
          "incomplete",
          locator,
        );
      }
      const next = BROWSER_PUBLIC + locator + "/resume";
      return reply.redirect(
        "/sign-in?next=" + encodeURIComponent(next),
        HttpStatus.SEE_OTHER,
      );
    }
    if (await this.appIsGone(key))
      return this.notice(req, reply, HttpStatus.CONFLICT, "closed", locator);
    const csrf = this.csrf(locator, raw, p);
    const full = allowOffered(attempt, this.options, WORKSPACE_GRANT);
    // Each choice has its own CSRF, and is shown only when all included
    // read grants were offered on this attempt and remain enabled.
    const extra = full
      ? []
      : (Object.keys(consentChoices) as ScopedConsent[])
          .filter((decision) =>
            allowOffered(attempt, this.options, consentChoices[decision]),
          )
          .map((decision) => ({
            decision,
            csrf: this.csrf(locator, raw, p, consentChoices[decision]),
          }));
    metadata(reply, "'self'", true, nativePageStyle);
    reply.type("text/html; charset=utf-8");
    return nativeConsentPage({
      action: BROWSER_PUBLIC + locator + "/decision",
      verification: attempt.verification,
      approve: full
        ? {
            decision: "approve-workspace",
            csrf: this.csrf(locator, raw, p, WORKSPACE_GRANT),
          }
        : { decision: "approve", csrf },
      deny: { decision: "deny", csrf },
      extra,
      language: req.headers["accept-language"],
    });
  }

  private notice(
    req: FastifyRequest,
    reply: FastifyReply,
    status: HttpStatus,
    notice: NativeNotice,
    locator: string,
  ) {
    metadata(reply, "'none'", false, nativePageStyle);
    return reply
      .code(status)
      .type("text/html; charset=utf-8")
      .send(
        nativeNoticePage(
          notice,
          BROWSER_PUBLIC + locator,
          req.headers["accept-language"],
        ),
      );
  }

  @Post("browser/:locator/decision")
  @HttpCode(200)
  async decide(
    @Param("locator") locator: string,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Body() body: unknown,
  ) {
    metadata(reply);
    this.publicHost(req);
    const contentType = req.headers["content-type"];
    if (
      req.headers.origin !== this.options.origin ||
      (req.headers["sec-fetch-site"] !== undefined &&
        req.headers["sec-fetch-site"] !== "same-origin") ||
      typeof contentType !== "string" ||
      contentType.split(";")[0].trim().toLowerCase() !==
        "application/x-www-form-urlencoded"
    )
      throw new ForbiddenException("same_origin_consent_required");
    const b = bodyFields(body, ["csrf", "decision"]);
    if (
      !b ||
      !id(b.csrf) ||
      (b.decision !== "approve" &&
        b.decision !== "deny" &&
        !isScoped(b.decision))
    )
      throw new BadRequestException("invalid_request");
    const { key, raw, attempt } = await this.lookup(locator);
    const grant = isScoped(b.decision) ? consentChoices[b.decision] : undefined;
    if (grant && !allowOffered(attempt, this.options, grant))
      throw new ForbiddenException("read_permission_not_offered");
    const p = await this.web(req);
    if (
      !p ||
      !timingSafeEqual(
        Buffer.from(b.csrf),
        Buffer.from(this.csrf(locator, raw, p, grant)),
      )
    )
      throw new ForbiddenException("same_account_consent_required");
    if (b.decision !== "deny" && (await this.appIsGone(key)))
      throw new ConflictException("native_app_closed");
    if (
      !(await scoped(() =>
        this.options.attempts.deleteIfLiveAndEqual(key, raw),
      ))
    )
      throw new NotFoundException("native_attempt_not_found");
    if (b.decision === "deny") {
      await scoped(() =>
        this.options.outcome.write(key, digest(attempt.input.state)),
      );
      return html(
        reply,
        "<h1>Desktop login declined</h1><p>Close this tab.</p>",
      );
    }
    const granted = await scoped(() =>
      this.options.grants.authorize(attempt.input, p, grant),
    );
    if (attempt.until <= this.options.now()) {
      await scoped(() => this.options.grants.cancel(granted.fields.code, p));
      throw new NotFoundException("native_attempt_not_found");
    }
    // NativeLogin allowlists this exact IP literal, port and path. The
    // code/state remain hidden POST fields, never in URL, headers or logs.
    const {
      redirectUri,
      fields: { code, state },
    } = granted;
    metadata(reply, redirectUri, true);
    return html(
      reply,
      '<h1>Return to Genyxo Desktop</h1><form method="post" action="' +
        redirectUri +
        '">' +
        '<input type="hidden" name="code" value="' +
        code +
        '"><input type="hidden" name="state" value="' +
        state +
        '">' +
        '<button type="submit">Return to Genyxo Desktop</button></form>',
    );
  }

  @Get("session")
  async session(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    metadata(reply);
    this.native(req);
    const token = bearerPattern.exec(req.headers.authorization ?? "")?.[1];
    if (!token)
      throw new UnauthorizedException("active_native_account_required");
    const p = await scoped(() => this.options.identity.fromNativeBearer(token));
    if (!p) throw new UnauthorizedException("active_native_account_required");
    return { account_id: p.accountId, session_id: p.sessionId };
  }
}

/** Explicitly composed real Account module. AppModule and default AuthModule remain unchanged. */
@Module({})
export class RealNativeAccountModule {
  static register(options: Disabled | Enabled = {}): DynamicModule {
    if (options.realNativeAccount !== true)
      return { module: RealNativeAccountModule };
    if (
      options.origin !== CANONICAL_NATIVE_ACCOUNT_ORIGIN ||
      options.consentIngress !== "verified-canonical-site-bff" ||
      !Buffer.isBuffer(options.consentCsrfKey) ||
      options.consentCsrfKey.length < 32
    )
      throw new Error(
        "verified_canonical_native_account_ingress_and_csrf_key_required",
      );
    const now = options.now ?? Date.now;
    const state = new RealNativeRedisState(options.redis);
    const codes = state.store("grant");
    const accounts = new PrimaryAccountBrowserSessions(options.primaryAccount);
    const identity = new RealNativeAccountSessions(
      options.jwt,
      accounts,
      state.store("session"),
      options.origin,
      now,
      options.offerDisplayNameWrite === true && options.offerProfile === true,
      options.offerWorkspace === true,
      accounts,
    );
    const configured = {
      origin: options.origin,
      offerPersonalHistory: options.offerPersonalHistory === true,
      offerProfile: options.offerProfile === true,
      offerDisplayNameWrite:
        options.offerProfile === true && options.offerDisplayNameWrite === true,
      offerWorkspace: options.offerWorkspace === true,
      now,
      identity,
      attempts: state.store("attempt"),
      waiting: state.signals("waiting"),
      outcome: state.signals("outcome"),
      rate: (address?: string) => state.allowStart(address),
      grants: new NativeLogin(codes, identity),
      csrfKey: Buffer.from(options.consentCsrfKey),
      codes,
    };
    return {
      module: RealNativeAccountModule,
      imports: [
        NativeDesktopAuthModule.register({
          nativeAuth: true,
          transportOnly: true,
          siteBff: true,
          consentOrigin: options.origin,
          identity,
          sessions: identity,
          codes,
        }),
      ],
      controllers: [RealNativeAccountController],
      providers: [
        RealNativeIngressGuard,
        { provide: runtime, useValue: configured },
        { provide: REAL_NATIVE_ACCOUNT_IDENTITY, useValue: identity },
      ],
      exports: [REAL_NATIVE_ACCOUNT_IDENTITY],
    };
  }

  /** Existing App composition: all providers are singletons from its Auth,
   * primary TypeORM and Redis modules, not parallel JWT or databases. */
  static registerFromApp(env: NodeJS.ProcessEnv = process.env): DynamicModule {
    const security = readNativeAccountAppOptions(env);
    if (!security) return { module: RealNativeAccountModule };

    @Module({})
    class RealNativeAppRuntime {}
    const shared: DynamicModule = {
      module: RealNativeAppRuntime,
      imports: [AuthModule],
      providers: [
        {
          provide: runtime,
          inject: [JwtService, DataSource, RedisService],
          useFactory: (
            jwt: JwtService,
            primary: DataSource,
            redisService: RedisService,
          ): Runtime => {
            const redis = redisService.getOrThrow();
            const state = new RealNativeRedisState(redis);
            const codes = state.store("grant");
            const accounts = new PrimaryAccountBrowserSessions(primary);
            const identity = new RealNativeAccountSessions(
              jwt,
              accounts,
              state.store("session"),
              CANONICAL_NATIVE_ACCOUNT_ORIGIN,
              Date.now,
              nativeDisplayNameEnabled(env),
              nativeWorkspaceEnabled(env),
              accounts,
            );
            return {
              origin: CANONICAL_NATIVE_ACCOUNT_ORIGIN,
              now: Date.now,
              offerPersonalHistory: personalHistoryEnabled(env),
              offerProfile: nativeProfileEnabled(env),
              offerDisplayNameWrite: nativeDisplayNameEnabled(env),
              offerWorkspace: nativeWorkspaceEnabled(env),
              identity,
              attempts: state.store("attempt"),
              waiting: state.signals("waiting"),
              outcome: state.signals("outcome"),
              rate: (address?: string) => state.allowStart(address),
              grants: new NativeLogin(codes, identity),
              codes,
              csrfKey: security.csrfKey,
              ingressProofKey: security.ingressKey,
              async ready() {
                if (!primary.isInitialized || (await redis.ping()) !== "PONG")
                  return false;
                const runner = primary.createQueryRunner("master");
                try {
                  await runner.connect();
                  await runner.query("SELECT 1");
                  return true;
                } finally {
                  await runner.release();
                }
              },
            };
          },
        },
      ],
      exports: [runtime],
    };
    return {
      module: RealNativeAccountModule,
      imports: [
        shared,
        NativeDesktopAuthModule.registerAsync({
          imports: [shared],
          inject: [runtime],
          useFactory: (config: Runtime) => ({
            nativeAuth: true as const,
            transportOnly: true as const,
            siteBff: true as const,
            consentOrigin: config.origin,
            identity: config.identity,
            sessions: config.identity,
            codes: config.codes,
            ingressProofKey: config.ingressProofKey,
          }),
        }),
      ],
      controllers: [RealNativeAccountController],
      providers: [
        RealNativeIngressGuard,
        {
          provide: REAL_NATIVE_ACCOUNT_IDENTITY,
          inject: [runtime],
          useFactory: (config: Runtime) => config.identity,
        },
      ],
      exports: [REAL_NATIVE_ACCOUNT_IDENTITY],
    };
  }
}
