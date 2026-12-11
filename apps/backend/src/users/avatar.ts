import { createHash } from "crypto";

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
  const version = createHash("sha256")
    .update(avatar)
    .digest("hex")
    .slice(0, 16);
  return `/api/profile/avatar?v=${version}`;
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
