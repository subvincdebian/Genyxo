import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Inject,
  Module,
  NotFoundException,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import {
  Injectable,
  UseGuards,
  VERSION_NEUTRAL,
  type CanActivate,
  type ExecutionContext,
  type FactoryProvider,
  type ModuleMetadata,
} from "@nestjs/common";
import type {
  FastifyRequest as Request,
  FastifyReply as Response,
} from "fastify";
import { readCookie } from "../session-cookie";
import { NativeLogin, NativeGrantError } from "./native-login";
import type { AccountSessions, CodeStore, Principal } from "./native-login";
import {
  bindVerifiedNativeBffOrigin,
  verifiedNativeBffOrigin,
} from "./real-native-ingress";

export interface NativeCredential {
  accessToken: string;
  expiresInSeconds: number;
}

export interface NativeAccountIdentity {
  // Return only server-authenticated active session IDs, never IDs submitted by the client.
  fromBrowserCookie(cookie: string): Promise<Principal | null>;
  // Must distinguish a dedicated native session from an ordinary web session.
  fromNativeBearer(token: string): Promise<Principal | null>;
}

type On = {
  nativeAuth: true;
  /** Explicit portal owns browser consent in a composed lab; never bypass it. */
  transportOnly?: true;
  /** Only the canonical same-origin site's Server/BFF can add a bare cors mode. */
  siteBff?: true;
  ingressProofKey?: Buffer;
  consentOrigin: string;
  identity: NativeAccountIdentity;
  sessions: AccountSessions<NativeCredential>;
  codes: CodeStore;
};
const OPTIONS = Symbol("nativeLoginOptions");
const LOGIN = Symbol("nativeLoginContract");

function fields(body: unknown, keys: string[]): Record<string, string> {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new BadRequestException("invalid_request");
  const data = body as Record<string, unknown>;
  if (
    Object.keys(data).length !== keys.length ||
    !keys.every(
      (k) =>
        Object.hasOwn(data, k) &&
        typeof data[k] === "string" &&
        data[k].length <= 512,
    )
  )
    throw new BadRequestException("invalid_request");
  return data as Record<string, string>;
}

function responseHeaders(req: Request, res: Response) {
  res.headers({
    "Cache-Control": "no-store",
    Pragma: "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy":
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  });
  if (req.url.includes("?")) throw new BadRequestException("invalid_request");
}

export function nativeSiteBffRequest(
  req: Request,
  siteOrigin: string,
  authority: "verified-bff" | "direct-fixture" = "direct-fixture",
): boolean {
  const mode = req.headers["sec-fetch-mode"];
  const originMatches =
    authority === "verified-bff"
      ? verifiedNativeBffOrigin(req) === siteOrigin
      : (req.headers["x-forwarded-host"] ?? req.headers.host) ===
        new URL(siteOrigin).host;
  return (
    originMatches &&
    req.headers.origin === undefined &&
    req.headers.cookie === undefined &&
    req.headers["sec-fetch-site"] === undefined &&
    req.headers["sec-fetch-dest"] === undefined &&
    (mode === undefined || mode === "cors")
  );
}

function nativeRequest(req: Request, options: On) {
  // Node fetch inside the same-origin Next BFF emits Mode:cors independent
  // of the native caller. Do not mistake it for identity or allow browsers.
  if (options.siteBff) {
    if (
      nativeSiteBffRequest(
        req,
        options.consentOrigin,
        options.ingressProofKey ? "verified-bff" : "direct-fixture",
      )
    )
      return;
    throw new ForbiddenException("native_request_required");
  }
  // Browser requests cannot use the native credential endpoints.
  if (
    req.headers.origin !== undefined ||
    req.headers.cookie !== undefined ||
    req.headers["sec-fetch-mode"] !== undefined
  )
    throw new ForbiddenException("native_request_required");
}

async function safe<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    if (err instanceof NativeGrantError)
      throw new BadRequestException(err.reason);
    // Keep storage/session errors, credential payloads, and internals out of HTTP errors/logs.
    throw new ServiceUnavailableException("native_login_unavailable");
  }
}

@Injectable()
class NativeTransportIngressGuard implements CanActivate {
  constructor(@Inject(OPTIONS) private readonly options: On) {}

  canActivate(context: ExecutionContext): boolean {
    const key = this.options.ingressProofKey;
    if (
      key &&
      !bindVerifiedNativeBffOrigin(
        context.switchToHttp().getRequest<Request>(),
        key,
      )
    ) {
      throw new NotFoundException("native_account_not_found");
    }
    return true;
  }
}

@Controller({ path: "auth/native", version: VERSION_NEUTRAL })
@UseGuards(NativeTransportIngressGuard)
class NativeAuthController {
  constructor(
    @Inject(OPTIONS) private readonly options: On,
    @Inject(LOGIN) private readonly login: NativeLogin<NativeCredential>,
  ) {}

  private async browser(req: Request) {
    if (
      req.headers.origin !== this.options.consentOrigin ||
      (req.headers["sec-fetch-site"] !== undefined &&
        req.headers["sec-fetch-site"] !== "same-origin") ||
      req.headers.authorization !== undefined
    )
      throw new ForbiddenException("same_origin_consent_required");
    const cookie = readCookie(req.headers.cookie, "gx_session");
    const p =
      cookie &&
      (await safe(() => this.options.identity.fromBrowserCookie(cookie)));
    if (!p) throw new UnauthorizedException("active_session_required");
    return p;
  }

  @Post("authorize")
  @HttpCode(200)
  async authorize(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    responseHeaders(req, res);
    if (this.options.transportOnly) throw new NotFoundException();
    const browser = await this.browser(req);
    const b = fields(body, [
      "client_id",
      "redirect_uri",
      "state",
      "code_challenge",
      "code_challenge_method",
      "decision",
    ]);
    if (b.decision !== "approve")
      throw new BadRequestException("consent_required");
    const result = await safe(() =>
      this.login.authorize(
        {
          clientId: b.client_id,
          redirectUri: b.redirect_uri,
          state: b.state,
          codeChallenge: b.code_challenge,
          codeChallengeMethod: b.code_challenge_method,
        },
        browser,
      ),
    );
    // The contract constructs strictly allowlisted URL and base64url-only fields.
    const {
      redirectUri,
      fields: { code, state },
    } = result;
    res
      .type("text/html; charset=utf-8")
      .header(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action " +
          redirectUri,
      );
    return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Genyxo Desktop</title><form method="post" action="${redirectUri}"><input type="hidden" name="code" value="${code}"><input type="hidden" name="state" value="${state}"><button type="submit">Return to Genyxo Desktop</button></form></html>`;
  }

  @Post("exchange")
  @HttpCode(200)
  async exchange(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    responseHeaders(req, res);
    nativeRequest(req, this.options);
    if (req.headers.authorization !== undefined)
      throw new BadRequestException("invalid_request");
    const b = fields(body, [
      "grant_type",
      "client_id",
      "redirect_uri",
      "state",
      "code",
      "code_verifier",
    ]);
    if (b.grant_type !== "authorization_code")
      throw new BadRequestException("invalid_request");
    const cred = await safe(() =>
      this.login.exchange({
        clientId: b.client_id,
        redirectUri: b.redirect_uri,
        state: b.state,
        code: b.code,
        codeVerifier: b.code_verifier,
      }),
    );
    if (
      !cred?.accessToken ||
      !Number.isSafeInteger(cred.expiresInSeconds) ||
      cred.expiresInSeconds < 1
    ) {
      throw new ServiceUnavailableException("native_login_unavailable");
    }
    return {
      token_type: "Bearer",
      access_token: cred.accessToken,
      expires_in: cred.expiresInSeconds,
    };
  }

  @Post("cancel")
  @HttpCode(204)
  async cancel(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    responseHeaders(req, res);
    if (this.options.transportOnly) throw new NotFoundException();
    const browser = await this.browser(req);
    const b = fields(body, ["code"]);
    await safe(() => this.login.cancel(b.code, browser));
  }

  @Post("revoke")
  @HttpCode(204)
  async revoke(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    responseHeaders(req, res);
    nativeRequest(req, this.options);
    fields(body ?? {}, []);
    const token = /^Bearer ([^\s,]+)$/.exec(
      req.headers.authorization ?? "",
    )?.[1];
    if (!token) throw new UnauthorizedException("active_session_required");
    const p = await safe(() => this.options.identity.fromNativeBearer(token));
    if (!p) throw new UnauthorizedException("active_session_required");
    await safe(() => this.login.revoke(p));
  }
}

// Importing this module does nothing. No production env, migration or global registration.
@Module({})
export class NativeDesktopAuthModule {
  static register(options: On | { nativeAuth?: false } = {}): DynamicModule {
    if (options.nativeAuth !== true) return { module: NativeDesktopAuthModule };
    const url = new URL(options.consentOrigin);
    if (url.origin !== options.consentOrigin || url.protocol !== "https:") {
      throw new Error("native_consent_origin_must_be_an_exact_https_origin");
    }
    return {
      module: NativeDesktopAuthModule,
      controllers: [NativeAuthController],
      providers: [
        { provide: OPTIONS, useValue: options },
        NativeTransportIngressGuard,
        {
          provide: LOGIN,
          useValue: new NativeLogin(options.codes, options.sessions),
        },
      ],
    };
  }

  static registerAsync(options: {
    imports: ModuleMetadata["imports"];
    inject: FactoryProvider<On>["inject"];
    useFactory: FactoryProvider<On>["useFactory"];
  }): DynamicModule {
    return {
      module: NativeDesktopAuthModule,
      imports: options.imports,
      controllers: [NativeAuthController],
      providers: [
        {
          provide: OPTIONS,
          inject: options.inject,
          useFactory: options.useFactory,
        },
        NativeTransportIngressGuard,
        {
          provide: LOGIN,
          inject: [OPTIONS],
          useFactory: (config: On) =>
            new NativeLogin(config.codes, config.sessions),
        },
      ],
    };
  }
}
