import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

// Words on controls that commit something: these need the user's confirmation.
export const RISKY =
  /\b(submit|send|pay|purchase|buy|order|checkout|check out|place order|confirm|book|reserve|subscribe|sign up|register|delete|remove|transfer|donate|post|publish|apply|accept)\b|оплат|купит|заказ|отправ|подтверд|забронир|подписат|удалит|перевест|опубликов/i;

export const CONFIRM_TTL_MS = 5 * 60 * 1000;

/**
 * Fail-closed check for whether an IP address is private, internal, reserved,
 * loopback, link-local, unique-local, CGNAT, multicast, broadcast, unspecified,
 * or unparseable. Only globally routable unicast addresses return false.
 */
export function privateAddress(address) {
  if (typeof address !== "string") return true;
  const cleaned = address.trim().replace(/^\[|\]$/g, "");
  if (!cleaned) return true;
  // Reject IPv6 zone IDs or anything ipaddr.js cannot strictly parse (fail-closed).
  if (cleaned.includes("%")) return true;
  let parsed;
  try {
    parsed = ipaddr.parse(cleaned);
  } catch {
    return true;
  }
  if (parsed.kind() === "ipv6" && parsed.isIPv4MappedAddress()) {
    parsed = parsed.toIPv4Address();
  }
  return parsed.range() !== "unicast";
}

/**
 * Resolve a hostname once and verify every returned IP is globally routable.
 * Throws an error with status=403 if the hostname is invalid or resolves to
 * any private/reserved address.
 */
export async function resolveAndValidateHost(hostname, lookupFn = dnsLookup) {
  if (typeof hostname !== "string") {
    throw Object.assign(new Error("Invalid host"), { status: 403 });
  }
  const host = hostname.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) {
    throw Object.assign(new Error("Empty host"), { status: 403 });
  }
  const ipFamily = isIP(host);
  if (ipFamily) {
    if (privateAddress(host)) {
      throw Object.assign(new Error(`Blocked IP address: ${host}`), { status: 403 });
    }
    return { ip: host, family: ipFamily, addresses: [{ address: host, family: ipFamily }] };
  }
  // Reject single-label hostnames (e.g., "localhost", "app", "mysql", "redis").
  if (!host.includes(".")) {
    throw Object.assign(new Error(`Blocked single-label host: ${host}`), { status: 403 });
  }
  let addresses;
  try {
    addresses = await lookupFn(host, { all: true, verbatim: true });
  } catch {
    throw Object.assign(new Error(`DNS resolution failed for ${host}`), { status: 403 });
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw Object.assign(new Error(`No DNS records for ${host}`), { status: 403 });
  }
  for (const entry of addresses) {
    if (!entry || privateAddress(entry.address)) {
      throw Object.assign(new Error(`Blocked resolved address for ${host}`), { status: 403 });
    }
  }
  const primary = addresses[0];
  return {
    ip: primary.address,
    family: primary.family || isIP(primary.address) || 4,
    addresses,
  };
}

/**
 * Pure Node.js risk evaluation on extracted element metadata.
 * Never executes regex matching inside untrusted page JS.
 */
export function evaluateRisk(meta) {
  if (!meta || typeof meta !== "object") return null;
  const text = `${String(meta.text || "")} ${String(meta.value || "")} ${String(meta.ariaLabel || "")}`.trim();
  const type = String(meta.type || "").toLowerCase();
  const tagName = String(meta.tagName || "").toUpperCase();
  const inForm = Boolean(meta.inForm);

  if (text && RISKY.test(text)) {
    return `“${text.slice(0, 60)}”`;
  }
  if (type === "submit" || (tagName === "BUTTON" && inForm && type !== "button" && type !== "reset")) {
    return "submits a form";
  }
  return null;
}

/**
 * Stable SHA-256 fingerprint of an element's identifying properties.
 */
export function fingerprintElement(meta) {
  const normalized = {
    ref: String(meta?.ref ?? ""),
    tagName: String(meta?.tagName ?? "").toUpperCase(),
    type: String(meta?.type ?? "").toLowerCase(),
    text: String(meta?.text ?? "").trim().slice(0, 200),
    value: String(meta?.value ?? "").trim().slice(0, 200),
    ariaLabel: String(meta?.ariaLabel ?? "").trim().slice(0, 200),
    name: String(meta?.name ?? "").trim().slice(0, 100),
    id: String(meta?.id ?? "").trim().slice(0, 100),
    inForm: Boolean(meta?.inForm),
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex").slice(0, 32);
}

export function originOf(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    return parsed.origin === "null" ? "" : parsed.origin;
  } catch {
    return "";
  }
}

function signConfirmPayload(payload, secret) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/**
 * Issue an HMAC-signed confirmation token bound to sessionKey, userId, url,
 * origin, element fingerprint, and an expiration timestamp.
 */
export function createConfirmToken({ sessionKey, userId, url, origin, fingerprint }, secret, ttlMs = CONFIRM_TTL_MS, now = Date.now()) {
  if (!secret) throw new Error("Confirm token secret is required");
  if (!userId || typeof userId !== "string") {
    throw Object.assign(new Error("userId is required for confirmation"), { status: 400 });
  }
  const exp = now + ttlMs;
  const resolvedOrigin = origin ?? originOf(url);
  const body = JSON.stringify({
    sessionKey: String(sessionKey || ""),
    userId: String(userId),
    url: String(url || ""),
    origin: String(resolvedOrigin || ""),
    fingerprint: String(fingerprint || ""),
    exp,
  });
  const encoded = Buffer.from(body, "utf8").toString("base64url");
  const sig = signConfirmPayload(encoded, secret);
  return `${encoded}.${sig}`;
}

/**
 * Verify a confirmation token against the current sessionKey, userId, url,
 * origin, and element fingerprint.
 */
export function verifyConfirmToken(token, { sessionKey, userId, url, origin, fingerprint }, secret, now = Date.now()) {
  if (!token || typeof token !== "string" || !secret || !userId || typeof userId !== "string") {
    return false;
  }
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encoded, suppliedSig] = parts;
  if (!encoded || !suppliedSig) return false;

  const expectedSig = signConfirmPayload(encoded, secret);
  const a = Buffer.from(suppliedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;

  let claims;
  try {
    claims = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return false;
  }
  if (!claims || typeof claims !== "object") return false;
  if (typeof claims.exp !== "number" || now > claims.exp) return false;

  const resolvedOrigin = origin ?? originOf(url);
  return (
    claims.sessionKey === String(sessionKey || "") &&
    claims.userId === String(userId) &&
    claims.url === String(url || "") &&
    claims.origin === String(resolvedOrigin || "") &&
    claims.fingerprint === String(fingerprint || "")
  );
}
