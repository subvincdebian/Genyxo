import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

export type TotpHash = "sha1" | "sha256" | "sha512";

export const totpStep = (now: number) => Math.floor(now / 1000 / STEP_SECONDS);

export function totpCode(
  secret: Buffer,
  step: number,
  digits = DIGITS,
  hash: TotpHash = "sha1",
) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac(hash, secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 10 ** digits).padStart(digits, "0");
}

export function matchingStep(secret: Buffer, code: string, now: number) {
  if (!/^\d{6}$/.test(code)) return null;
  const given = Buffer.from(code);
  const current = totpStep(now);
  let found: number | null = null;
  for (const step of [current - 1, current, current + 1])
    if (timingSafeEqual(Buffer.from(totpCode(secret, step)), given))
      found = step;
  return found;
}

export function toBase32(bytes: Buffer) {
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/g) ?? [])
    .map((part) => ALPHABET[parseInt(part.padEnd(5, "0"), 2)])
    .join("");
}

export const newTotpSecret = () => randomBytes(20);

export const inGroups = (text: string, size = 4) =>
  (text.match(new RegExp(`.{1,${size}}`, "g")) ?? []).join(" ");

export function totpUri(secret: Buffer, account: string) {
  const query = new URLSearchParams({
    secret: toBase32(secret),
    issuer: "Genyxo",
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${encodeURIComponent(`Genyxo:${account}`)}?${query}`;
}

export const newRecoveryCode = () =>
  (toBase32(randomBytes(10)).match(/.{4}/g) ?? []).join("-");

export const plainRecoveryCode = (value: string) => {
  const text = value.toUpperCase().replace(/[\s-]/g, "");
  return /^[A-Z2-7]{16}$/.test(text) ? text : null;
};
