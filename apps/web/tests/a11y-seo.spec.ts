import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const PUBLIC_ROUTES = [
  "/",
  "/uk",
  "/pricing",
  "/models",
  "/models/gemini-3-5-flash",
  "/download",
  "/changelog",
  "/policies/policies",
  "/policies/faq",
  "/policies/privacy-policy",
  "/policies/terms-of-service",
  "/policies/refund-policy",
  "/sign-in",
  "/no-such-page",
];
const NOT_INDEXED = ["/sign-in", "/no-such-page"];

test.describe("SEO & WCAG 2.1 AA Accessibility", () => {
  for (const route of PUBLIC_ROUTES) {
    test(`SEO metadata and heading hierarchy on ${route}`, async ({ page }) => {
      await page.goto(route, { waitUntil: "domcontentloaded" });

      await expect(page.locator("html")).toHaveAttribute("lang", /^[a-z]{2}$/);

      const title = await page.title();
      expect(title.trim().length).toBeGreaterThan(3);

      const description = await page
        .locator('meta[name="description"]')
        .getAttribute("content");
      expect(description?.trim().length ?? 0).toBeGreaterThan(10);

      if (!NOT_INDEXED.includes(route)) {
        const canonical = await page
          .locator('link[rel="canonical"]')
          .getAttribute("href");
        expect(canonical).toBeTruthy();
      }

      const h1Count = await page.getByRole("heading", { level: 1 }).count();
      expect(h1Count).toBeGreaterThanOrEqual(1);
    });

    test(`WCAG 2.1 AA axe-core audit on ${route}`, async ({ page }) => {
      await page.goto(route, { waitUntil: "networkidle" });
      await expect(page.locator(".gxd-placeholder")).toHaveCount(0);
      await page.waitForFunction(() =>
        document
          .getAnimations()
          .every(
            (animation) =>
              animation.playState !== "running" ||
              animation.timeline !== document.timeline ||
              animation.effect?.getComputedTiming().endTime === Infinity,
          ),
      );

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      const criticalOrSerious = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      expect(criticalOrSerious).toEqual([]);
    });
  }
});
