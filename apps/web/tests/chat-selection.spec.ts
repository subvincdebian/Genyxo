import { expect, test, type Page, type Route } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const chat = { id: 49, title: "Selection", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
const ANSWER = [
  "Photosynthesis turns light into chemical energy. Plants capture light with chlorophyll.",
  "",
  "The light reactions happen in the thylakoid membranes and produce ATP and NADPH.",
  "",
  "The Calvin cycle then fixes carbon dioxide into sugars.",
].join("\n");
const sse = (text: string) =>
  [{ conversationId: 49, messageId: 9 }, { token: text }, { status: "done", creditBalance: 90 }].map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");

async function open(page: Page, extra?: (route: Route, path: string) => Promise<boolean>) {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/49") { await route.fulfill({ json: [{ id: 1, sender: "user", content: "How does photosynthesis work?" }, { id: 2, sender: "bot", content: ANSWER }], headers: { "X-Has-More": "0" } }); return true; }
    return extra ? extra(route, path) : false;
  });
  await page.goto("/chat?id=49");
  await expect(page.locator("#chatBox .bot-message")).toHaveCount(1);
  return page.locator("#chatBox .bot-message .bot-message-text p");
}

/** Selects a paragraph's text by dragging across it, as a person would. */
async function drag(page: Page, paragraph: import("@playwright/test").Locator) {
  const box = (await paragraph.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
}

test("select part of an answer and ask about it: the question goes out with the quote", async ({ page }) => {
  let sent: { message?: string } = {};
  const paragraphs = await open(page, async (route, path) => {
    if (path !== "/chat/stream") return false;
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: sse("ATP is the cell's energy currency.") });
    return true;
  });
  // A draft in the composer survives the question.
  await page.locator("#userInput").fill("my unfinished draft");
  await drag(page, paragraphs.nth(1));
  const toolbar = page.getByRole("toolbar", { name: "Selected text" });
  await expect(toolbar).toBeVisible();
  await expect(toolbar.getByRole("button")).toHaveText(["Explain", "Simpler", "Tell me more", "Translate", "Check it", "Rewrite", "Ask…"]);
  // Above the selection, inside the window.
  const [menuBox, textBox] = [await toolbar.boundingBox(), await paragraphs.nth(1).boundingBox()];
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(textBox!.y + 2);
  expect(menuBox!.x).toBeGreaterThanOrEqual(8);

  await toolbar.getByRole("button", { name: "Explain" }).click();
  await expect(toolbar).toHaveCount(0);
  expect(sent.message).toBe("> The light reactions happen in the thylakoid membranes and produce ATP and NADPH.\n\nExplain this.");
  const question = page.locator("#chatBox .user-message").last();
  await expect(question.locator(".user-message-quote")).toHaveText("The light reactions happen in the thylakoid membranes and produce ATP and NADPH.");
  await expect(question.locator(".user-message-text")).toHaveText("Explain this.");
  await expect(page.locator("#chatBox .bot-message").last()).toContainText("ATP is the cell's energy currency.");
  await expect(page.locator("#userInput")).toHaveValue("my unfinished draft");
});

test("the toolbar works from the keyboard: Tab in, arrows, letters, submenus and Escape", async ({ page }) => {
  let sent: { message?: string } = {};
  const paragraphs = await open(page, async (route, path) => {
    if (path !== "/chat/stream") return false;
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: sse("Le cycle de Calvin…") });
    return true;
  });
  // Select with the keyboard (Shift+arrows extend the selection).
  await paragraphs.nth(2).evaluate((paragraph) => {
    const range = document.createRange();
    range.setStart(paragraph.firstChild!, 0);
    range.setEnd(paragraph.firstChild!, 4);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
  });
  await page.keyboard.press("Shift+ArrowRight");
  const toolbar = page.getByRole("toolbar", { name: "Selected text" });
  await expect(toolbar).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Press Tab" })).toHaveCount(1);

  await page.keyboard.press("Tab");
  await expect(toolbar.getByRole("button", { name: "Explain" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(toolbar.getByRole("button", { name: "Simpler" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(toolbar.getByRole("button", { name: "Ask…" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(toolbar.getByRole("button", { name: "Explain" })).toBeFocused();
  // One tab stop: only the focused item is in the tab order.
  expect(await toolbar.getByRole("button").evaluateAll((buttons) => buttons.filter((button) => button.tabIndex === 0).length)).toBe(1);

  // Ask…: the selection stays marked while typing; Escape goes back to the toolbar.
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const field = page.getByRole("textbox", { name: "Ask about this…" });
  await expect(field).toBeFocused();
  expect(await page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has("gx-quote"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(toolbar.getByRole("button", { name: "Ask…" })).toBeFocused();

  // A letter jumps to the next item starting with it; ↓ opens a submenu with its first choice focused.
  await page.keyboard.press("t");
  await expect(toolbar.getByRole("button", { name: "Tell me more" })).toBeFocused();
  await page.keyboard.press("t");
  await expect(toolbar.getByRole("button", { name: "Translate" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const languages = page.getByRole("menu", { name: "Translate into" });
  await expect(languages.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(toolbar.getByRole("button", { name: "Translate" })).toBeFocused();
  await page.keyboard.press("Enter");
  await languages.getByRole("menuitem", { name: "French" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => sent.message).toMatch(/^> The C?\n\nTranslate this into French\.$/);
});

test("Escape closes the toolbar and clears the selection", async ({ page }) => {
  const paragraphs = await open(page);
  await drag(page, paragraphs.first());
  const toolbar = page.getByRole("toolbar", { name: "Selected text" });
  await expect(toolbar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(toolbar).toHaveCount(0);
  expect(await page.evaluate(() => document.getSelection()!.isCollapsed)).toBe(true);
  // Clicking elsewhere closes it too.
  await drag(page, paragraphs.first());
  await expect(toolbar).toBeVisible();
  await page.mouse.click(5, 300);
  await expect(toolbar).toHaveCount(0);
});

test("rewrite part of an answer in place, see what changed, and undo it", async ({ page }) => {
  let body: { selection?: string; instruction?: string } = {};
  const rewritten = ANSWER.replace("The light reactions happen in the thylakoid membranes and produce ATP and NADPH.", "Light reactions in the thylakoids make ATP and NADPH.");
  const paragraphs = await open(page, async (route, path) => {
    if (path === "/chat/messages/2/revise") {
      body = route.request().postDataJSON();
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.fulfill({ json: { content: rewritten, before: "The light reactions happen in the thylakoid membranes and produce ATP and NADPH.", after: "Light reactions in the thylakoids make ATP and NADPH.", canUndo: true } });
      return true;
    }
    if (path === "/chat/messages/2/revise/undo") {
      await route.fulfill({ json: { content: ANSWER, canUndo: false } });
      return true;
    }
    return false;
  });
  await drag(page, paragraphs.nth(1));
  await page.getByRole("toolbar", { name: "Selected text" }).getByRole("button", { name: "Rewrite" }).click();
  await page.getByRole("menu", { name: "Rewrite this part" }).getByRole("menuitem", { name: "Shorter" }).click();
  const bot = page.locator("#chatBox .bot-message");
  await expect(bot.getByRole("status").filter({ hasText: "Rewriting the selected part · Shorter" })).toBeVisible();
  await expect(paragraphs.nth(1)).toHaveClass(/gx-revising/);
  expect(body).toEqual({ selection: "The light reactions happen in the thylakoid membranes and produce ATP and NADPH.", instruction: expect.stringContaining("shorter") });

  await expect(bot.getByRole("status").filter({ hasText: "Edited · Shorter" })).toBeVisible();
  await expect(paragraphs.nth(1)).toHaveText("Light reactions in the thylakoids make ATP and NADPH.");
  // Only the rewritten part changed.
  await expect(paragraphs.nth(1)).toHaveClass(/gx-revised/);
  await expect(paragraphs.nth(0)).not.toHaveClass(/gx-revised/);
  await expect(paragraphs.nth(2)).toHaveText("The Calvin cycle then fixes carbon dioxide into sugars.");
  // Focus moves to the result for keyboard users.
  await expect(bot.getByRole("button", { name: "Show changes" })).toBeFocused();
  await bot.getByRole("button", { name: "Show changes" }).click();
  const diff = bot.getByLabel("What changed");
  await expect(diff).toHaveText("The light Light reactions happen in the thylakoid membranes and produce thylakoids make ATP and NADPH.");
  await expect(diff.locator("del").first()).toHaveText("The light");
  await expect(diff.locator("ins").first()).toContainText("Light");
  expect(await diff.locator("del").first().evaluate((element) => getComputedStyle(element).textDecorationLine)).toContain("line-through");

  await bot.getByRole("button", { name: "Undo" }).click();
  await expect(paragraphs.nth(1)).toHaveText("The light reactions happen in the thylakoid membranes and produce ATP and NADPH.");
  await expect(bot.getByRole("status").filter({ hasText: "Edited" })).toHaveCount(0);
});

test("the glass turns solid for more contrast, and the toolbar opens below on touch", async ({ page }) => {
  await page.emulateMedia({ contrast: "more" } as Parameters<Page["emulateMedia"]>[0]);
  const paragraphs = await open(page);
  await drag(page, paragraphs.nth(1));
  const toolbar = page.getByRole("toolbar", { name: "Selected text" });
  await expect(toolbar).toBeVisible();
  const menu = toolbar.locator("..");
  expect(await menu.evaluate((element) => getComputedStyle(element).backdropFilter)).toBe("none");
  await page.keyboard.press("Escape");

  // A touch selection: the system's own menu sits above, so this one goes below.
  await paragraphs.nth(1).evaluate((paragraph) => {
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    paragraph.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
    paragraph.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" }));
  });
  await expect(toolbar).toBeVisible();
  const [menuBox, textBox] = [await toolbar.boundingBox(), await paragraphs.nth(1).boundingBox()];
  expect(menuBox!.y).toBeGreaterThanOrEqual(textBox!.y + textBox!.height - 2);
});
