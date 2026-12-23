import test from "node:test";
import assert from "node:assert/strict";
import {
  validateAppearance,
  defaults,
  choices,
} from "../src/p02/preferences.ts";
import { catalog } from "../src/p02/catalog.ts";
import { initial, navigate, isAction } from "../src/history.ts";
test("settings catalog has all stable unique IDs and both translations, without synthetic values", () => {
  assert.equal(catalog.length, 181);
  assert.equal(new Set(catalog.map((x) => x[0])).size, 181);
  assert.equal(new Set(catalog.map((x) => x[1])).size, 13);
  assert(
    catalog.every(
      ([id, sec, en, ru]) =>
        /^S(?:4[5-9]|5[0-7])\.\d+$/.test(id) && sec && en && ru,
    ),
  );
});
test("appearance only accepts documented literals and discards additional fields", () => {
  assert.deepEqual(
    validateAppearance({
      theme: "alert(1)",
      font: 3,
      zoom: 500,
      session: "secret",
    }),
    defaults,
  );
  for (const [k, values] of Object.entries(choices))
    for (const v of values) assert.equal(validateAppearance({ [k]: v })[k], v);
  assert.deepEqual(validateAppearance(null), defaults);
});
test("mode navigation restores history without extending the native command allowlist", () => {
  let h = navigate(initial, "code");
  h = navigate(h, "desktop");
  h = navigate(h, "back");
  assert.equal(h.pages[h.index], "code");
  assert.equal(isAction("code"), false);
});
