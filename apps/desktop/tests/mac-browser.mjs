import assert from "node:assert/strict";
import { finish, open, problems, shot } from "./browser-kit.mjs";

const page = await open("dark", undefined, { lang: "en", mac: true });
page.shots = "mac-";
await page.locator(".gx-composer").first().waitFor();
await page.waitForFunction(() => window.qa.bar);
const frame = () =>
  page.evaluate(() => ({ ...document.documentElement.dataset }));
assert.equal((await frame()).frame, "mac");
assert.equal(await page.locator(".gx-window").count(), 0);
assert.equal(await page.getByLabel("Application menu").count(), 0);

const bar = await page.evaluate(() => window.qa.bar);
assert.deepEqual(
  bar.app.map((row) => row.id),
  ["about", "update", "settings"],
);
assert.equal(bar.words.length, 7);
const rows = bar.groups.flatMap((group) => group.rows.filter(Boolean));
const keys = Object.fromEntries(rows.map((row) => [row.id, row.keys]));
assert.equal(keys.palette, "Cmd+KeyK");
assert.equal(keys.terminal, "Ctrl+Backquote");
assert.equal(keys.back, "Cmd+BracketLeft");
assert.ok(!rows.some((row) => ["exit", "settings"].includes(row.id)));
for (const group of bar.groups) {
  assert.ok(group.rows[0] && group.rows.at(-1), group.id);
  assert.ok(
    group.rows.every((row, at) => row || group.rows[at + 1]),
    group.id,
  );
}

const free = async (selector) => {
  const box = await page.locator(selector).first().boundingBox();
  assert.ok(box.x >= 76, `${selector} is under the window buttons: ${box.x}`);
};
await free(".gx-sidebar > header > *");
const header = await page.locator(".gx-sidebar > header").boundingBox();
const mode = await page.locator(".gx-mode-switch").boundingBox();
assert.ok(mode.x + mode.width <= header.x + header.width);
await shot(page, "home");

const asked = () => page.evaluate(() => window.qa.window ?? []);
await page.mouse.move(700, 12);
await page.mouse.down();
await page.mouse.up();
assert.deepEqual(await asked(), ["drag"]);
await page.locator(".gx-composer").first().click();
assert.deepEqual(await asked(), ["drag"]);

await page.keyboard.press("Control+KeyB");
assert.equal(
  await page.locator(".gx-shell").getAttribute("data-sidebar"),
  "open",
);
await page.keyboard.press("Meta+KeyB");
await page.locator('.gx-shell[data-sidebar="closed"]').waitFor();
await free(".gx-reveal > *");
await shot(page, "closed");
await page.keyboard.press("Meta+KeyB");
await page.locator('.gx-shell[data-sidebar="open"]').waitFor();

await page.keyboard.press("Meta+KeyW");
assert.deepEqual(await asked(), ["drag", "close-window"]);

await page.keyboard.press("Meta+Slash");
const help = page.locator("dialog[open]");
await help.waitFor();
const text = await help.innerText();
assert.match(text, /⌘K/);
assert.doesNotMatch(text, /Ctrl|Windows/);
await page.waitForTimeout(300);
await shot(page, "keys");
await page.keyboard.press("Escape");
await help.waitFor({ state: "detached" });

await page.keyboard.press("Meta+Comma");
const settings = page.locator(".gx-dialog.is-settings");
await settings.waitFor();
await settings.getByText("macOS", { exact: true }).first().click();
await settings.getByText("Start with macOS").waitFor();
await page.waitForTimeout(300);
await shot(page, "settings");
assert.doesNotMatch(await settings.innerText(), /Ctrl|Windows/);

await page.evaluate(() => (window.qa.frame = "fullscreen"));
await page.setViewportSize({ width: 1400, height: 880 });
await page.locator("html[data-full]").waitFor({ state: "attached" });
assert.deepEqual(problems, []);
await finish();
