import { createHmac } from "node:crypto";
import { isIP } from "node:net";

export function visitorProof(headers: Headers, now = Date.now()): string | null {
  const key = process.env.GENYXO_NATIVE_BFF_KEY;
  if (!process.env.VERCEL || !key) return null;
  const ip = (headers.get("x-vercel-forwarded-for") || headers.get("x-real-ip") || "").split(",")[0].trim();
  if (!isIP(ip)) return null;
  const time = String(Math.floor(now / 1000));
  const address = Buffer.from(ip).toString("base64url");
  const signature = createHmac("sha256", Buffer.from(key, "base64url")).update(`genyxo-visitor-v1\n${time}\n${address}`).digest("base64url");
  return `v1.${time}.${address}.${signature}`;
}
