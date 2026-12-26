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
    await expect(packs.nth(i)).toHaveAttribute(
      "href",
      "/checkout?pack=" + (i + 1),
    );
  }
  await expect(packs.last().locator(".pack-badge")).toHaveText("Best value");
  await toggle.click();
  await expect(packs).toHaveCount(3);
  await packs.nth(1).click();
  await expect(page).toHaveURL(/checkout\?pack=2/);
});

test("narrow layout, reduced motion and retrying unavailable estimates", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  let calls = 0;
  let unavailable = true;
  await mockApi(page, async (route, path) => {
    if (path !== "/chat/credit-examples") return false;
    calls++;
    if (unavailable) await route.fulfill({ status: 503 });
    else
      await route.fulfill({
        json: [{ name: "Example", type: "image", cost: 120 }],
      });
    return true;
  });
  await page.goto("/#products");
  await expect(page.locator("#loginBtn")).toBeEnabled();
  await page.locator(".gx-view-packs").click();
  await expect(page.locator("#more-packs")).toHaveCSS(
    "transition-duration",
    "0s",
  );
  expect(
    await page
      .locator(".pack-amount")
      .evaluateAll((items) =>
        items.every((item) => item.scrollWidth <= item.clientWidth),
      ),
  ).toBe(true);
  expect(calls).toBe(0);
  await page.locator(".pack-guide > button").click();
  await expect(page.locator(".pack-results button")).toBeVisible();
  unavailable = false;
  await page.locator(".pack-results button").click();
  await expect(page.locator(".pack-rate strong")).toContainText("16");
  await page.locator(".pack-current").click();
  await page.locator(".pack-picker section button").last().click();
  await expect(page.locator(".pack-purchase")).toHaveAttribute(
    "href",
    "/checkout?pack=6",
  );
  await expect(page.locator(".pack-rate strong")).toContainText("375");
});

test("pack picker follows a drag, snaps back and returns focus on dismissal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/#products");
  await expect(page.locator("#loginBtn")).toBeEnabled();
  await page.locator(".pack-guide > button").click();
  const trigger = page.locator(".pack-current");
  await trigger.click();
  const sheet = page.locator(".pack-picker");
  await expect(sheet).toBeVisible();
  await sheet.evaluate(async (el) => {
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(el.getAnimations().map((a) => a.finished));
  });
  const top = (await sheet.boundingBox())!.y;
  const drag = async (dy: number) => {
    await page.mouse.move(150, top + 22);
    await page.mouse.down();
    await page.mouse.move(150, top + 22 + dy, { steps: 5 });
    expect((await sheet.boundingBox())!.y).toBeCloseTo(top + dy, 0);
    await page.mouse.up();
  };
  await drag(26);
  await expect
    .poll(async () => (await sheet.boundingBox())!.y)
    .toBeCloseTo(top, 0);
  await drag(180);
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("estimate, unit price and checkout follow the selected pack", async ({
  page,
}) => {
  await mockApi(page, async (route, path) => {
    if (path !== "/chat/credit-examples") return false;
    await route.fulfill({
      json: [{ name: "Example", type: "text", cost: 40 }],
    });
    return true;
  });
  await page.goto("/#products");
  await expect(page.locator("#loginBtn")).toBeEnabled();
  await page.locator(".pack-guide > button").click();
  await expect(page.locator(".pack-unit")).toContainText("$5.00");
  await expect(page.locator(".pack-rate strong")).toHaveText("50");
  await page.locator(".pack-current").click();
  await page.locator(".pack-picker section button").last().click();
  await expect(page.locator(".pack-unit")).toContainText("$4.89");
  await expect(page.locator(".pack-rate strong")).toHaveText("1,125");
  await expect(page.locator(".pack-purchase")).toContainText("$219.99");
  await page.locator(".pack-purchase").click();
  await expect(page).toHaveURL(/checkout\?pack=6/);
});

test("mobile prices align and a single result appears after the picker closes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockApi(page, async (route, path) => {
    if (path !== "/chat/credit-examples") return false;
    await route.fulfill({
      json: [{ name: "Kling Video", type: "video", cost: 500 }],
    });
    return true;
  });
  await page.goto("/#products");
  await expect(page.locator("#loginBtn")).toBeEnabled();
  const edges = await page
    .locator(".pack-price:visible")
    .evaluateAll((items) =>
      items.map((el) => el.getBoundingClientRect().right),
    );
  expect(Math.max(...edges) - Math.min(...edges)).toBeLessThan(1);
  await page.locator(".pack-guide > button").click();
  const buy = page.locator(".pack-purchase");
  await expect(buy).toBeInViewport({ ratio: 1 });
  await page.locator(".pack-current").click();
  const sheet = page.locator(".pack-picker");
  await sheet.locator("section button").first().click();
  await expect(sheet).toBeHidden();
  await expect(page.locator(".pack-rate strong")).toHaveText("1");
  await expect(page.locator(".pack-rate small").last()).toHaveText("video");
  await expect(buy).toHaveAttribute("href", "/checkout?pack=1");
});
