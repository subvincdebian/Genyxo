import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

async function open(page: Page, ready: boolean) {
  const saved: unknown[] = [];
  let on = false;
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path !== "/chat/workspace/preferences") return false;
    if (route.request().method() === "PATCH") {
      const patch = route.request().postDataJSON() as { autoCredits: boolean };
      saved.push(patch);
      on = patch.autoCredits;
    }
    await route.fulfill({ json: { timezone: "UTC", timezoneInitialized: true, autoCredits: on, autoCreditsReady: ready } });
    return true;
  });
  await page.goto("/chat");
  await expect(page.locator("#userInput")).toBeEnabled();
  await page.locator("#customModelSelect").click();
  await page.locator(".model-auto-row").click();
  await page.locator("#customModelSelect").click();
  await expect(page.locator(".model-auto-prefs")).toBeVisible();
  return saved;
}

test("Auto spends credits only after the person switches it on", async ({ page }, info) => {
  const saved = await open(page, true);
  const row = page.locator(".model-auto-credits");
  const toggle = row.getByRole("switch", { name: "Use credits" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(row).toContainText("up to 30 credits");
  await page.locator('[data-auto-preference="quality"]').click();
  await expect(row).toContainText("up to 75 credits");
  const prefs = await page.locator(".model-auto-prefs").boundingBox();
  const under = await row.boundingBox();
  expect(under!.y).toBeGreaterThanOrEqual(prefs!.y + prefs!.height);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.waitForTimeout(250);
  await page.screenshot({ path: info.outputPath("credits.png") });
  expect(saved).toEqual([{ autoCredits: true }]);
});

test("without bought credits the switch is not offered", async ({ page }) => {
  await open(page, false);
  await expect(page.locator(".model-auto-credits")).toHaveCount(0);
});
