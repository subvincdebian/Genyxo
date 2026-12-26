// Run from the workspace with node docs/desktop/preview/check.mjs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const requireWeb = createRequire(
  new URL("../../../apps/web/package.json", import.meta.url),
);
const { chromium } = requireWeb("@playwright/test");
const browser = await chromium.launch({
  executablePath: process.env.GENYXO_VIEW || undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (r) => {
    if (!r.url().startsWith("file:")) errors.push(r.url());
  });
  await page.goto(new URL("../prototype.html", import.meta.url).href);
  page.setDefaultTimeout(4000);
  const click = async (...actions) => {
    for (const action of actions) {
      const scope = (await page.locator("dialog[open]").count())
        ? "dialog "
        : (await page.locator("#popup:visible").count())
          ? "#popup "
          : "";
      await page
        .locator(scope + '[data-click="' + action + '"]:visible')
        .first()
        .click();
    }
  };
  assert.deepEqual(
    await page
      .locator("[data-mode]")
      .allTextContents()
      .then((values) => values.map((s) => s.trim())),
    ["Genyxo", "Code"],
  );
  assert.equal(await page.locator("header .avatar,header .balance").count(), 0);
  const input = page.locator("#prompt");
  await input.fill("Draft in Genyxo");
  await page.locator('[data-mode="Code"]').click();
  await input.fill("Draft in Code");
  await page.locator('[data-mode="Genyxo"]').click();
  assert.equal(await input.inputValue(), "Draft in Genyxo");
  await click(
    "attach",
    "samples",
    "attachFile:1",
    "send",
    "search",
    "filter:Code",
    "open:2",
    "file:2",
    "newTab",
    "file:3",
    "back",
    "forward",
  );
  assert.equal(await page.locator("article h2").textContent(), "total.test.ts");
  await click("closeTab", "permissions", "permission:2", "apply");
  assert.equal(await page.locator("#dialogTitle").textContent(), "Read only");
  await click(
    "close",
    "permissions",
    "permission:0",
    "apply",
    "undo",
    "open:3",
    "file:0",
    "save",
  );
  assert.match(await page.locator("article").textContent(), /Copy saved/);
  assert.equal(
    await page.locator('[data-mode="Genyxo"]').getAttribute("aria-pressed"),
    "true",
  );
  await click("more", "incognito");
  await input.fill("Private example");
  await click("send", "new", "search");
  await page.locator("#query").fill("Private example");
  assert.equal(await page.locator(".results button").count(), 0);
  await page.keyboard.press("Escape");
  for (const width of [1918, 1440, 1366, 1024, 960, 720, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const clipped = await page
      .locator("main,header,#column,#composer,#tools")
      .evaluateAll((nodes) =>
        nodes
          .filter((n) => n.scrollWidth > n.clientWidth + 1)
          .map((n) => n.id || n.tagName),
      );
    assert.deepEqual(clipped, [], "Clipping at " + width);
  }
  if (await page.locator("dialog[open]").count()) await click("close");
  await page.locator("#expand").click();
  await click("account", "settings");
  const pref = (key) => page.locator('[data-pref="' + key + '"]').click();
  for (const width of [360, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    for (let tab = 0; tab < 13; tab++) {
      await pref("tab:" + tab);
      assert.equal(
        await page.locator(".prefHead h2").textContent(),
        await page.locator("#prefNav [aria-current=true]").textContent(),
      );
      assert.ok(
        await page
          .locator("#prefPage")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
    }
  }
  await pref("tab:3");
  await pref("theme:Light");
  assert.ok(await page.locator("html.light").count());
  await page.locator("#prefSearch").fill("memory");
  assert.ok((await page.locator("#prefPage .setting").count()) > 1);
  await pref("tab:4");
  await page.locator("#prefPage button.soft").first().click();
  await page.locator("#prefDetail textarea").fill("Demo note");
  await pref("save");
  await page.locator("#prefPage button.soft").first().click();
  assert.equal(
    await page.locator("#prefDetail textarea").inputValue(),
    "Demo note",
  );
  await pref("cancel");
  await pref("exit");
  await page.keyboard.press("Control+,");
  assert.ok(await page.locator("#prefs").isVisible());
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => prefRows.length), 181);
  await click("manager");
  const status = page.locator("#agentList [role=status]");
  assert.match(await status.textContent(), /6 running · 1 queued/);
  await click("job:settings");
  const select = (name, value) =>
    page.getByLabel(name, { exact: true }).selectOption(value);
  await select("Resource profile", "Eco");
  await pref("exit");
  assert.match(await status.textContent(), /4 running · 3 queued/);
  await click("job:0");
  assert.equal(await page.locator('[data-state="Paused"]').count(), 1);
  await click("job:pause", "job:pause", "job:settings");
  await select("Local agents", "8");
  assert.equal(
    await page.getByLabel("Resource profile").inputValue(),
    "Custom",
  );
  await pref("exit");
  assert.match(await status.textContent(), /6 running · 1 queued/);
  await click("job:settings");
  await select("Browser sessions", "2");
  await pref("exit");
  assert.match(await status.textContent(), /7 running · 0 queued/);
  await page.setViewportSize({ width: 360, height: 760 });
  assert.ok(
    await page
      .locator("#agentList")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await click("job:stop", "job:cancel", "job:stop", "job:confirm");
  assert.equal(await page.locator('[data-state="Stopped"]').count(), 7);
  await click("job:reset");
  assert.match(await status.textContent(), /7 running/);
  assert.deepEqual(errors, []);
  console.log("Desktop preview scenarios passed");
} finally {
  await browser.close();
}
