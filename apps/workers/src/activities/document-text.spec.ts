import { deflateRawSync } from "zlib";
import { docxText, htmlText } from "./document-text";

function docx(xml: string | Buffer) {
  const name = Buffer.from("word/document.xml");
  const data = deflateRawSync(Buffer.from(xml));
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(8, 8);
  header.writeUInt32LE(data.length, 18);
  header.writeUInt16LE(name.length, 26);
  return Buffer.concat([header, name, data]);
}

describe("document text", () => {
  it("reads paragraphs and pages", () => {
    expect(
      docxText(docx("<w:p a='1'><w:t>One</w:t></w:p>  \n<w:p>Two</w:p>"), 99),
    ).toBe("One\nTwo");
    expect(
      htmlText("<p>Hi</p><script>bad()</script> <b>there</b><style>x{}"),
    ).toBe("Hi there");
  });

  it("refuses a file that unpacks to more than the limit", () => {
    expect(() => docxText(docx(Buffer.alloc(51 * 1024 * 1024)), 99)).toThrow();
  });

  it("stays fast on text made to be slow", () => {
    const started = Date.now();
    for (const piece of ["<", " ", "<script", "<style>", "\n "])
      htmlText(piece.repeat(1_000_000));
    docxText(docx(" ".repeat(1_000_000)), 99);
    docxText(docx("<w:p".repeat(300_000)), 99);
    expect(Date.now() - started).toBeLessThan(4000);
  });
});
