import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

test("reading notifications updates the open account menu across tabs", async ({
  page,
  context,
}) => {
  const observer = await context.newPage();
  const items = [1, 2].map((id) => ({
    id,
    title: "Account update",
    message: "Your settings have been saved.",
    type: "INFO",
    createdAt: new Date().toISOString(),
    isRead: false,
  }));
  for (const tab of [page, observer]) {
    await authenticate(tab);
    await mockApi(tab, async (route, path) => {
      if (!path.startsWith("/notifications")) return false;
      if (path === "/notifications/1/read") items[0].isRead = true;
      if (path === "/notifications/read-all")
        items.forEach((item) => {
          item.isRead = true;
        });
      const count = items.filter((item) => !item.isRead).length;
      await route.fulfill({
        json: path === "/notifications" ? items : { count },
      });
      return true;
    });
    await tab.goto("/notifications");
    await expect(tab.locator(".notif-card.unread")).toHaveCount(2);
  }
  await observer.getByRole("button", { name: "Profile menu" }).click();
  const badge = observer.locator('dialog a[href="/notifications"] b');
  await expect(badge).toHaveText("2");
  await page.locator(".notif-card").first().click();
  await expect(badge).toHaveText("1");
  await expect(observer.locator(".notif-card.unread")).toHaveCount(1);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator(".mark-all-btn").click();
  await expect(observer.getByRole("menu")).toBeVisible();
  await expect(badge).toHaveCount(0);
  await expect(observer.locator(".notif-card.unread")).toHaveCount(0);
});
