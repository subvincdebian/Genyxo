import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";

test("expand, compare and open the selected credit pack", async ({ page }) => {
  await mockApi(page);
  await page.goto("/#products");
  await expect(page.locator("#loginBtn")).toBeEnabled();
  const packs = page.locator("#products .product-card:visible");
  const toggle = page.locator(".gx-view-packs");
  await expect(packs).toHaveCount(3);
  await toggle.click();
  await expect(packs).toHaveCount(6);
  for (let i = 0; i < 6; i++) {
    await expect(packs.nth(i)).toHaveAttribute("href", "/checkout?pack=" + (i + 1));
  }
  await expect(packs.last().locator(".pack-badge")).toHaveText("Best value");
  await toggle.click();
  await expect(packs).toHaveCount(3);
  await packs.nth(1).click();
  await expect(page).toHaveURL(/checkout\?pack=2/);
});

test("narrow layout, reduced motion and retrying unavailable estimates", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  let calls = 0;
  let unavailable = true;
  await mockApi(page, async (route, path) => {
    if (path !== "/chat/credit-examples") return false;
    calls++;
    if (unavailable) await route.fulfill({ status: 503 });
    else await route.fulfill({ json: [{ name: "Example", type: "image", cost: 120 }] });
    return true;
  });
  await page.goto("/#products");
  await expect(page.locator("#loginBtn")).toBeEnabled();
  await page.locator(".gx-view-packs").click();
  await expect(page.locator("#more-packs")).toHaveCSS("transition-duration", "0s");
  expect(await page.locator(".pack-amount").evaluateAll(items =>
    items.every(item => item.scrollWidth <= item.clientWidth))).toBe(true);
  expect(calls).toBe(0);
  await page.locator(".pack-guide > button").click();
  await expect(page.locator(".pack-estimates button")).toBeVisible();
  unavailable = false;
  await page.locator(".pack-estimates button").click();
  await expect(page.locator(".pack-rate strong")).toContainText("16");
  await page.locator(".pack-choice select").selectOption("6");
  await expect(page.locator(".pack-rate strong")).toContainText("375");
});
