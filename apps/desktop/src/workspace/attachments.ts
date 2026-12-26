import type { TurnFile } from "./api.ts";

export const MESSAGE_LIMIT = 2_000;
export const FILES_LIMIT = 20;
export const TOTAL_LIMIT = 1_400_000;
const IMAGE_EDGE = 1_600;
const kept = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export type AttachmentError = "large" | "unsupported" | "count";

export function encode(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

export function blobOf(url: string): Blob {
  const [head, data] = url.split(",", 2);
  return new Blob(
    [Uint8Array.from(atob(data ?? ""), (char) => char.charCodeAt(0))],
    { type: /^data:([^;,]+)/.exec(head)?.[1] ?? "application/octet-stream" },
  );
}
export function textFile(name: string, content: string): TurnFile {
  const bytes = new TextEncoder().encode(content);
  return {
    name,
    mime_type: "text/plain",
    data: encode(bytes),
    size: bytes.length,
  };
}

const extensions: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export function mimeOf(name: string, declared: string, bytes: Uint8Array) {
  const known =
    extensions[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? declared;
  if (kept.has(known)) return known;
  if (bytes.subarray(0, 8_192).includes(0)) return null;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return "text/plain";
  } catch {
    return null;
  }
}

async function shrink(file: File): Promise<Uint8Array | null> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return null;
  const scale = Math.min(1, IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(bitmap.width * scale)),
    Math.max(1, Math.round(bitmap.height * scale)),
  );
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await canvas.convertToBlob({
    type: "image/jpeg",
    quality: 0.85,
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function pictureData(file: File): Promise<string | null> {
  const ready =
    file.size <= 400_000 && /^image\/(?:png|jpeg)$/.test(file.type)
      ? new Uint8Array(await file.arrayBuffer())
      : await shrink(file);
  return ready && ready.length <= TOTAL_LIMIT ? encode(ready) : null;
}

export async function readAttachment(
  file: File,
): Promise<TurnFile | AttachmentError> {
  if (file.type.startsWith("image/") && file.size > 400_000) {
    const bytes = await shrink(file);
    if (!bytes) return "unsupported";
    return bytes.length > TOTAL_LIMIT
      ? "large"
      : {
          name: file.name.replace(/\.\w+$/, "") + ".jpg",
          mime_type: "image/jpeg",
          data: encode(bytes),
          size: bytes.length,
        };
  }
  if (file.size > TOTAL_LIMIT) return "large";
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = mimeOf(file.name, file.type, bytes);
  return mime
    ? {
        name: file.name.slice(-255),
        mime_type: mime,
        data: encode(bytes),
        size: bytes.length,
      }
    : "unsupported";
}

export function fits(files: readonly TurnFile[]): AttachmentError | null {
  if (files.length > FILES_LIMIT) return "count";
  return files.reduce((total, file) => total + file.size, 0) > TOTAL_LIMIT
    ? "large"
    : null;
}
