import assert from "node:assert/strict";
import { test } from "node:test";
import {
  gapAfter,
  gapBefore,
  gapRows,
  linesOf,
  newFile,
  readDiff,
} from "../src/workspace/diff-rows.ts";

const source = [
  "diff --git a/a.ts b/a.ts",
  "--- a/a.ts",
  "+++ b/a.ts",
  "@@ -3,3 +3,4 @@ function name() {",
  " three",
  '-return "Genyxo Desktop";',
  '+return "Genyxo";',
  "+added",
  " five",
  "@@ -9 +10 @@",
  "--- old",
  "+++ new",
  "\\ No newline at end of file",
  "",
].join("\n");

test("numbers both sides of a change", () => {
  const { parts, binary } = readDiff(source);
  assert.equal(binary, false);
  assert.deepEqual(
    parts[0].rows.map(({ kind, before, after }) => [kind, before, after]),
    [
      ["same", 3, 3],
      ["remove", 4, null],
      ["add", null, 4],
      ["add", null, 5],
      ["same", 5, 6],
    ],
  );
  assert.deepEqual(
    parts[1].rows.map(({ kind, text }) => [kind, text]),
    [
      ["remove", "-- old"],
      ["add", "++ new"],
    ],
  );
});

test("marks only the words that differ in a replaced line", () => {
  const [{ rows }] = readDiff(
    '@@ -1 +1 @@\n-return "Genyxo Desktop";\n+return "Genyxo App";\n',
  ).parts;
  const cut = ({ text, mark }) => text.slice(...mark);
  assert.deepEqual(rows.map(cut), ["Desktop", "App"]);
  const [other] = readDiff("@@ -1 +1 @@\n-one two\n+7 + 8 = 15\n").parts;
  assert.ok(other.rows.every((row) => !row.mark));
});

test("finds the hidden lines around the changes", () => {
  const diff = readDiff(source);
  assert.deepEqual(gapBefore(diff, 0), { before: 1, after: 1, count: 2 });
  assert.deepEqual(gapBefore(diff, 1), { before: 6, after: 7, count: 3 });
  assert.deepEqual(gapAfter(diff, 12), { before: 10, after: 11, count: 2 });
  assert.equal(gapAfter(diff, 10), null);
  const rows = gapRows(gapBefore(diff, 0), ["one", "two", "three"]);
  assert.deepEqual(
    rows.map(({ before, after, text }) => [before, after, text]),
    [
      [1, 1, "one"],
      [2, 2, "two"],
    ],
  );
});

test("shows a new file as added lines without gaps", () => {
  const diff = newFile("one\r\ntwo\r\n");
  assert.deepEqual(
    diff.parts[0].rows.map(({ after, text }) => [after, text]),
    [
      [1, "one"],
      [2, "two"],
    ],
  );
  assert.equal(gapBefore(diff, 0), null);
  assert.equal(gapAfter(diff, linesOf("one\r\ntwo\r\n").length), null);
  assert.deepEqual(newFile("").parts, []);
});

test("handles binary, deleted and created files", () => {
  assert.equal(
    readDiff("Binary files a/x.png and b/x.png differ\n").binary,
    true,
  );
  const deleted = readDiff("@@ -1,2 +0,0 @@\n-one\n-two\n");
  assert.equal(gapBefore(deleted, 0), null);
  const created = readDiff("@@ -0,0 +1 @@\n+one\n");
  assert.equal(gapBefore(created, 0), null);
  assert.deepEqual(readDiff("").parts, []);
});
