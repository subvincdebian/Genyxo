import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { FastifyReply } from "fastify";
import { readCookie } from "../session-cookie";

export const OAUTH_STATE_COOKIE = "gx_oauth_state";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface OAuthStatePayload {
  state: string;
  codeVerifier: string;
  exp: number;
}

const isSecureCookie = () =>
  process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);

function stateSecret(secret?: string): string {
  const key = secret || process.env.JWT_SECRET;
  if (!key) throw new Error("JWT_SECRET is required for OAuth sign-in");
  return key;
}

export function signOAuthState(
  payload: OAuthStatePayload,
  secret?: string,
): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = createHmac("sha256", stateSecret(secret))
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyOAuthState(
  cookieValue: string | null,
  queryState: unknown,
  secret?: string,
): OAuthStatePayload {
  if (!cookieValue || typeof queryState !== "string" || !queryState) {
    throw new UnauthorizedException("Invalid or expired OAuth state");
  }
  const parts = cookieValue.split(".");
  if (parts.length !== 2) {
    throw new UnauthorizedException("Invalid or expired OAuth state");
  }
  const [encoded, sig] = parts;
  const expectedSig = createHmac("sha256", stateSecret(secret))
    .update(encoded)
    .digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    sigBuf.length !== expectedBuf.length ||
    !timingSafeEqual(sigBuf, expectedBuf)
  ) {
    throw new UnauthorizedException("Invalid or expired OAuth state");
  }

  let payload: OAuthStatePayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw new UnauthorizedException("Invalid or expired OAuth state");
  }

  if (
    !payload ||
    typeof payload.state !== "string" ||
    typeof payload.codeVerifier !== "string" ||
    typeof payload.exp !== "number" ||
    payload.exp <= Date.now()
  ) {
    throw new UnauthorizedException("Invalid or expired OAuth state");
  }

  const stateBuf = Buffer.from(payload.state, "utf8");
  const queryBuf = Buffer.from(queryState, "utf8");
  if (
    stateBuf.length !== queryBuf.length ||
    !timingSafeEqual(stateBuf, queryBuf)
  ) {
    throw new UnauthorizedException("Invalid or expired OAuth state");
  }
  return payload;
}

function appendSetCookie(res: any, cookie: string) {
  if (!res) return;
  if (
    typeof res.getHeader === "function" &&
    typeof res.setHeader === "function"
  ) {
    const existing = res.getHeader("Set-Cookie");
    if (!existing) {
      res.setHeader("Set-Cookie", cookie);
    } else if (Array.isArray(existing)) {
      res.setHeader("Set-Cookie", [...existing, cookie]);
    } else {
      res.setHeader("Set-Cookie", [String(existing), cookie]);
    }
  } else if (typeof res.setHeader === "function") {
    res.setHeader("Set-Cookie", cookie);
  }
}

function oauthStateCookie(value: string, maxAgeSeconds: number): string {
  return `${OAUTH_STATE_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${isSecureCookie() ? "; Secure" : ""}`;
}

const EXCHANGE_COOKIE = "gx_exchange";
export const EXCHANGE_TTL_SECONDS = 120;

export const exchangeCookie = (value: string) =>
  `${EXCHANGE_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? EXCHANGE_TTL_SECONDS : 0}${isSecureCookie() ? "; Secure" : ""}`;
export const readExchangeCookie = (header: unknown) =>
  readCookie(header, EXCHANGE_COOKIE);
export const clearedStateCookie = () => oauthStateCookie("", 0);

function createOAuthGuard(strategy: string) {
  @Injectable()
  class OAuthGuard extends AuthGuard(strategy) {
    getResponse(context: ExecutionContext) {
      return context.switchToHttp().getResponse<FastifyReply>().raw;
    }

    isCallback(req: any): boolean {
      return Boolean(
        req?.query?.code ||
        req?.query?.error ||
        String(req?.url || "").includes("/callback"),
      );
    }

    canActivate(context: ExecutionContext) {
      const req = context.switchToHttp().getRequest<any>();
      const res = this.getResponse(context);

      if (this.isCallback(req)) {
        const cookieVal = readCookie(req?.headers?.cookie, OAUTH_STATE_COOKIE);
        appendSetCookie(res, oauthStateCookie("", 0));
        const verified = verifyOAuthState(cookieVal, req?.query?.state);
        req.oauthCodeVerifier = verified.codeVerifier;
      } else {
        const state = randomBytes(24).toString("base64url");
        const codeVerifier = randomBytes(32).toString("base64url");
        const codeChallenge = createHash("sha256")
          .update(codeVerifier)
          .digest("base64url");
        const signed = signOAuthState({
          state,
          codeVerifier,
          exp: Date.now() + OAUTH_STATE_TTL_MS,
        });
        appendSetCookie(
          res,
          oauthStateCookie(signed, Math.floor(OAUTH_STATE_TTL_MS / 1000)),
        );
        req.oauthInitParams = {
          state,
          codeChallenge,
          codeChallengeMethod: "S256",
        };
      }

      return super.canActivate(context);
    }

    getAuthenticateOptions(context: ExecutionContext) {
      const req = context.switchToHttp().getRequest<any>();
      if (req?.oauthInitParams) {
        return {
          state: req.oauthInitParams.state,
          codeChallenge: req.oauthInitParams.codeChallenge,
          codeChallengeMethod: req.oauthInitParams.codeChallengeMethod,
        };
      }
      if (req?.oauthCodeVerifier) {
        return {
          codeVerifier: req.oauthCodeVerifier,
        };
      }
      return {};
    }
  }
  return OAuthGuard;
}

// Passport's OAuth redirect uses Node's setHeader/end response API.
// The JWT guards continue to use Nest's ordinary Fastify response.
@Injectable()
export class GoogleOAuthGuard extends createOAuthGuard("google") {}

@Injectable()
export class FacebookOAuthGuard extends createOAuthGuard("facebook") {}
