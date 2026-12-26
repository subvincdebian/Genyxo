import assert from "node:assert/strict";
import test from "node:test";
import { placeTip, splitTip } from "../src/workspace/tooltip-text.ts";

test("a shortcut at the end of a hint becomes its own key cap", () => {
  assert.deepEqual(splitTip("Show side panel (Ctrl+.)"), {
    text: "Show side panel",
    keys: "Ctrl+.",
  });
  assert.deepEqual(splitTip("Вернуть (Ctrl+Shift+Z)"), {
    text: "Вернуть",
    keys: "Ctrl+Shift+Z",
  });
  assert.deepEqual(splitTip("Report (draft)"), {
    text: "Report (draft)",
    keys: "",
  });
});
test("a hint stays inside the window and flips above at the bottom", () => {
  const tip = { width: 120, height: 28 };
  const room = { width: 800, height: 600 };
  const at = (left, top, beside = false) =>
    placeTip({ left, top, width: 32, height: 32 }, tip, room, beside);
  assert.deepEqual(at(400, 100), { left: 356, top: 139 });
  assert.equal(at(768, 0).left, 672);
  assert.equal(at(0, 100).left, 8);
  assert.ok(at(400, 565).top < 565 - 28);
  assert.equal(at(400, 100, true).left, 439);
});
