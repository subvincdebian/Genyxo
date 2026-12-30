import assert from "node:assert/strict";
import test from "node:test";
import { ReadLog, tidyOutput } from "../src/workspace/code-output.ts";

const esc = String.fromCharCode(27);

test("command output loses colours, progress and repeats but no facts", () => {
  assert.equal(
    tidyOutput(
      `${esc}[32mok${esc}[0m\r\n10%\r50%\r100%\n${"tick\n".repeat(5)}\n\n\nend\n`,
    ),
    "ok\n100%\ntick\n[the line above 4 more times]\n\nend",
  );
});

test("long output keeps its start, its end and every notable line", () => {
  const lines = Array.from({ length: 3000 }, (_, index) => `line ${index}`);
  lines[1500] = "src/a.ts: error TS2322";
  const short = tidyOutput(lines.join("\n"));
  assert.ok(short.length < 10_500);
  assert.ok(short.startsWith("line 0\n"));
  assert.ok(short.endsWith("line 2999"));
  assert.match(short, /error TS2322/);
  assert.match(short, /lines left out/);
});

test("a file read twice in a row is not sent again, a changed one is", () => {
  const log = new ReadLog();
  const text = "x".repeat(500);
  assert.equal(log.fresh("a", "f", text, 2), text);
  assert.match(log.fresh("a", "f", text, 4), /unchanged/);
  assert.equal(log.fresh("a", "f", text, 6), text);
  assert.equal(log.fresh("a", "f", `${text}y`, 8), `${text}y`);
  assert.equal(log.fresh("a", "f", `${text}y`, 20), `${text}y`);
  assert.equal(log.fresh("b", "f", text, 9), text);
  log.forget("b");
  assert.equal(log.fresh("b", "f", text, 10), text);
});
