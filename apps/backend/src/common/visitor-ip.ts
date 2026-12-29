import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export const VISITOR_HEADER = "x-genyxo-visitor";
const MAX_AGE_SECONDS = 60;
const SHAPE = /^v1\.([1-9]\d{9})\.([A-Za-z0-9_-]{2,64})\.([A-Za-z0-9_-]{43})$/;

export function visitorIp(
  header: unknown,
  secret = process.env.GENYXO_NATIVE_BFF_KEY,
  now = Date.now(),
): string | null {
  if (!secret || typeof header !== "string") return null;
  const parts = SHAPE.exec(header);
  if (
    !parts ||
    Math.abs(Math.floor(now / 1000) - Number(parts[1])) > MAX_AGE_SECONDS
  )
    return null;
  const expected = createHmac("sha256", Buffer.from(secret, "base64url"))
    .update(`genyxo-visitor-v1\n${parts[1]}\n${parts[2]}`)
    .digest();
  const given = Buffer.from(parts[3], "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  const ip = Buffer.from(parts[2], "base64url").toString("utf8");
  return isIP(ip) ? ip : null;
}

export function useVisitorIp(request: { headers: Record<string, unknown> }) {
  const ip = visitorIp(request.headers[VISITOR_HEADER]);
  if (ip) Object.defineProperty(request, "ip", { value: ip });
}
