// Explicit, user-chosen single file only. Content never leaves this window.
export type LocalFile = { name: string; text: string; shortened: boolean };
const LIMIT = 512 * 1024,
  PREVIEW = 48 * 1024;
function bounded(text: string, limit: number) {
  if (text.length <= limit) return text;
  const part = text.slice(0, limit);
  const n = part.charCodeAt(part.length - 1);
  return n >= 0xd800 && n <= 0xdbff ? part.slice(0, -1) : part;
}
export async function readMenuFile(file: File): Promise<LocalFile> {
  const name = bounded(
    Array.from(file.name)
      .filter(
        (ch) =>
          ch.charCodeAt(0) >= 32 &&
          !(ch.charCodeAt(0) >= 127 && ch.charCodeAt(0) <= 159) &&
          !"/\\:".includes(ch) &&
          !/[\u202a-\u202e\u2066-\u2069]/u.test(ch),
      )
      .join(""),
    255,
  );
  if (
    !name ||
    !Number.isSafeInteger(file.size) ||
    file.size < 0 ||
    file.size > LIMIT
  )
    throw Error("size");
  if (
    !/\.(txt|md|rst|csv|tsv|json|ya?ml|toml|ini|xml|html?|css|[cm]?[jt]sx?|py|rs|c|h|cpp|hpp|java|go|patch|diff|log)$/i.test(
      name,
    ) &&
    !/^text\//i.test(file.type)
  )
    throw Error("type");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size || bytes.byteLength > LIMIT)
    throw Error("size");
  const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  for (let i = 0; i < content.length; i++) {
    const c = content.charCodeAt(i);
    if (c < 32 && c !== 9 && c !== 10 && c !== 13) throw Error("type");
  }
  return {
    name,
    text: bounded(content, PREVIEW),
    shortened: content.length > PREVIEW,
  };
}
