import { expect, test, type Page, type Route } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

test.fixme(true, "Pending E2E migration from legacy imperative DOM controllers to React 19 stores (post-ee5eb80)");

const chat = { id: 51, title: "Next", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
const NEXT = ["Show an example in Python", "Compare it with recursion", "Quiz me on this"];
const REPLY = `A loop repeats a block while a condition holds.\n\n\`\`\`genyxo-next\n${JSON.stringify(NEXT)}\n\`\`\``;
/** The reply in small tokens, as a model streams it: the block arrives in pieces. */
const stream = () =>
  [
    { conversationId: 51, messageId: 8 },
    ...(REPLY.match(/[\s\S]{1,7}/g) || []).map((token) => ({ token })),
    { status: "next", suggestions: NEXT },
    { status: "done", creditBalance: 90 },
  ]
    .map((event) => `data: ${JSON.stringify(event)}\n\n`)
    .join("");

async function open(page: Page, history: unknown[], extra?: (route: Route, path: string) => Promise<boolean>) {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/51") { await route.fulfill({ json: history, headers: { "X-Has-More": "0" } }); return true; }
    return extra ? extra(route, path) : false;
  });
  await page.goto("/chat?id=51");
  // The chat restores its own draft as it opens: type only once it has.
  await expect(page.locator("#chatBox .bot-message")).toHaveCount((history as { sender: string }[]).filter((message) => message.sender === "bot").length);
  await expect(page.locator("#userInput")).toBeEnabled();
}

const ghost = (page: Page) => page.locator(".gx-next-ghost");

test("after an answer, the composer offers what to send next: Tab takes it, ↓ shows another", async ({ page }) => {
  await open(page, [{ id: 1, sender: "user", content: "Hi" }, { id: 2, sender: "bot", content: "Hello! What are you learning?" }], async (route, path) => {
    if (path !== "/chat/stream") return false;
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: stream() });
    return true;
  });
  // No suggestions yet: the usual placeholder.
  await expect(ghost(page)).toBeHidden();
  await page.locator("#userInput").fill("What is a loop?");
  await page.keyboard.press("Enter");
  await expect(page.locator("#chatBox .user-message")).toHaveCount(2);

  const answer = page.locator("#chatBox .bot-message").last();
  await expect(answer.locator(".bot-message-text")).toHaveText("A loop repeats a block while a condition holds.");
  // The block never shows in the answer, not even as a code block while it streamed.
  await expect(answer.locator(".ai-code-block, pre")).toHaveCount(0);
  expect(await answer.evaluate((element) => (element as HTMLElement & { _botText?: string })._botText)).toBe("A loop repeats a block while a condition holds.");

  const input = page.locator("#userInput");
  await expect(ghost(page)).toBeVisible();
  await expect(ghost(page).locator(".gx-next-text")).toHaveText("Show an example in Python");
  await expect(ghost(page).locator(".gx-next-count")).toHaveText("1/3");
  await expect(input).toHaveClass(/has-next/);
  await expect(input).toHaveAttribute("aria-describedby", "gxNextSuggestion");
  // The usual placeholder gives way to it instead of showing underneath.
  expect(await input.evaluate((element) => getComputedStyle(element, "::placeholder").opacity)).toBe("0");

  await input.focus();
  await page.keyboard.press("ArrowDown");
  await expect(ghost(page).locator(".gx-next-text")).toHaveText("Compare it with recursion");
  await expect(ghost(page).locator(".gx-next-count")).toHaveText("2/3");
  await page.keyboard.press("Tab");
  await expect(input).toHaveValue("Compare it with recursion");
  await expect(input).toBeFocused();
  await expect(ghost(page)).toBeHidden();

  // Typing your own message hides it; an empty composer brings it back.
  await input.fill("");
  await expect(ghost(page)).toBeVisible();
  await input.pressSequentially("Why");
  await expect(ghost(page)).toBeHidden();
  await input.fill("");
  // On touch, the key cap takes it too.
  await ghost(page).getByRole("button", { name: /Use suggestion/ }).click();
  await expect(input).toHaveValue("Compare it with recursion");
});

test("a chat opens with its latest answer's suggestions, and a new chat has none", async ({ page }) => {
  await open(page, [
    { id: 1, sender: "user", content: "What is a loop?" },
    { id: 2, sender: "bot", content: "A loop repeats a block.", meta: { next: ["Show a while loop", "When do loops end?"] } },
  ]);
  await expect(ghost(page).locator(".gx-next-text")).toHaveText("Show a while loop");
  // Tab with something typed is the normal Tab.
  await page.locator("#userInput").fill("x");
  await expect(ghost(page)).toBeHidden();
  await page.locator("#userInput").fill("");

  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(ghost(page)).toBeHidden();
  await expect(page.locator("#userInput")).not.toHaveClass(/has-next/);
});

test("sending a message clears the suggestion until the next answer", async ({ page }) => {
  await open(page, [
    { id: 1, sender: "user", content: "What is a loop?" },
    { id: 2, sender: "bot", content: "A loop repeats a block.", meta: { next: ["Show a while loop"] } },
  ], async (route, path) => {
    if (path !== "/chat/stream") return false;
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: `data: ${JSON.stringify({ conversationId: 51, messageId: 9 })}\n\ndata: ${JSON.stringify({ token: "Sure." })}\n\ndata: ${JSON.stringify({ status: "done", creditBalance: 90 })}\n\n` });
    return true;
  });
  await expect(ghost(page)).toBeVisible();
  await page.locator("#userInput").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#chatBox .user-message").last()).toHaveText(/Show a while loop/);
  await expect(page.locator("#chatBox .bot-message").last()).toContainText("Sure.");
  // That answer suggested nothing: the usual placeholder is back.
  await expect(ghost(page)).toBeHidden();
});
