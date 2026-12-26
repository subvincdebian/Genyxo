export const MEDIA_URL_PREFIX = "/api/chat/media/";
export const DESKTOP_FILE = "desktop";
export const MAX_DOCUMENT_BYTES = 1_400_000;

const mimes: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  rtf: "application/rtf",
  epub: "application/epub+zip",
};
export const documentExtensions = [
  ...Object.keys(mimes),
  "csv",
  "tsv",
  "txt",
  "md",
  "html",
  "svg",
  "zip",
] as const;

const extensionOf = (name: string) =>
  /\.([a-z0-9]+)$/i.exec(name.trim())?.[1].toLowerCase() ?? "";

export const isLibraryDocument = (name: string) =>
  (documentExtensions as readonly string[]).includes(extensionOf(name));

export const documentMime = (name: string): string =>
  mimes[extensionOf(name)] ?? "text/plain";

const zipped = /^(?:docx|xlsx|pptx|odt|ods|odp|epub)$/;
const legacy = /^(?:doc|xls|ppt)$/;

export function looksLikeDocument(name: string, bytes: Buffer): boolean {
  const extension = extensionOf(name);
  const head = bytes.subarray(0, 8).toString("latin1");
  if (extension === "pdf") return head.startsWith("%PDF-");
  if (extension === "rtf") return head.startsWith("{\\rtf");
  if (zipped.test(extension)) return head.startsWith("PK\u0003\u0004");
  if (legacy.test(extension))
    return head === "\u00d0\u00cf\u0011\u00e0\u00a1\u00b1\u001a\u00e1";
  return /^(?:csv|tsv|txt|md)$/.test(extension) && !bytes.includes(0);
}
