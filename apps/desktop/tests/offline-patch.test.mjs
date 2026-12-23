import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import {
  compareLocalText, COPY_PATH, MAX_TEXT_BYTES, MAX_TEXT_LINES, visibleDiffText, withinTextLimit,
} from "../src/offline-patch/comparison.ts";

test("the explicit text snapshots yield a selective patch copy and reject stale edits on either side", () => {
  const before = Array.from({ length: 20 }, (_, i) => "line " + (i + 1)).join("\n") + "\n";
  const after = before.replace("line 2\n", "two\nextra\n").replace("line 19\n", "nineteen\n");
  const comparison = compareLocalText(before, after);
  assert.equal(comparison.hunks.length, 2);
  assert.equal(comparison.copySelected(before, after, []), "");
  const copy = comparison.copySelected(before, after, [comparison.hunks[1]]);
  assert.ok(copy.startsWith(`diff --git a/${COPY_PATH} b/${COPY_PATH}\n`));
  assert.match(copy, /^\+nineteen$/mu);
  assert.doesNotMatch(copy, /^\+extra$/mu);
  assert.throws(() => comparison.copySelected(before + "changed", after, comparison.hunks), { code: "stale" });
  assert.throws(() => comparison.copySelected(before, after + "changed", comparison.hunks), { code: "stale" });
  assert.throws(() => comparison.copySelected(before, after, compareLocalText(before, after).hunks), /immutable review/);
});

test("byte and line bounds, empty texts, malformed text and invisible characters", () => {
  assert.ok(withinTextLimit("🧪".repeat(MAX_TEXT_BYTES / 4)));
  assert.ok(!withinTextLimit("🧪".repeat(MAX_TEXT_BYTES / 4 + 1)));
  assert.throws(() => compareLocalText("", "x".repeat(MAX_TEXT_BYTES + 1)), { code: "size" });
  assert.throws(() => compareLocalText("x\n".repeat(MAX_TEXT_LINES + 1), ""), { code: "lines" });
  assert.equal(compareLocalText("x\n".repeat(MAX_TEXT_LINES), "x\n".repeat(MAX_TEXT_LINES)).hunks.length, 0);
  assert.equal(compareLocalText("", "").hunks.length, 0);
  assert.equal(compareLocalText("", "one").hunks[0].lines[0].ending, "none");
  for (const invalid of ["a\0b", "\ud800", "<<<<<<< HEAD\nold\n", "a\rbroken"]) {
    assert.throws(() => compareLocalText(invalid, "new"), { code: "format" });
  }
  assert.equal(visibleDiffText("word\u202E.ts"), "word\\u{202E}.ts");
});

test("standalone React controls and actual diff rows render accessible plain text without opening a window", async () => {
  const component = new URL("../src/offline-patch/OfflinePatch.tsx", import.meta.url);
  const css = new URL("../src/offline-patch/offline-patch.css", import.meta.url);
  const hooks = registerHooks({
    load(url, ctx, next) {
      if (url === component.href) {
        const input = readFileSync(component, "utf8");
        const { outputText } = ts.transpileModule(input, {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
        });
        return { format: "module", source: outputText, shortCircuit: true };
      }
      if (url === css.href) return { format: "module", source: "export {};", shortCircuit: true };
      return next(url, ctx);
    },
  });
  try {
    const { OfflinePatch, OfflinePatchLines } = await import(component.href);
    const initial = renderToStaticMarkup(createElement(OfflinePatch, { language: "ru" }));
    assert.match(initial, /Сравнить тексты/u);
    assert.match(initial, /Репозиторий не открывается/u);
    const ids = Array.from(initial.matchAll(/<textarea id="([^"]+)"/gu), m => m[1]);
    assert.equal(ids.length, 2);
    for (const id of ids) assert.ok(initial.includes(`for="${id}"`));
    assert.doesNotMatch(initial, /type="file"|Скопировать патч/u);
    const result = compareLocalText("old\n", "<b>new🧪</b>");
    const rows = renderToStaticMarkup(createElement(OfflinePatchLines, { language: "en", lines: result.hunks[0].lines }));
    assert.match(rows, /Read-only line comparison/u);
    assert.match(rows, /− Removed/u);
    assert.match(rows, /\+ Added/u);
    assert.match(rows, /&lt;b&gt;new🧪&lt;\/b&gt;/u);
    assert.match(rows, /No final newline/u);
    assert.doesNotMatch(rows, /<b>/u);
  } finally {
    hooks.deregister();
  }
});
