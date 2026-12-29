import assert from "node:assert/strict";
import test from "node:test";
import { canvasDocument } from "./canvas.ts";

const page = (lines) => Array.from({ length: lines }, (_, index) => `<p>${index}</p>`).join("\n");

test("only a substantial previewable block becomes a canvas document", () => {
  assert.equal(canvasDocument("Hello"), null);
  assert.equal(canvasDocument(`\`\`\`html\n${page(3)}\n\`\`\``), null);
  assert.equal(canvasDocument(`\`\`\`python\n${page(30)}\n\`\`\``), null);
  assert.deepEqual(canvasDocument(`Text\n\`\`\`html\n${page(12)}\n\`\`\``), { language: "html", content: page(12), lines: 12, named: false });
});

test("the longest block wins and a named file is marked", () => {
  const found = canvasDocument(`\`\`\`svg\n${page(12)}\n\`\`\`\n\`\`\`html file=index.html\n${page(20)}\n\`\`\``);
  assert.equal(found.language, "html");
  assert.equal(found.named, true);
});
