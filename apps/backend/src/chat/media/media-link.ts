import { createHmac, timingSafeEqual } from "node:crypto";

const PATH = "/api/chat/media/";
const LINK =
  /\/api\/chat\/media\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?![\w?/-])/g;
const HOUR = 60 * 60;

function signature(id: string, owner: number, until: number) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is required to share files");
  return createHmac("sha256", secret)
    .update(`genyxo-media-v1\n${id}\n${owner}\n${until}`)
    .digest("base64url");
}

export function mediaLink(id: string, owner: number, now = Date.now()) {
  const until = (Math.floor(now / 1000 / HOUR) + 2) * HOUR;
  return `${PATH}${id}?until=${until}&key=${signature(id, owner, until)}`;
}

export const withMediaLinks = (text: string, owner: number) =>
  text.replace(LINK, (_path, id: string) => mediaLink(id, owner));

export function mediaLinkValid(
  id: string,
  owner: number,
  until: unknown,
  key: unknown,
  now = Date.now(),
) {
  const end = Number(until);
  if (!Number.isInteger(end) || end * 1000 < now || typeof key !== "string")
    return false;
  const expected = Buffer.from(signature(id, owner, end));
  const given = Buffer.from(key);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
