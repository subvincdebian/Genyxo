import assert from "node:assert/strict";
import { finish, open, problems, shot } from "./browser-kit.mjs";

const page = await open("dark", undefined, { lang: "en" });
page.shots = "look-";
await page.locator(".gx-composer").first().waitFor();
const tip = page.locator(".gx-tip");
const color = (name) =>
  page.evaluate(
    (id) =>
      getComputedStyle(document.documentElement).getPropertyValue(id).trim(),
    name,
  );
assert.equal(await color("--bg"), "#0c0d0d");
assert.equal(await color("--accent"), "#5ee0c4");
await page.evaluate(() => document.fonts.ready);
assert.ok(await page.evaluate(() => document.fonts.check('14px "Inter"')));

const toggle = page.locator(".gx-side-toggle");
await toggle.hover();
await tip.waitFor();
assert.equal(await tip.locator("span").innerText(), "Show side panel");
assert.equal(await tip.locator("kbd").innerText(), "Ctrl+.");
assert.equal(await toggle.getAttribute("title"), "");
await page.getByLabel("Minimize window").hover();
await tip.getByText("Minimize window").waitFor();
assert.match(await toggle.getAttribute("title"), /Show side panel/);
await page.keyboard.press("Escape");
await tip.waitFor({ state: "detached" });

const moving = (selector) =>
  page.evaluate(
    (at) =>
      document
        .querySelector(at)
        .getAnimations({ subtree: true })
        .filter((item) => item.animationName).length,
    selector,
  );
const search = page
  .locator(".gx-sidebar")
  .getByRole("button", { name: /^Search/ })
  .first();
assert.equal(await moving(".gx-sidebar"), 0);
await search.hover();
assert.ok((await moving(".gx-sidebar")) > 0);

await page.evaluate(() => {
  const other = document.createElement("div");
  other.popover = "auto";
  other.innerHTML = '<button autofocus title="Inner hint">x</button>';
  document.body.append(other);
  other.showPopover();
});
await page.waitForTimeout(500);
assert.ok(await page.locator(".gx-composer").first().isVisible());
await page.keyboard.press("Escape");

await page.keyboard.press("Control+Comma");
const settings = page.locator(".gx-dialog.is-settings");
await settings.waitFor();
await settings.getByRole("button", { name: "Close" }).first().hover();
await tip.getByText("Close").waitFor();
const above = await page.evaluate(() =>
  document.querySelector(".gx-tip").matches(":popover-open"),
);
assert.equal(above, true);
await page.keyboard.press("Escape");
await page.evaluate(
  () => (document.documentElement.dataset.motion = "reduced"),
);
await page.mouse.move(700, 700);
await settings.waitFor({ state: "hidden" });
await search.hover();
assert.equal(
  await page.evaluate(
    () =>
      [...document.querySelectorAll(".gi *")].filter(
        (item) => getComputedStyle(item).animationName !== "none",
      ).length,
  ),
  0,
);
await shot(page, "home");

const finder = page.getByRole("dialog", { name: "Search", exact: true });
const ask = async (text) => {
  await page.keyboard.press("Control+k");
  await finder.getByRole("combobox").fill(text);
};
await ask("Appearance");
await finder.getByRole("option", { name: "Appearance", exact: true }).waitFor();
await page.waitForTimeout(500);
await shot(page, "search-settings");
await page.keyboard.press("Enter");
await settings
  .getByRole("tab", { name: "Appearance", selected: true })
  .waitFor();
await page.keyboard.press("Escape");
await settings.waitFor({ state: "hidden" });

await ask("Code font");
await finder.getByRole("option", { name: /^Code font/ }).click();
await settings.locator('[data-setting="code-font"][data-found]').waitFor();
await page.keyboard.press("Escape");
await settings.waitFor({ state: "hidden" });

await page.keyboard.press("Control+Comma");
await settings.getByRole("tab", { name: "General", selected: true }).waitFor();
assert.equal(await settings.locator("[data-found]").count(), 0);
await page.keyboard.press("Escape");
await settings.waitFor({ state: "hidden" });

await page.keyboard.press("Control+k");
await finder.waitFor();
await page.keyboard.press("Escape");
await page.keyboard.press("Control+k");
await finder.getByRole("tab", { name: "Settings" }).click();
assert.ok((await finder.getByRole("option").count()) > 15);
await shot(page, "search-all-settings");
await page.context().close();
await finish();
assert.deepEqual(problems, []);
console.log("PASS");
