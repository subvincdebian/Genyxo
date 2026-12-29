import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const from = {
  deviceId: "0b5f0c1e-0000-4000-8000-000000000001",
  device: "windows",
};

async function open(page: Page, handoff = true, theme = "dark") {
  const saved: Record<string, unknown>[] = [];
  const paths: string[] = [];
  const at = new Date(Date.now() - 5 * 60_000).toISOString();
  await authenticate(page);
  await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
  await mockApi(page, async (route, path) => {
    const method = route.request().method();
    if (path === "/chat/workspace") {
      await route.fulfill({
        json: {
          userId: 7,
          conversations: [{ id: 3, title: "Weekend trip", lastActivityAt: at }],
          projects: [],
          preferences: { timezone: "UTC", timezoneInitialized: true },
          capabilities: {},
        },
      });
      return true;
    }
    if (path === "/profile/interaction-settings") {
      await route.fulfill({ json: { handoff } });
      return true;
    }
    if (!path.startsWith("/chat/handoff")) return false;
    paths.push(`${method} ${path}`);
    if (path === "/chat/handoff/draft" && method === "PUT") {
      saved.push(route.request().postDataJSON());
      await route.fulfill({ json: { at: new Date().toISOString() } });
    } else if (path === "/chat/handoff/draft/new/files")
      await route.fulfill({
        json: { items: [{ name: "tickets.txt", mimeType: "text/plain", size: 2, data: "aGk=" }] },
      });
    else if (path === "/chat/handoff")
      await route.fulfill({
        json: {
          chat: { id: 3, title: "Weekend trip", projectId: null, ...from, at },
          drafts: [
            { place: "new", text: "Plan the weekend", files: [{ name: "tickets.txt", mimeType: "text/plain", size: 2 }], ...from, at },
          ],
        },
      });
    else await route.fulfill({ json: { success: true } });
    return true;
  });
  await page.goto("/chat");
  return { saved, paths };
}

for (const theme of ["dark", "light"])
  test(`a chat and a draft from the computer appear on the site (${theme})`, async ({ page }, info) => {
    const { saved, paths } = await open(page, true, theme);
    await expect(page.locator("#userInput")).toHaveValue("Plan the weekend");
    await expect(page.getByText("tickets.txt")).toBeVisible();
    const card = page.getByRole("region", { name: "Continue the chat" });
    await expect(card).toContainText("Windows · 5 minutes ago");
    await expect(page.locator("#sendBtn")).toBeVisible();
    await expect(page.getByRole("button", { name: "Start voice conversation" })).toBeHidden();
    await page.screenshot({ path: info.outputPath("card.png") });
    await page.locator("#userInput").fill("Plan the Saturday");
    await expect.poll(() => saved.at(-1)?.text).toBe("Plan the Saturday");
    expect(saved.at(-1)?.place).toBe("new");
    await card.getByRole("button", { name: /Weekend trip/ }).click();
    await expect(card).toBeHidden();
    await expect.poll(() => paths).toContain("PUT /chat/handoff/open");
  });

test("nothing is sent when the person turned it off", async ({ page }) => {
  const { saved } = await open(page, false);
  await expect(page.getByRole("region", { name: "Continue the chat" })).toBeHidden();
  await page.locator("#userInput").fill("Secret plan");
  await page.waitForTimeout(2_000);
  expect(saved).toEqual([]);
});
