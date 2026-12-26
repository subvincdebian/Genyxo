import { encode, mimeOf, readAttachment, TOTAL_LIMIT } from "./attachments.ts";
import type { Row } from "./values.ts";

const recorded = new Set([
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
  "audio/mp4",
]);
const TEXT_LIMIT = 100_000;

export async function readUpload(file: File): Promise<Row | null> {
  const name = file.name.slice(-255);
  if (file.type.startsWith("image/")) {
    const read = await readAttachment(file);
    return typeof read === "string" || !read.mime_type.startsWith("image/")
      ? null
      : {
          name: read.name,
          type: "image",
          data: read.data,
          mime_type: read.mime_type,
        };
  }
  if (!file.size || file.size > TOTAL_LIMIT) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (recorded.has(file.type))
    return {
      name,
      type: file.type.split("/")[0],
      data: encode(bytes),
      mime_type: file.type,
    };
  if (mimeOf(file.name, file.type, bytes) !== "text/plain") return null;
  const content = new TextDecoder().decode(bytes);
  return content.length > TEXT_LIMIT || !content.trim()
    ? null
    : { name, type: "document", content };
}
