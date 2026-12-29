import { BadRequestException } from "@nestjs/common";
import {
  documentMime,
  looksLikeDocument,
  MAX_DOCUMENT_BYTES,
} from "../chat/library-files";

export const MAX_SUPPORT_FILES = 3;

export interface SupportUpload {
  name: string;
  data: string;
}

export interface ReadyFile {
  name: string;
  mimeType: string;
  bytes: Buffer;
}

function pictureType(bytes: Buffer) {
  const head = bytes.subarray(0, 12).toString("latin1");
  if (head.startsWith("\u0089PNG\r\n")) return "image/png";
  if (head.startsWith("\u00ff\u00d8\u00ff")) return "image/jpeg";
  if (/^GIF8[79]a/.test(head)) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP")
    return "image/webp";
  return null;
}

export function readSupportFiles(files: SupportUpload[] = []): ReadyFile[] {
  const ready = files.map(({ name, data }) => {
    const bytes = Buffer.from(data, "base64");
    const clean = name
      .replace(/[\p{Cc}\p{Cf}/\\]/gu, " ")
      .trim()
      .slice(0, 200);
    const picture = pictureType(bytes);
    if (
      !clean ||
      !bytes.length ||
      (!picture && !looksLikeDocument(clean, bytes))
    )
      throw new BadRequestException(
        "Attach a picture, PDF, office document or text file.",
      );
    return { name: clean, mimeType: picture ?? documentMime(clean), bytes };
  });
  const size = ready.reduce((sum, file) => sum + file.bytes.length, 0);
  if (size > MAX_DOCUMENT_BYTES)
    throw new BadRequestException("Attachments can be up to 1.4 MB together.");
  return ready;
}
