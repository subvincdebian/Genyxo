import { inflateRawSync } from "zlib";

const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

export function withoutTags(text: string, replacement: string): string {
  let out = "";
  let from = 0;
  for (;;) {
    const open = text.indexOf("<", from);
    const close = open < 0 ? -1 : text.indexOf(">", open);
    if (close < 0) return out + text.slice(from);
    out += text.slice(from, open) + replacement;
    from = close + 1;
  }
}

export function withoutBlocks(text: string, name: string): string {
  const lower = text.toLowerCase();
  const end = `</${name}>`;
  let out = "";
  let from = 0;
  for (;;) {
    const open = lower.indexOf(`<${name}`, from);
    if (open < 0) return out + text.slice(from);
    out += `${text.slice(from, open)} `;
    const close = lower.indexOf(end, open);
    if (close < 0) return out;
    from = close + end.length;
  }
}

export function htmlText(html: string): string {
  const visible = withoutBlocks(withoutBlocks(html, "script"), "style");
  return withoutTags(visible, " ").split(/\s+/).join(" ").trim();
}

export function docxText(buffer: Buffer, maxChars: number): string {
  let offset = 0;
  while (offset + 30 < buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const compression = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer
      .subarray(offset + 30, offset + 30 + nameLen)
      .toString("utf8");
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compressedSize;
    if (name === "word/document.xml" && dataEnd <= buffer.length) {
      const raw = buffer.subarray(dataStart, dataEnd);
      const xml = (
        compression === 8
          ? inflateRawSync(raw, { maxOutputLength: MAX_DOCUMENT_BYTES })
          : raw
      ).toString("utf8");
      return withoutTags(xml.split("<w:p").join("\n<w:p"), "")
        .split("\n")
        .map((line) => line.trimEnd())
        .filter(Boolean)
        .join("\n")
        .trim()
        .slice(0, maxChars);
    }
    offset = dataEnd;
  }
  return "";
}
