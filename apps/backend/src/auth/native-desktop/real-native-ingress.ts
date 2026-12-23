import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";

const canonicalOrigin = "https://genyxo.com";
const verifiedRequests = new WeakMap<object, typeof canonicalOrigin>();
const locator = "[A-Za-z0-9_-]{43}";
const get = new RegExp(
  "^/auth/native/(?:capabilities|session|models|profile(?:/name)?|usage/(?:7|30|90)|conversations(?:/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?|browser/" +
    locator +
    "(?:/resume)?)$",
);
const post = new RegExp(
  "^/auth/native/(?:start|wait|exchange|revoke|profile/name|workspace/[a-z]{3,16}(?:-[a-z]{3,16})?|browser/" +
    locator +
    "/decision)$",
);
const keyFormat = /^[A-Za-z0-9_-]{43}$/;
const proofFormat = /^v2\.([1-9][0-9]{9})\.([A-Za-z0-9_-]{43})$/u;
const scopeHeaders = [
  "x-account-id",
  "x-user-id",
  "x-org-id",
  "x-organization-id",
  "x-tenant-id",
  "x-project-id",
  "x-workspace-id",
];

function key(value: string | undefined): Buffer | null {
  if (!value || !keyFormat.test(value)) return null;
  const bytes = Buffer.from(value, "base64url");
  return bytes.length === 32 && bytes.toString("base64url") === value
    ? bytes
    : null;
}

export function readNativeAccountAppOptions(env: NodeJS.ProcessEnv) {
  // Never make the ordinary site fail startup on invalid optional provisioning.
  if (
    env.GENYXO_REAL_NATIVE_ACCOUNT !== "1" ||
    env.GENYXO_REAL_NATIVE_ACCOUNT_INGRESS !== "verified-canonical-site-bff" ||
    env.FRONTEND_URL !== "https://genyxo.com" ||
    (env.JWT_SECRET?.length ?? 0) < 32
  )
    return null;
  const ingressKey = key(env.GENYXO_NATIVE_BFF_KEY);
  const csrfKey = key(env.GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL);
  if (
    !ingressKey ||
    !csrfKey ||
    timingSafeEqual(ingressKey, csrfKey) ||
    env.JWT_SECRET === env.GENYXO_NATIVE_BFF_KEY ||
    env.JWT_SECRET === env.GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL
  )
    return null;
  const isolatedLab =
    env.NODE_ENV === "test" &&
    env.DB_TYPE === "mysql" &&
    env.MYSQLHOST === "mysql" &&
    env.MYSQLDATABASE === "genyxo_desktop_lab" &&
    env.REDISHOST === "redis" &&
    !env.DATABASE_URL &&
    !env.REDIS_URL &&
    !env.MYSQL_TIDB_HOST &&
    !env.MYSQL_REPLICA_HOST &&
    !env.VERCEL;
  const productionWithRedisTls =
    env.NODE_ENV === "production" && /^rediss:\/\//.test(env.REDIS_URL ?? "");
  const isolatedPostgres =
    env.NODE_ENV === "test" &&
    env.DB_TYPE === "postgres" &&
    env.PGHOST === "postgres" &&
    env.PGDATABASE === "genyxo_native_history_lab" &&
    env.PGUSER === "genyxo_history_app" &&
    env.REDISHOST === "redis" &&
    !env.DATABASE_URL &&
    !env.REDIS_URL &&
    !env.MYSQLHOST &&
    !env.MYSQL_TIDB_HOST &&
    !env.MYSQL_REPLICA_HOST &&
    !env.VERCEL;
  return isolatedLab || isolatedPostgres || productionWithRedisTls
    ? { ingressKey, csrfKey }
    : null;
}

type IngressRequest = Pick<
  FastifyRequest,
  "originalUrl" | "method" | "headers"
>;

function signedNativeBffOrigin(
  req: IngressRequest,
  secret: Buffer,
  nowMs: number,
): typeof canonicalOrigin | null {
  const path = req.originalUrl;
  if (typeof path !== "string") return null;
  const match =
    req.method === "GET"
      ? get.exec(path)
      : req.method === "POST"
        ? post.exec(path)
        : null;
  if (
    match?.[0] !== path ||
    scopeHeaders.some((h) => Object.hasOwn(req.headers, h)) ||
    req.headers.authorization?.startsWith("Bearer gx_live_")
  )
    return null;
  const raw = req.headers["x-genyxo-native-ingress"];
  if (typeof raw !== "string" || raw.length !== 57) return null;
  const proof = proofFormat.exec(raw);
  if (!proof || Math.abs(Math.floor(nowMs / 1000) - Number(proof[1])) > 30)
    return null;
  const payload = [
    "genyxo-native-bff-v2",
    canonicalOrigin,
    req.method,
    "/api" + path,
    proof[1],
  ].join("\n");
  const expected = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return timingSafeEqual(Buffer.from(proof[2]), Buffer.from(expected))
    ? canonicalOrigin
    : null;
}

export function nativeBffProofValid(
  req: IngressRequest,
  secret: Buffer,
  nowMs = Date.now(),
): boolean {
  return signedNativeBffOrigin(req, secret, nowMs) !== null;
}

export function bindVerifiedNativeBffOrigin(
  req: IngressRequest,
  secret: Buffer,
): boolean {
  const origin = signedNativeBffOrigin(req, secret, Date.now());
  if (!origin) {
    verifiedRequests.delete(req);
    return false;
  }
  verifiedRequests.set(req, origin);
  return true;
}

export function verifiedNativeBffOrigin(
  req: object,
): typeof canonicalOrigin | null {
  return verifiedRequests.get(req) ?? null;
}
