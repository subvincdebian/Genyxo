import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "../src/workspace/markdown-parser.ts";

const wordy = String.raw`$$
\begin{array}{|c|l|l|}
\hline
\text{№} & \text{Белые} & \textbf{Чёрные} \\ \hline
1 & \text{e4 (100\%)} & \text{c5} \\ \hline
2 & \text{Nf3} & x^2 \\ \hline
\end{array}
$$`;
const words = (cell) =>
  cell.map((node) => node.text ?? node.tex ?? words(node.children)).join("");

test("a table of words written as a formula becomes a real table", () => {
  const [table, ...rest] = parseMarkdown(wordy);
  assert.equal(rest.length, 0);
  assert.equal(table.kind, "table");
  assert.deepEqual(table.align, ["center", null, null]);
  assert.deepEqual(table.head.map(words), ["№", "Белые", "Чёрные"]);
  assert.equal(table.head[2][0].kind, "strong");
  assert.deepEqual(
    table.rows.map((row) => row.map(words)),
    [
      ["1", "e4 (100%)", "c5"],
      ["2", "Nf3", "x^2"],
    ],
  );
  assert.equal(table.rows[1][2][0].kind, "math");
});

test("a half-written table shows the finished rows", () => {
  const [table] = parseMarkdown(wordy.slice(0, wordy.indexOf("2 & ")));
  assert.equal(table.kind, "table");
  assert.equal(table.rows.length, 1);
});

test("a real matrix stays a formula", () => {
  for (const tex of [
    String.raw`$$\begin{array}{cc} a & b \\ c & d \end{array}$$`,
    String.raw`$$f(x)=\begin{cases} 1 & \text{if } x>0 \\ 0 & \text{else} \end{cases}$$`,
    String.raw`$$\begin{array}{l|l} x^2 & \text{even} \\ x^3 & y \\ x & y \end{array}$$`,
  ])
    assert.equal(parseMarkdown(tex)[0].kind, "math");
});
