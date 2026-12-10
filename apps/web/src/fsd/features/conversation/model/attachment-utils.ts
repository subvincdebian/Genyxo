export interface AttachmentLike {
  name?: string;
  fileName?: string;
  type?: string;
  mimeType?: string;
  size?: number;
  data?: string;
  url?: string;
  content?: string;
}

const EXTENSION_MIME_MAP: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  xml: "application/xml",
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  ts: "text/typescript",
  tsx: "text/typescript",
  jsx: "text/javascript",
  py: "text/x-python",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
};

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "csv", "json", "xml", "html", "css", "js", "ts", "tsx", "jsx",
  "py", "java", "go", "rs", "c", "cpp", "h", "hpp", "sh", "yaml", "yml",
  "toml", "ini", "sql", "log", "env",
]);

const SPREADSHEET_EXTENSIONS = new Set(["xlsx", "xls", "ods", "csv"]);

export function getAttachmentName(file: AttachmentLike | File | null | undefined): string {
  if (!file) return "file";
  if ("name" in file && typeof file.name === "string" && file.name.trim()) {
    return file.name.trim();
  }
  if ("fileName" in file && typeof file.fileName === "string" && file.fileName.trim()) {
    return file.fileName.trim();
  }
  return "file";
}

export function getAttachmentExtension(file: AttachmentLike | File | null | undefined): string {
  const name = getAttachmentName(file);
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
}

export function inferAttachmentMime(file: AttachmentLike | File | null | undefined): string {
  const ext = getAttachmentExtension(file);
  return EXTENSION_MIME_MAP[ext] ?? "application/octet-stream";
}

export function getAttachmentMime(file: AttachmentLike | File | null | undefined): string {
  if (!file) return "application/octet-stream";
  if ("type" in file && typeof file.type === "string" && file.type.trim()) {
    return file.type.trim();
  }
  if ("mimeType" in file && typeof file.mimeType === "string" && file.mimeType.trim()) {
    return file.mimeType.trim();
  }
  return inferAttachmentMime(file);
}

export function getAttachmentSize(file: AttachmentLike | File | null | undefined): number {
  if (!file) return 0;
  return typeof file.size === "number" && Number.isFinite(file.size) ? file.size : 0;
}

export function isDocxFile(file: AttachmentLike | File | null | undefined): boolean {
  const ext = getAttachmentExtension(file);
  const mime = getAttachmentMime(file);
  return (
    ext === "docx" ||
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );
}

export function isTextLikeFile(file: AttachmentLike | File | null | undefined): boolean {
  const mime = getAttachmentMime(file);
  if (mime.startsWith("text/") || mime === "application/json" || mime === "application/xml") {
    return true;
  }
  return TEXT_EXTENSIONS.has(getAttachmentExtension(file));
}

export function isSpreadsheetFile(file: AttachmentLike | File | null | undefined): boolean {
  return SPREADSHEET_EXTENSIONS.has(getAttachmentExtension(file));
}

export function canSendInlineToAI(file: AttachmentLike | File | null | undefined): boolean {
  const mime = getAttachmentMime(file);
  return (
    mime.startsWith("image/") ||
    mime === "application/pdf" ||
    isTextLikeFile(file) ||
    isDocxFile(file)
  );
}

export function getAttachmentKind(
  file: AttachmentLike | File | null | undefined,
): "image" | "pdf" | "spreadsheet" | "document" | "text" | "binary" {
  const mime = getAttachmentMime(file);
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf") return "pdf";
  if (isSpreadsheetFile(file)) return "spreadsheet";
  if (isDocxFile(file)) return "document";
  if (isTextLikeFile(file)) return "text";
  return "binary";
}

export function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToText(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}
