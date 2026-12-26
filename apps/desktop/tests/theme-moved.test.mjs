import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const css = read("../src/workspace/workspace.css");
const theme = read("../src/workspace/theme.ts");
const site = read("../../web/src/fsd/shared/styles/theme.css");

test("the default theme has the site's canvas, sidebar and accent", () => {
  const siteValue = (name) =>
    new RegExp(`--gx-${name}: (#[0-9a-f]{6})`).exec(site)[1];
  for (const [own, name] of [
    ["bg", "bg"],
    ["side", "sidebar"],
    ["ink", "text"],
    ["accent", "accent"],
  ])
    assert.equal(
      new RegExp(`--${own}: (#[0-9a-f]{6})`).exec(css)[1],
      siteValue(name),
    );
  assert.match(theme, /sameColors\(palette, before\[tone\]\)/);
});
