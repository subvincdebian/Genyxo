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
    await expect(tab.locator("#notifList li[data-unread]")).toHaveCount(2);
  }
  await observer.locator(".ws-footer-menu").click();
  // The exit animation can briefly leave an inert, aria-hidden copy in the DOM.
  const openMenu = observer.getByRole("menu");
  const badge = openMenu.locator(".ws-menu-count");
  await expect(badge).toHaveText("2");
  await page.locator("#notifList li[data-unread] button:first-child").first().click();
  await expect(badge).toHaveText("1");
  await expect(observer.locator("#notifList li[data-unread]")).toHaveCount(1);
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(openMenu).toBeVisible();
  await expect(badge).toHaveCount(0, {timeout: 12000});
  await expect(observer.locator("#notifList li[data-unread]")).toHaveCount(0);
});

test("empty inbox has no bulk action", async ({page}) => {
  await authenticate(page);
  await mockApi(page);
  await page.goto("/notifications");
  await expect(page.locator("#notifList")).toContainText("No notifications yet");
  await expect(page.getByRole("button", { name: "Mark all read" })).toHaveCount(0);
});

test("mobile settings search opens a section and respects dismissal", async ({page}) => {
  await authenticate(page);
  await mockApi(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto("/profile");
  const trigger = page.locator("#account-section");
  await trigger.click();
  const panel = page.getByRole("dialog",{name:"Settings"});
  await panel.getByRole("searchbox").fill("Keyboard");
  await panel.getByRole("button",{name:"Keyboard",exact:true}).click();
  await expect(page).toHaveURL(/#keyboard$/);
  await trigger.click();
  await expect(panel.getByRole("searchbox")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});
