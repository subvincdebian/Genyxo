const DATA_URL =
  /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/;

/**
 * What clients receive for a stored avatar. An uploaded image is kept in the
 * database as a data URL that can weigh megabytes; clients get a short,
 * versioned URL instead and the browser caches the image itself. Remote
 * avatars (Google, https) pass through unchanged.
 */
export function avatarReference(avatar?: string | null): string | null {
  if (!avatar) return null;
  if (!avatar.startsWith("data:")) return avatar;
  return `/api/profile/avatar?v=${contentVersion(avatar)}`;
}

/**
 * A cache-busting version of the image that changes whenever the image does.
 * Not a security boundary (the image is the user's own), so a fast checksum
 * is enough: two 32-bit FNV-1a lanes, the second seeded differently, give 64
 * bits without a cryptographic hash.
 */
function contentVersion(value: string) {
  let first = 0x811c9dc5;
  let second = 0x050c5d1f;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x01000193) >>> 0;
  }
  return (
    first.toString(16).padStart(8, "0") + second.toString(16).padStart(8, "0")
  );
}
/** Decodes a stored data-URL avatar, or null when it is not a safe image. */
export function decodeAvatar(avatar?: string | null) {
  const match = avatar ? DATA_URL.exec(avatar) : null;
  if (!match) return null;
  return {
    type: match[1] === "image/jpg" ? "image/jpeg" : match[1],
    body: Buffer.from(match[2], "base64"),
  };
}

const REMOTE_HOST =
  /^(?:[a-z0-9-]+\.googleusercontent\.com|platform-lookaside\.fbsbx\.com)$/;
const REMOTE_TYPE = /^image\/(?:png|jpeg|webp|gif)$/;
const REMOTE_BYTES = 2 * 1024 * 1024;
const REMOTE_TIMEOUT_MS = 5_000;

export async function remoteAvatar(avatar?: string | null) {
  const url = avatar && URL.canParse(avatar) ? new URL(avatar) : null;
  if (
    !url ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !REMOTE_HOST.test(url.hostname)
  )
    return null;
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS),
  });
  const type = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!response.ok || !response.body || !REMOTE_TYPE.test(type)) {
    await response.body?.cancel();
    return null;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > REMOTE_BYTES) return null;
    chunks.push(chunk);
  }
  return { type, body: Buffer.concat(chunks) };
}
