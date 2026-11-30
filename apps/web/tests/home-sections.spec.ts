import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";

// Landing sections after the workspace story: the model comparison and the
// "what's free" wall.

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("three top models answer the same question side by side, with their price", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".gx-sound")).toHaveCount(0);
  const section = page.locator("#compare");
  await section.scrollIntoViewIfNeeded();
  await expect(section).toHaveClass(/is-dealt/);
  const cards = section.locator(".gx-cmp-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.locator(".gx-cmp-name strong")).toHaveText(["Gemini 4 Hydrogen", "Claude Opus 5.5", "GPT-6.1 Sol"]);
  // Prices mirror the backend price list (pricing.service).
  await expect(cards.locator(".gx-cmp-free")).toHaveText(["30 cr / msg", "75 cr / msg", "40 cr / msg"]);
  await expect(section.locator(".gx-cmp-card.is-done")).toHaveCount(3, { timeout: 15000 });

  // Each card says what its model is best at once it has answered.
  await expect(section.locator(".is-claude .gx-cmp-foot")).toContainText("Hard problems");

  // Another question restarts all three answers.
  await section.getByRole("tab", { name: "Debug" }).click();
  await expect(section.locator(".gx-cmp-prompt-text")).toContainText("React list", { timeout: 5000 });
  await expect(section.locator(".gx-cmp-card.is-done")).toHaveCount(3, { timeout: 15000 });
  await expect(section.locator(".is-gpt .gx-cmp-answer code").first()).toBeVisible();
});

test("the free section counts the free catalog", async ({ page }) => {
  await page.goto("/");
  const section = page.locator("#free");
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator(".gx-free-count strong")).toHaveText("30", { timeout: 5000 });
  await expect(section.locator(".gx-free-stats dt")).toHaveText(["24", "6", "0"]);
  await expect(section.getByRole("link", { name: /Start free/ })).toHaveAttribute("href", "/chat");
});

test("on a phone the comparison is a swipeable row without page overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("#compare").scrollIntoViewIfNeeded();
  const overflow = await page.locator(".gx-cmp-stage").evaluate((element) => getComputedStyle(element).overflowX);
  expect(overflow).toBe("auto");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("the sections follow the page language", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("appLang", "de"));
  await page.goto("/");
  await expect(page.locator("#gx-cmp-title")).toHaveText("Einmal fragen. Drei verschiedene Köpfe hören.");
  await expect(page.locator(".gx-cmp-chips [role=tab]").first()).toHaveText("Erklären");
  await expect(page.locator("#gx-free-title")).toHaveText("Der Großteil des Katalogs kostet nichts.");
});
