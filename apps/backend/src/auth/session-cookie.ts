import { ExtractJwt } from "passport-jwt";
import { frontendUrl } from "../common/frontend-url";

/**
 * The session JWT lives in an httpOnly cookie, so page scripts (and any
 * injected script) cannot read it. The browser keeps only a marker in
 * localStorage: the existing client code still sends it as its bearer token,
 * and the API swaps a marker for the cookie. The marker's middle part carries
 * the user id (not a secret) so client code that reads `sub` keeps working.
 */
export const SESSION_COOKIE = "gx_session";
const MARKER_PREFIX = "gx-cookie.";

export function sessionMarker(userId: number) {
  const payload = Buffer.from(JSON.stringify({ sub: userId })).toString(
    "base64url",
  );
  return `${MARKER_PREFIX}${payload}.session`;
}

export const isSessionMarker = (value: unknown): value is string =>
  typeof value === "string" && value.startsWith(MARKER_PREFIX);

const secure = () =>
  process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);

/** Set-Cookie value that stores the JWT until it expires. */
export function sessionCookie(token: string) {
  let maxAge = 7 * 24 * 3600;
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
    );
    if (typeof payload.exp === "number")
      maxAge = Math.max(0, payload.exp - Math.floor(Date.now() / 1000));
  } catch {
    /* keep the default lifetime */
  }
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure() ? "; Secure" : ""}`;
}

export const clearedSessionCookie = () =>
  `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure() ? "; Secure" : ""}`;

export function readCookie(header: unknown, name: string): string | null {
  if (typeof header !== "string") return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) {
      const value = part.slice(index + 1).trim();
      return value || null;
    }
  }
  return null;
}

function allowedOrigins() {
  const listed = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin && origin !== "*");
  return new Set([
    ...listed,
    frontendUrl().origin,
    "https://genyxo.com",
    "https://www.genyxo.com",
    "http://localhost:3000",
    "http://localhost:3001",
  ]);
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Cross-site request forgery guard for cookie sessions: SameSite=Lax already
 * keeps the cookie off cross-site posts; on top of that a state-changing
 * request (or a socket handshake) that names a foreign Origin never gets the
 * cookie's identity.
 */
export function cookieAllowed(
  headers: Record<string, unknown> | undefined,
  method = "GET",
  strict = false,
) {
  const origin = headers?.origin;
  if (typeof origin !== "string" || !origin) return true;
  if (!strict && SAFE_METHODS.has(method.toUpperCase())) return true;
  if (allowedOrigins().has(origin)) return true;
  // Same-origin pages on any host the site is served from (the Next proxy
  // passes the browser's host as x-forwarded-host).
  const forwarded = headers?.["x-forwarded-host"] ?? headers?.host;
  const host = (typeof forwarded === "string" ? forwarded : "")
    .split(",")[0]
    .trim();
  try {
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** The JWT for a request: a real bearer or ?token= first, else the session cookie. */
export function requestToken(request: any): string | null {
  const header = ExtractJwt.fromAuthHeaderAsBearerToken()(request);
  const query = request?.query?.token;
  const supplied = header || (typeof query === "string" ? query : null);
  if (supplied && !isSessionMarker(supplied)) return supplied;
  if (!cookieAllowed(request?.headers, request?.method)) return null;
  return readCookie(request?.headers?.cookie, SESSION_COOKIE);
}

/** The JWT for a socket handshake, with the same marker and cookie rules. */
export function handshakeToken(handshake: any): string | null {
  const raw = handshake?.auth?.token || handshake?.query?.token;
  const supplied = Array.isArray(raw) ? raw[0] : raw;
  if (typeof supplied === "string" && supplied && !isSessionMarker(supplied))
    return supplied;
  if (!cookieAllowed(handshake?.headers, "GET", true)) return null;
  return readCookie(handshake?.headers?.cookie, SESSION_COOKIE);
}
