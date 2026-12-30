import {
  ageCodeFiles,
  CODE_GUIDE,
  CODE_RESULTS,
  lostGuide,
  outlineOf,
  readFilePart,
  shortenFile,
} from "./file-notes";

const filler = "Ordinary words about nothing in particular. ".repeat(60);
const book = [
  "# Contract",
  filler,
  "## Delivery",
  `The parcel leaves Odesa on Friday. ${filler}`,
  "## Payment",
  `The invoice is due within thirty days. ${filler}`,
  filler.repeat(4),
].join("\n");
const file = {
  name: "contract.md",
  mime_type: "text/markdown",
  extracted_text: book,
  data: "eA==",
};

describe("files read once", () => {
  it("keeps the outline and the parts a question is about", () => {
    expect(outlineOf(book)).toBe("# Contract\n## Delivery\n## Payment");
    const short = shortenFile(file, "When is the invoice due?");
    expect(short.data).toBeUndefined();
    expect(short.extracted_text!.length).toBeLessThan(book.length / 2);
    expect(short.extracted_text).toContain("due within thirty days");
    expect(short.extracted_text).toContain("genyxo_read_file");
    expect(file.extracted_text).toBe(book);
  });

  it("leaves small files and code work alone", () => {
    const small = { ...file, extracted_text: "short" };
    expect(shortenFile(small, "x")).toBe(small);
    const results = { ...file, name: CODE_RESULTS };
    expect(shortenFile(results, "x")).toBe(results);
  });

  it("reads another part by words or by position", () => {
    expect(readFilePart([file], { name: "CONTRACT", find: "Odesa" })).toEqual(
      expect.objectContaining({ parts: expect.stringContaining("Odesa") }),
    );
    const first = readFilePart([file], { name: "contract.md" });
    expect(first).toEqual(expect.objectContaining({ from: 0, next: 9_000 }));
    expect(readFilePart([file], { name: "contract.md", from: 1e9 })).toEqual(
      expect.objectContaining({ text: "" }),
    );
    expect(readFilePart([file], { name: "other" })).toEqual(
      expect.objectContaining({ files: ["contract.md"] }),
    );
  });

  it("sends one guide and shortens old command results", () => {
    const step = (index: number) => ({
      files: [
        { name: CODE_GUIDE, mime_type: "text/plain", extracted_text: "guide" },
        {
          name: CODE_RESULTS,
          mime_type: "text/plain",
          extracted_text: `${index}${"r".repeat(5_000)}`,
        },
      ],
    });
    const messages = [0, 1, 2, 3, 4, 5].map(step);
    expect(lostGuide(messages)).toBe(false);
    ageCodeFiles(messages);
    const guides = messages.flatMap(({ files }) =>
      files.filter(({ name }) => name === CODE_GUIDE),
    );
    expect(guides).toHaveLength(1);
    expect(messages[5].files).toHaveLength(2);
    expect(lostGuide(messages.slice(0, 3))).toBe(true);
    expect(lostGuide([{ files: null }])).toBe(false);
    const sizes = messages.map(
      ({ files }) =>
        files.find(({ name }) => name === CODE_RESULTS)!.extracted_text.length,
    );
    expect(sizes.slice(2)).toEqual([5_001, 5_001, 5_001, 5_001]);
    expect(Math.max(...sizes.slice(0, 2))).toBeLessThan(1_000);
  });
});
