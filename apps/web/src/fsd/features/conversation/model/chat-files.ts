import { readDocument } from "@/shared/lib/read-document";
import type { PendingAttachment } from "./conversation-store";

export const CHAT_FILES = 5;
const BODY_LIMIT = 4_000_000;

export type SentFile = { name: string; mime_type: string; size: number; data: string };

function shrink(file: File, side: number, quality: number) {
  return new Promise<Blob>((resolve) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    const finish = (blob: Blob) => { URL.revokeObjectURL(url); resolve(blob); };
    image.onerror = () => finish(file);
    image.onload = () => {
      const scale = Math.min(1, side / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => finish(blob || file), "image/webp", quality);
    };
    image.src = url;
  });
}

const base64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
  reader.onerror = () => reject(new Error("File read failed"));
  reader.readAsDataURL(blob);
});

export async function sentFiles(attachments: readonly PendingAttachment[]): Promise<SentFile[]> {
  const files: SentFile[] = [];
  for (const { file, name } of attachments) {
    if (!file) continue;
    if (file.type.startsWith("image/")) {
      const blob = await shrink(file, 1600, 0.82);
      files.push({ name, mime_type: blob.type || file.type, size: blob.size, data: await base64(blob) });
      continue;
    }
    const read = await readDocument(file);
    if (!read) throw new Error(name);
    files.push({ name, mime_type: read.mime_type, size: read.size, data: read.data });
  }
  if (files.reduce((sum, file) => sum + file.data.length, 0) > BODY_LIMIT) throw new Error(files.map((file) => file.name).join(", "));
  return files;
}
