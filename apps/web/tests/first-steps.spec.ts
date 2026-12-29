import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

async function open(page: Page, conversations: object[], theme = "dark") {
  const saved: unknown[] = [];
  await authenticate(page);
  await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") {
      await route.fulfill({
        json: {
          userId: 7,
          conversations,
          projects: [],
          preferences: { timezone: "UTC", timezoneInitialized: true },
          capabilities: {},
        },
      });
      return true;
    }
    if (path !== "/chat/workspace/preferences" || route.request().method() !== "PATCH") return false;
    saved.push(route.request().postDataJSON());
    await route.fulfill({ json: {} });
    return true;
  });
  await page.goto("/chat");
  return saved;
}

for (const theme of ["dark", "light"])
  test(`a new person answers three questions and gets examples (${theme})`, async ({ page }, info) => {
    const saved = await open(page, [], theme);
    await expect(page.getByRole("heading", { name: "What do you need most often?" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("first.png") });
    await page.getByRole("button", { name: "Studying" }).click();
    await page.getByRole("button", { name: "Briefly" }).click();
    await page.getByRole("textbox", { name: "About you" }).fill("I teach maths");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    const example = page.getByRole("button", { name: "Make a two-week exam study plan" });
    await expect(example).toBeVisible();
    await page.screenshot({ path: info.outputPath("examples.png") });
    await example.click();
    await expect(page.locator("#userInput")).toHaveValue("Make a two-week exam study plan");
    expect(saved).toContainEqual({
      customInstructions: "I mostly use Genyxo for: studying.\nAnswer briefly and to the point.\nAbout me: I teach maths",
    });
    await page.reload();
    await expect(example).toBeVisible();
    await page.getByRole("button", { name: "Hide the examples" }).click();
    await expect(example).toBeHidden();
    await page.reload();
    await expect(page.locator("#userInput")).toBeVisible();
    await expect(page.getByRole("heading", { name: "What do you need most often?" })).toBeHidden();
  });

test("a person with chats is not asked anything", async ({ page }) => {
  await open(page, [{ id: 3, title: "Old chat", lastActivityAt: "2026-01-01T00:00:00Z" }]);
  await expect(page.getByText("Old chat").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "What do you need most often?" })).toBeHidden();
});
