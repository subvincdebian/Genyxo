import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

for (const width of [1440, 390]) {
  test(
    "sidebar keeps New chat and account fixed at " + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await authenticate(page);
      await page.addInitScript(() => localStorage.setItem("theme", "dark"));
      const now = new Date().toISOString();
      const titles = [
        "Design review",
        "Launch plan",
        "API documentation",
        "Research notes",
        "Product photography",
        "Weekly reports",
        "User interviews",
        "Keyboard shortcuts",
        "Color palette",
        "Image generation",
        "Onboarding flow",
      ];
      await mockApi(page, async (route, path) => {
        if (path !== "/chat/workspace") return false;
        await route.fulfill({
          json: {
            conversations: Array.from({ length: 44 }, (_, i) => ({
              id: i + 1,
              title: titles[i % titles.length],
              projectId: null,
              archivedAt: null,
              pinnedAt: null,
              createdAt: now,
              updatedAt: now,
              lastActivityAt: now,
            })),
            projects: [
              { id: 5, name: "Research", instructions: "", files: [] },
            ],
            preferences: {
              grouping: "projects",
              sort: "activity",
              showProjects: true,
              timezone: "Europe/Kyiv",
              libraryView: "grid",
            },
            capabilities: { chatSharing: false },
          },
        });
        return true;
      });
      await page.goto("/chat");
      if (width < 700) await page.locator("#workspaceMobileToggle").click();
      const sidebar = page.locator(".ws-sidebar-inner");
      const scroll = sidebar.locator(".ws-sidebar-scroll");
      const pinned = sidebar.locator(".ws-new-chat");
      const footer = sidebar.locator(".ws-sidebar-footer");
      const nav = scroll.locator("nav");
      const opacity = () =>
        sidebar
          .locator(".ws-sidebar-pinned")
          .evaluate((el) => getComputedStyle(el, "::after").opacity);
      await expect(scroll.locator(".ws-chat-row").first()).toBeVisible();
      await expect.poll(opacity).toBe("0");
      await page.waitForTimeout(700);
      const top = await pinned.boundingBox(),
        bottom = await footer.boundingBox();
      const capture = async (state: string) => {
        if (process.env.GX_CAPTURE)
          await sidebar.screenshot({
            path:
              process.env.GX_CAPTURE + "/gx-sidebar-" + width + state + ".png",
          });
      };
      await capture("top");
      await scroll.evaluate((el) => (el.scrollTop = 326));
      await expect.poll(opacity).toBe("1");
      await expect(nav).not.toBeInViewport();
      expect(await pinned.boundingBox()).toEqual(top);
      expect(await footer.boundingBox()).toEqual(bottom);
      await capture("scroll");
      await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight));
      await expect(scroll.locator(".ws-chat-row").last()).toBeInViewport();
      await scroll.evaluate((el) => (el.scrollTop = 0));
      await expect.poll(opacity).toBe("0");
      if (width > 700) {
        await sidebar.locator(".ws-sidebar-header button").last().click();
        await expect(sidebar).toHaveClass(/is-compact/);
        await expect(nav.locator("a").first()).toBeInViewport();
      }
    },
  );
}
