import { replaceTags } from "../../common/plain-text";
import { htmlToText } from "../../common/html-text";
import { BadRequestException } from "@nestjs/common";
import { inflateRawSync } from "zlib";

// Read only the document XML, using central-directory lengths (Word may use
// data descriptors). Never unpack paths, evaluate XML entities, or fetch URLs.
export function extractDocxText(bytes: Buffer, limit = 45000): string {
  try {
    const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0 || end + 22 > bytes.length) throw new Error();
    let cursor = bytes.readUInt32LE(end + 16);
    const count = bytes.readUInt16LE(end + 10);
    if (count > 5000) throw new Error();
    for (let i = 0; i < count; i++) {
      if (bytes.readUInt32LE(cursor) !== 0x02014b50) throw new Error();
      const flags = bytes.readUInt16LE(cursor + 8);
      const method = bytes.readUInt16LE(cursor + 10);
      const size = bytes.readUInt32LE(cursor + 20);
      const expanded = bytes.readUInt32LE(cursor + 24);
      const length = bytes.readUInt16LE(cursor + 28);
      const extra = bytes.readUInt16LE(cursor + 30);
      const comment = bytes.readUInt16LE(cursor + 32);
      const local = bytes.readUInt32LE(cursor + 42);
      const name = bytes
        .subarray(cursor + 46, cursor + 46 + length)
        .toString("utf8");
      cursor += 46 + length + extra + comment;
      if (name !== "word/document.xml") continue;
      if (
        flags & 1 ||
        expanded > Math.max(1000000, limit * 4) ||
        size > 5000000 ||
        bytes.readUInt32LE(local) !== 0x04034b50
      )
        throw new Error();
      const start =
        local +
        30 +
        bytes.readUInt16LE(local + 26) +
        bytes.readUInt16LE(local + 28);
      if (start + size > bytes.length) throw new Error();
      const packed = bytes.subarray(start, start + size);
      const xml = (
        method === 0
          ? packed
          : method === 8
            ? inflateRawSync(packed, {
                maxOutputLength: Math.max(1000000, limit * 4),
              })
            : Buffer.alloc(0)
      ).toString("utf8");
      if (!xml || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error();
      // Word breaks and paragraphs first, then the shared tag and entity pass.
      return htmlToText(
        replaceTags(xml, (tag) =>
          /^<w:(?:br|tab)\b/.test(tag) ? " " : tag === "</w:p>" ? "\n" : "",
        ),
      ).slice(0, limit);
    }
  } catch {
    throw new BadRequestException(
      "The DOCX file is corrupt, encrypted, or too large to extract",
    );
  }
  throw new BadRequestException("The DOCX file has no document text");
}
