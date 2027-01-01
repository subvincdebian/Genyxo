import { test, expect, type Page } from "@playwright/test";
import { mockApi } from "./fixtures";

// The landing page's live workspace preview: lazy loading, the ghost-cursor
// autoplay, sending a message, and the sound switch.

const frame = (page: Page) => page.locator(".gx-workspace-frame");
const demo = (page: Page) => frame(page).locator(".gxd");

// `offset` keeps the frame low in the viewport, before the first scroll chapter
// takes over the preview.
async function revealPreview(page: Page, offset = 120) {
  await frame(page).evaluate((el, by) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - by), offset);
  await expect(demo(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("the preview loads lazily without shifting the page", async ({ page, browser }) => {
  // The server sends only a placeholder; the preview is a separate chunk.
  const html = await (await page.request.get("/")).text();
  expect(html).toContain("gxd-placeholder");
  expect(html).not.toContain("gxd-host");
  // The placeholder (seen here without JavaScript) has the preview's size.
  const still = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  await still.goto(new URL("/", test.info().project.use.baseURL).href);
  const placeholder = await still.locator(".gxd-placeholder").boundingBox();
  await still.close();
  await page.goto("/");
  await revealPreview(page);
  const mounted = await frame(page).locator(".gxd-host").boundingBox();
  expect(placeholder).not.toBeNull();
  expect(Math.abs(mounted!.width / mounted!.height - placeholder!.width / placeholder!.height)).toBeLessThan(.01);
});

test("the ghost cursor types the first prompt and the chat replies", async ({ page }) => {
  await page.goto("/");
  await revealPreview(page, 480);
  await expect(demo(page).locator(".gxd-ghost")).toHaveClass(/is-on/);
  await expect(demo(page).locator(".gxd-user").first()).toContainText("Plan the launch", { timeout: 15000 });
  await expect(demo(page).locator(".gxd-row.is-active")).toContainText("Launch plan for a coffee brand");
  await expect(demo(page).locator(".gxd-list li").last()).toContainText("Week 4", { timeout: 15000 });
});

test("a visitor's own message gets an invitation to the real chat", async ({ page }) => {
  await page.goto("/");
  await revealPreview(page);
  const input = demo(page).getByRole("textbox", { name: "Message Genyxo…" });
  await input.click();
  // A real interaction stops the autoplay at once.
  await expect(demo(page).locator(".gxd-ghost")).not.toHaveClass(/is-on/);
  await input.fill("Hello from an end-to-end test");
  await input.press("Enter");
  await expect(demo(page).locator(".gxd-user").last()).toHaveText("Hello from an end-to-end test");
  await expect(demo(page).locator(".gxd-row.is-active")).toContainText("Hello from an end-to-end test");
  const cta = demo(page).getByRole("link", { name: /Try it in Genyxo Chat/ });
  await expect(cta).toBeVisible({ timeout: 10000 });
  await expect(cta).toHaveAttribute("href", "/chat");
});

test("the voice button opens a live call that can be ended", async ({ page }) => {
  await page.goto("/");
  await revealPreview(page);
  await demo(page).getByRole("textbox", { name: "Message Genyxo…" }).click();
  await demo(page).getByRole("button", { name: "Gemini Live" }).click();
  const call = demo(page).getByRole("region", { name: "Gemini Live" });
  await expect(call).toBeVisible();
  await expect(call).toHaveAttribute("data-phase", "speaking", { timeout: 8000 });
  await call.getByRole("button", { name: "End" }).click();
  await expect(call).toHaveCount(0);
});

test("route stylesheets are gated by an html class, not :has()", async ({ page }) => {
  const response = await page.goto("/");
  const html = await response!.text();
  expect(html.match(/<script[^>]*>document\.documentElement\.classList\.add\("gx-scope-home"\)/g)).toHaveLength(1);
  await expect(page.locator("html")).toHaveClass(/gx-scope-home/);
  const hasGates = await page.evaluate(() => [...document.styleSheets].reduce((count, sheet) => {
    try { return count + [...sheet.cssRules].filter(rule => /:root:has\((\.gx-route-|\.workspace-shell)/.test(rule.cssText)).length; } catch { return count; }
  }, 0));
  expect(hasGates).toBe(0);
});

test("client navigation applies the home scope without mounting an inline script", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", message => {
    if (message.text().includes("Encountered a script tag")) warnings.push(message.type());
  });
  await page.goto("/models");
  await page.locator('header a[href="/"]').first().click();
  await expect(page.locator("html")).toHaveClass(/gx-scope-home/);
  const signIn = page.locator("#loginBtn");
  await expect(signIn).toHaveCSS("text-decoration-line", "none");
  await signIn.hover();
  await expect(signIn).toHaveCSS("text-decoration-line", "none");
  await page.goBack();
  await expect(page.locator("html")).not.toHaveClass(/gx-scope-home/);
  expect(warnings).toEqual([]);
});

test("on a phone the chapters are buttons that play their scene, in the lite tier", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/gx-lite/);
  const voice = page.locator('button.gx-story-card[data-chapter="voice"]');
  await voice.scrollIntoViewIfNeeded();
  await voice.click();
  await expect(voice).toHaveAttribute("aria-pressed", "true");
  await expect(demo(page).getByRole("region", { name: "Gemini Live" })).toBeVisible({ timeout: 10000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a portrait tablet stacks the chapters under a full-width preview", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/");
  const frameBox = (await frame(page).boundingBox())!;
  const cardBox = (await page.locator(".gx-story-one").boundingBox())!;
  expect(frameBox.width).toBeGreaterThan(680);
  expect(cardBox.y).toBeGreaterThan(frameBox.y + frameBox.height - 1);
});

test("the demo chats follow the page language", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("appLang", "de"));
  await page.goto("/");
  await revealPreview(page, 480);
  await expect(demo(page).getByRole("textbox", { name: "Nachricht an Genyxo…" })).toBeVisible();
  await expect(demo(page).locator(".gxd-row", { hasText: "Launchplan für eine Kaffeemarke" })).toBeVisible();
});
