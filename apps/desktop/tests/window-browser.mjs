import assert from "node:assert/strict";
import { finish, open, problems, safari, shot } from "./browser-kit.mjs";

const page = await open("dark", undefined, { lang: "en" });
page.shots = "window-";
await page.locator(".gx-composer").first().waitFor();
const control = (name) => page.locator(".gx-window").getByLabel(name).first();
const asked = () => page.evaluate(() => window.qa.window ?? []);
const middle = async (name) => {
  const box = await control(name).boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
};

await control("Minimize window").click();
await control("Maximize window").click();
await control("Close window").click();
assert.deepEqual(await asked(), [
  "minimize",
  "toggle-maximize",
  "close-window",
]);
const corner = await control("Close window").boundingBox();
assert.equal(corner.x + corner.width, 1440);
assert.equal(corner.y, 0);

await page.evaluate(() => (window.qa.frame = "maximized"));
await page.setViewportSize({ width: 1400, height: 880 });
await control("Restore window").waitFor();

const toggle = await page.locator(".gx-side-toggle").boundingBox();
const group = await page.locator(".gx-window").boundingBox();
assert.ok(toggle.x + toggle.width <= group.x);
const region = (selector, pseudo) =>
  page.evaluate(
    ([at, part]) =>
      getComputedStyle(document.querySelector(at), part).getPropertyValue(
        "app-region",
      ),
    [selector, pseudo],
  );
if (!safari) {
  assert.equal(await region(".gx-main", "::before"), "drag");
  assert.equal(await region(".gx-sidebar > header"), "drag");
  assert.equal(await region(".gx-sidebar > header > *"), "no-drag");
  assert.equal(await region(".gx-window"), "no-drag");
}
assert.ok(
  await page.evaluate(
    () =>
      document
        .querySelector(".gx-main")
        .compareDocumentPosition(document.querySelector(".gx-window")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ),
);
await shot(page, "home");

await page.keyboard.press("Control+Comma");
const settings = page.locator(".gx-dialog.is-settings");
await settings.waitFor();
await page.waitForTimeout(300);
await page.mouse.click(...(await middle("Minimize window")));
assert.deepEqual((await asked()).slice(3), ["minimize"]);
assert.equal(await settings.isVisible(), true);
await page.mouse.click(1200, 26);
await settings.waitFor({ state: "hidden" });

await page.setViewportSize({ width: 480, height: 640 });
await page.waitForTimeout(400);
const small = await page.evaluate(() => ({
  wide: document.documentElement.scrollWidth,
  bar: document.querySelector(".gx-reveal")?.getBoundingClientRect().right,
  side: document.querySelector(".gx-side-toggle").getBoundingClientRect().left,
}));
assert.ok(small.wide <= 480 && small.bar <= small.side);
await shot(page, "narrow");
await page.context().close();
await finish();
assert.deepEqual(problems, []);
console.log("PASS");
