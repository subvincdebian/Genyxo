import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const chat = { id: 41, title: "Answers", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
const history = [
  { id: 1, sender: "user", content: "Name a planet" },
  { id: 2, sender: "bot", content: "Mars.", model: "google/gemini-2.5-flash" },
  { id: 3, sender: "bot", content: "Jupiter.", model: "openai/gpt-5-mini", alternativeToMessageId: 2 },
  { id: 4, sender: "user", content: "Another one" },
  { id: 5, sender: "bot", content: "Saturn." },
];

test("an answer's actions: rating, the More menu, alternatives and comparing them", async ({ page }) => {
  const ratings: unknown[] = [];
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/41") { await route.fulfill({ json: history, headers: { "X-Has-More": "0" } }); return true; }
    if (path === "/chat/messages/5/rating") { ratings.push(route.request().postDataJSON()); await route.fulfill({ json: {} }); return true; }
    return false;
  });
  await page.goto("/chat?id=41");

  const answers = page.locator("#chatBox .bot-message");
  await expect(answers).toHaveCount(3);
  // The alternative sits right after its original, labelled, and only that pair can be compared.
  await expect(answers.nth(1)).toHaveAttribute("data-alternative-to", "2");
  await expect(answers.nth(1).locator(".variant-label")).toHaveText("Alternative answer");
  await expect(answers.nth(0).getByRole("button", { name: "Compare answers" })).toBeVisible();
  await expect(answers.nth(2).getByRole("button", { name: "Compare answers" })).toHaveCount(0);
  // The newest answer is the one marked latest; the model shows under answers that have one.
  await expect(page.locator("#chatBox .latest-bot-message")).toHaveCount(1);
  await expect(answers.nth(2)).toHaveClass(/latest-bot-message/);
  await expect(answers.nth(0).locator(".message-meta")).toHaveText(/Gemini 2.5 Flash/);

  // Rating: one choice per answer.
  const last = answers.nth(2);
  await last.hover();
  await last.getByRole("button", { name: "Like", exact: true }).click();
  await expect(last.getByRole("button", { name: "Like", exact: true })).toHaveAttribute("aria-pressed", "true");
  await last.getByRole("button", { name: "Dislike" }).click();
  await expect(last.getByRole("button", { name: "Like", exact: true })).toHaveAttribute("aria-pressed", "false");
  expect(ratings).toEqual([{ rating: "like" }, { rating: "dislike" }]);

  // The More menu opens, closes on Escape and on a click elsewhere.
  const more = last.getByRole("button", { name: "More" });
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(last.locator(".bot-more-menu")).toHaveClass(/show/);
  await page.keyboard.press("Escape");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await page.locator("#userInput").click();
  await expect(more).toHaveAttribute("aria-expanded", "false");

  // Reading mode opens this answer.
  await more.click();
  await last.getByRole("menuitem", { name: "Reading mode" }).click();
  await expect(page.locator("dialog[open]")).toContainText("Saturn.");
});
