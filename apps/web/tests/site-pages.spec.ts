import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const SMALL_TARGETS = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("header a, header button, footer a, footer button")]
      .filter((item) => item.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map((item) => ({ box: item.getBoundingClientRect(), name: item.textContent?.trim() || item.getAttribute("aria-label") }))
      .filter(({ box }) => box.width < 24 || box.height < 24)
      .map(({ box, name }) => `${name}: ${Math.round(box.width)}x${Math.round(box.height)}`),
  );

for (const path of ["/pricing", "/policies/privacy-policy", "/uk/models"])
  test(`the phone menu works on ${path}`, async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    const burger = page.locator("#burger");
    const menu = page.locator("#mobileMenu");
    await expect(async () => {
      await burger.click();
      await expect(menu).toBeVisible({ timeout: 1000 });
    }).toPass();
    expect(await menu.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(burger).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

for (const path of ["/", "/pricing", "/sign-in"])
  test(`controls on ${path} are big enough for a finger`, async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    expect(await SMALL_TARGETS(page)).toEqual([]);
  });

test("a guest signs in through a real link that leads back", async ({ page }) => {
  await mockApi(page);
  await page.goto("/pricing");
  await expect(page.locator("#loginBtn")).toHaveAttribute("href", "/sign-in?next=%2Fpricing");
  await page.goto("/");
  await expect(page.locator("#loginBtn")).toHaveAttribute("href", "/sign-in?next=%2Fchat");
});

test("the first screen shows its text before any script runs", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto("/");
  const hidden = await page.locator(".gx-hero h1").evaluate((title) => {
    const parts = [title, ...title.querySelectorAll("*")];
    return parts.filter((part) => !part.checkVisibility({ opacityProperty: true, visibilityProperty: true })).length;
  });
  expect(hidden).toBe(0);
  await context.close();
});

test("a policy opened by its section link keeps the heading below the header", async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/policies/refund-policy#automatic");
  const heading = page.locator("#automatic");
  await expect(heading).toBeInViewport();
  const header = (await page.locator("header").first().boundingBox())!;
  await expect.poll(async () => (await heading.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
});

const focusLook = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!element || element === document.body) return null;
    const look = () => {
      const parts: string[] = [];
      for (let node: Element | null = element, depth = 0; node && depth < 4; node = node.parentElement, depth++) {
        const style = getComputedStyle(node);
        parts.push([style.outlineStyle === "none" ? "" : style.outline, style.boxShadow, style.borderColor, style.backgroundColor, style.opacity, style.textDecorationLine].join("|"));
      }
      return parts.join("/");
    };
    const focused = look();
    const name = `${element.tagName}.${element.getAttribute("class") ?? ""} ${element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30)}`;
    if (!(element instanceof HTMLElement)) return null;
    element.blur();
    const plain = look();
    element.focus();
    return { name, visible: focused !== plain };
  });

for (const path of ["/", "/pricing", "/policies/faq", "/sign-in", "/profile#general", "/notifications", "/agents", "/projects"])
  test(`keyboard focus is visible on ${path}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (!["/", "/pricing", "/policies/faq", "/sign-in"].includes(path)) await authenticate(page);
    await mockApi(page);
    await page.goto(path);
    await page.waitForTimeout(1000);
    const lost = new Set<string>();
    for (let step = 0; step < 45; step++) {
      await page.keyboard.press("Tab");
      await page.waitForTimeout(30);
      const look = await focusLook(page);
      if (look && !look.visible) lost.add(look.name);
    }
    expect([...lost]).toEqual([]);
  });
