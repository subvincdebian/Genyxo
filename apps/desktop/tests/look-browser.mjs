import assert from "node:assert/strict";
import { finish, open, problems, safari, shot } from "./browser-kit.mjs";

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
const still = async (page) => {
  const picture = () =>
    page
      .locator(".gx-home-orb canvas")
      .evaluate((canvas) => window.qaDraws ?? canvas.toDataURL());
  const first = await picture();
  await page.waitForTimeout(400);
  return first === (await picture());
};
const home = await open("light", undefined, {
  prepare: () => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, options) {
      return getContext.call(this, kind, {
        ...options,
        failIfMajorPerformanceCaveat: false,
      });
    };
    const { drawArrays, linkProgram } = WebGLRenderingContext.prototype;
    window.qaContexts = new Set();
    WebGLRenderingContext.prototype.linkProgram = function (program) {
      window.qaContexts.add(this);
      return linkProgram.call(this, program);
    };
    window.qaDraws = 0;
    WebGLRenderingContext.prototype.drawArrays = function (...drawn) {
      window.qaDraws += 1;
      return drawArrays.apply(this, drawn);
    };
  },
});
home.shots = "look-orb-";
const orb = home.locator(".gx-home-orb");
await home
  .getByRole("button", { name: /^Новый чат/ })
  .first()
  .click();
await orb.waitFor();
const ball = await orb.boundingBox();
const greeting = await home.locator(".gx-greeting").boundingBox();
assert.ok(ball.y + ball.height < greeting.y);
if (!safari) {
  await home.locator('.gx-home-orb[data-live="true"]').waitFor();
  await home.waitForTimeout(500);
  assert.equal(await still(home), false);
  await home.evaluate(
    () => (document.documentElement.dataset.motion = "reduced"),
  );
  await home.waitForTimeout(200);
  assert.equal(await still(home), true);
}
await shot(home, "chat");
await home.setViewportSize({ width: 820, height: 600 });
await shot(home, "short");
await home.setViewportSize({ width: 1440, height: 500 });
await orb.waitFor({ state: "hidden" });
await home.setViewportSize({ width: 1440, height: 900 });
for (let index = 0; index < 4; index += 1) {
  await home.locator(".gx-history .gx-row-main").first().click();
  await orb.waitFor({ state: "detached" });
  if (index === 3) break;
  await home
    .getByRole("button", { name: /^Новый чат/ })
    .first()
    .click();
  await orb.waitFor();
}
await home.waitForTimeout(200);
assert.deepEqual(
  await home.evaluate(() => {
    const all = [...window.qaContexts];
    return [all.length > 3, all.filter((gl) => !gl.isContextLost()).length];
  }),
  [true, 0],
);

const plain = await open("dark", undefined, {
  prepare: () => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, options) {
      return kind === "webgl" ? null : getContext.call(this, kind, options);
    };
  },
});
plain.shots = "look-orb-";
await plain.getByRole("button", { name: "Code", exact: true }).click();
await plain.getByText("Что нужно сделать?").waitFor();
await plain.locator('.gx-home-orb[data-live="true"]').waitFor();
await plain.waitForTimeout(500);
assert.equal(await still(plain), false);
await plain.evaluate(
  () => (document.documentElement.dataset.motion = "reduced"),
);
await plain.waitForTimeout(200);
assert.equal(await still(plain), true);
await shot(plain, "plain");

await finish();
assert.deepEqual(problems, []);
console.log("PASS");
