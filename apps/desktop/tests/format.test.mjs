import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  copyable,
  diffKind,
  fileName,
  tidyJson,
} from "../src/workspace/code-info.ts";
import {
  parseInline,
  parseMarkdown,
  plainText,
  safeLink,
  settle,
  splitBlocks,
} from "../src/workspace/markdown-parser.ts";
import {
  isNumeric,
  readCsv,
  readNumber,
  sortOrder,
  toCsv,
  toTsv,
} from "../src/workspace/table-data.ts";
import { richHtml } from "../src/workspace/rich-copy.ts";

const sample = (
  await readFile(new URL("./format-sample.md", import.meta.url), "utf8")
).replace(/\r\n/g, "\n");
const kinds = (source) => parseMarkdown(source).map((block) => block.kind);
const text = (source) => plainText(parseInline(source));

test("the big sample gives every kind of block", () => {
  const found = new Set(kinds(sample));
  for (const kind of ["heading", "list", "quote", "callout", "code", "table"])
    assert.ok(found.has(kind), kind);
  assert.equal(
    parseMarkdown(sample).filter((block) => block.kind === "callout").length,
    5,
  );
  assert.deepEqual(kinds(splitBlocks(sample).join("\n\n")), kinds(sample));
});

test("money stays text while formulas are read", () => {
  assert.equal(text("costs $5 and $10"), "costs $5 and $10");
  assert.ok(parseInline("so $x^2$ grows").some((node) => node.kind === "math"));
});

test("unsafe links and HTML never become markup", () => {
  assert.equal(safeLink("javascript:alert(1)"), null);
  assert.equal(safeLink("data:text/html,x"), null);
  assert.doesNotMatch(richHtml("<script>alert(1)</script>"), /<script/i);
  assert.doesNotMatch(richHtml('<img src=x onerror="a()">'), /<img/i);
});

test("a growing answer never fails to parse and ends as written", () => {
  for (let end = 0; end <= sample.length; end += 7)
    parseMarkdown(settle(sample.slice(0, end)));
  assert.deepEqual(parseMarkdown(settle(sample)), parseMarkdown(sample));
  assert.equal(text(settle("Now **bold")), "Now bold");
  assert.equal(settle("Press <kbd>Ctrl"), "Press <kbd>Ctrl</kbd>");
  assert.equal(settle("Press <kbd>"), "Press ");
});

test("numbers, sorting and spreadsheets", () => {
  assert.equal(readNumber("1 234,5"), 1234.5);
  assert.equal(readNumber("−12%"), -12);
  assert.ok(isNumeric(["9", "49", "1 000"]));
  assert.ok(!isNumeric(["почта", "чат"]));
  assert.deepEqual(sortOrder(["10", "9", "100"], "ascending"), [1, 0, 2]);
  const rows = [
    ["город", "жители"],
    ["Киев, UA", "2952000"],
    ['он "Лев"', "1"],
  ];
  assert.deepEqual(readCsv(toCsv(rows).replace(/^\uFEFF/, "")), rows);
  assert.equal(toTsv([["a", "b"]]), "a\tb");
});

test("code copies what a person would run", () => {
  assert.equal(
    copyable("$ pnpm build\ndone in 2 s\n$ pnpm start", "bash"),
    "pnpm build\npnpm start",
  );
  assert.equal(copyable("const cost = `$ 5`;", "ts"), "const cost = `$ 5`;");
  assert.equal(fileName("ts", "src/orders/total.ts"), "total.ts");
  assert.equal(tidyJson('{"a":', "json"), '{"a":');
  assert.equal(diffKind("+ added"), "add");
  assert.equal(diffKind("@@ -1 +1 @@"), "hunk");
});

test("a copied answer keeps its formatting", () => {
  const html = richHtml(
    "# Title\n\n**bold** and `code`\n\n| A | B |\n|---|---|\n| 1 | 2 |",
  );
  for (const tag of ["<h1", "<b>bold</b>", "<code", "<table", "<td"])
    assert.ok(html.includes(tag), tag);
});
