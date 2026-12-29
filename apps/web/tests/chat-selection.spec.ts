import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const chat = { id: 49, title: "Selection", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
const ANSWER = [
  "Photosynthesis turns light into chemical energy. Plants capture light with chlorophyll.",
  "",
  "The light reactions happen in the thylakoid membranes and produce ATP and NADPH.",
  "",
  "The Calvin cycle then fixes carbon dioxide into sugars.",
].join("\n");
const LONG = `${"Chloroplasts are organelles that conduct photosynthesis, capturing the energy of sunlight. ".repeat(7)}`.trim();
const sse = (text: string) =>
  [{ conversationId: 49, messageId: 9 }, { token: text }, { status: "done", messageId: 501, creditBalance: 90 }].map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");

async function open(page: Page, extra?: (route: Route, path: string) => Promise<boolean>, content = ANSWER) {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/49") { await route.fulfill({ json: [{ id: 1, sender: "user", content: "How does photosynthesis work?" }, { id: 2, sender: "bot", content }], headers: { "X-Has-More": "0" } }); return true; }
    return extra ? extra(route, path) : false;
  });
  await page.goto("/chat?id=49");
  await expect(page.locator("#chatBox .bot-message")).toHaveCount(1);
  await settled(page.locator("#chatBox .bot-message [data-answer] p").last());
  return page.locator("#chatBox .bot-message [data-answer] p");
}

/** Waits until the text has stopped moving after the page loads. */
async function settled(target: Locator) {
  await target.evaluate(async (element) => {
    await document.fonts.ready;
    let last = "";
    for (let still = 0; still < 20; ) {
      await new Promise(requestAnimationFrame);
      const { x, y, width, height } = element.getBoundingClientRect();
      const now = [x, y, width, height].join();
      still = now === last ? still + 1 : 0;
      last = now;
    }
  });
}

/** Selects an element's text by dragging across it, as a person would. */
async function drag(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + Math.min(box.height / 2, 10));
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 4, box.y + box.height - Math.min(box.height / 2, 10), { steps: 6 });
  await page.mouse.up();
}

/** Selects characters [from, to) of an element's first text node. */
async function selectText(target: Locator, from: number, to: number) {
  await target.evaluate(
    (element, [start, end]) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const text = walker.nextNode() as Text;
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, Math.min(end, text.length));
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      element.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    },
    [from, to],
  );
}

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Selected text" });

test("only the actions that fit the selection are offered", async ({ page }) => {
  const paragraphs = await open(page, undefined, `${ANSWER}\n\n${LONG}\n\n\`\`\`js\nconst sum = [1, 2, 3].reduce((a, b) => a + b, 0);\n\`\`\``);
  // A few characters: explain it, translate it, or ask.
  await selectText(paragraphs.nth(0), 0, 5);
  await expect(toolbar(page).getByRole("button")).toHaveText(["Explain", "Translate", "Ask…"]);
  // A sentence: everything fits.
  await selectText(paragraphs.nth(1), 0, 81);
  await expect(toolbar(page).getByRole("button")).toHaveText(["Explain", "Tell me more", "Simpler", "Translate", "Ask…"]);
  // Over 200 characters: too long to "explain" as a phrase; over 500: too long to "tell more" about.
  await selectText(paragraphs.nth(3), 0, 300);
  await expect(toolbar(page).getByRole("button")).toHaveText(["Tell me more", "Simpler", "Translate", "Ask…"]);
  await selectText(paragraphs.nth(3), 0, 600);
  await expect(toolbar(page).getByRole("button")).toHaveText(["Simpler", "Translate", "Ask…"]);
  // Code is explained, not translated.
  await selectText(page.locator("#chatBox [data-answer] pre code > span").first(), 0, 9);
  await expect(toolbar(page).getByRole("button")).toHaveText(["Explain", "Ask…"]);
});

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
  await expect(toolbar(page)).toBeVisible();
  // It arrives with motion: the panel animates in.
  expect(await toolbar(page).locator("..").evaluate((menu) => getComputedStyle(menu).animationName)).toMatch(/menu-in/);
  // Above the selection, inside the window.
  const [menuBox, textBox] = [await toolbar(page).boundingBox(), await paragraphs.nth(1).boundingBox()];
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(textBox!.y + 2);
  expect(menuBox!.x).toBeGreaterThanOrEqual(8);

  await toolbar(page).getByRole("button", { name: "Explain" }).click();
  await expect(toolbar(page)).toHaveCount(0);
  expect(sent.message).toBe("> The light reactions happen in the thylakoid membranes and produce ATP and NADPH.\n\nExplain this.");
  const question = page.locator("#chatBox .user-message").last();
  await expect(question.locator(".user-message-quote")).toHaveText("The light reactions happen in the thylakoid membranes and produce ATP and NADPH.");
  await expect(question.locator(".user-message-text")).toHaveText("Explain this.");
  await expect(page.locator("#chatBox .bot-message").last()).toContainText("ATP is the cell's energy currency.");
  await expect(page.locator("#userInput")).toHaveValue("my unfinished draft");
});

test("the toolbar works from the keyboard: Tab in, arrows, letters, the list and Escape", async ({ page }) => {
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
  await expect(toolbar(page)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Press Tab" })).toHaveCount(1);

  await page.keyboard.press("Tab");
  await expect(toolbar(page).getByRole("button", { name: "Explain" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(toolbar(page).getByRole("button", { name: "Translate" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(toolbar(page).getByRole("button", { name: "Ask…" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(toolbar(page).getByRole("button", { name: "Explain" })).toBeFocused();
  // One tab stop: only the focused item is in the tab order.
  expect(await toolbar(page).getByRole("button").evaluateAll((buttons) => buttons.filter((button) => button.tabIndex === 0).length)).toBe(1);

  // Ask: the selection stays marked while typing; Escape goes back.
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const field = page.getByRole("textbox", { name: "Ask about this…" });
  await expect(field).toBeFocused();
  expect(await page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has("gx-quote"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(toolbar(page).getByRole("button", { name: "Ask…" })).toBeFocused();

  // A letter jumps to the next item starting with it; ↓ opens the list with its first choice focused.
  await page.keyboard.press("t");
  await expect(toolbar(page).getByRole("button", { name: "Translate" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const languages = page.getByRole("menu", { name: "Translate into" });
  await expect(languages.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(toolbar(page).getByRole("button", { name: "Translate" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(languages.getByRole("menuitem").first()).toBeFocused();
  await languages.getByRole("menuitem", { name: "French" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => sent.message).toMatch(/^> The C?\n\nTranslate this into French\.$/);
});

test("Escape and a click elsewhere close the toolbar", async ({ page }) => {
  const paragraphs = await open(page);
  await drag(page, paragraphs.first());
  await expect(toolbar(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(toolbar(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.getSelection()!.isCollapsed)).toBe(true);
  await drag(page, paragraphs.first());
  await expect(toolbar(page)).toBeVisible();
  await page.mouse.click(5, 300);
  await expect(toolbar(page)).toHaveCount(0);
});

test("rewrite a part in place from Ask, see what changed, and undo it", async ({ page }) => {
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
  await toolbar(page).getByRole("button", { name: "Ask…" }).click();
  const modes = page.getByRole("radiogroup", { name: "What to do with it" });
  await expect(modes.getByRole("radio", { name: "Ask" })).toHaveAttribute("aria-checked", "true");
  await modes.getByRole("radio", { name: "Rewrite" }).click();
  await expect(page.getByRole("textbox", { name: "How should it change?" })).toBeFocused();
  await page.getByRole("group", { name: "Quick rewrites" }).getByRole("button", { name: "Shorter" }).click();

  const bot = page.locator("#chatBox .bot-message");
  await expect(bot.getByRole("status").filter({ hasText: "Rewriting the selected part · Shorter" })).toBeVisible();
  await expect(paragraphs.nth(1)).toHaveClass(/gx-revising/);
  expect(body).toEqual({ selection: "The light reactions happen in the thylakoid membranes and produce ATP and NADPH.", instruction: expect.stringContaining("shorter") });

  await expect(bot.getByRole("status").filter({ hasText: "Edited · Shorter" })).toBeVisible();
  await expect(paragraphs.nth(1)).toHaveText("Light reactions in the thylakoids make ATP and NADPH.");
  await expect(paragraphs.nth(1)).toHaveClass(/gx-revised/);
  await expect(paragraphs.nth(0)).not.toHaveClass(/gx-revised/);
  await expect(bot.getByRole("button", { name: "Show changes" })).toBeFocused();
  await bot.getByRole("button", { name: "Show changes" }).click();
  const diff = bot.getByLabel("What changed");
  await expect(diff).toHaveText("The light Light reactions happen in the thylakoid membranes and produce thylakoids make ATP and NADPH.");
  expect(await diff.locator("del").first().evaluate((element) => getComputedStyle(element).textDecorationLine)).toContain("line-through");

  await bot.getByRole("button", { name: "Undo" }).click();
  await expect(paragraphs.nth(1)).toHaveText("The light reactions happen in the thylakoid membranes and produce ATP and NADPH.");
  await expect(bot.getByRole("status").filter({ hasText: "Edited" })).toHaveCount(0);
});

test("an answer offers no fact-check button or menu item", async ({ page }) => {
  await open(page);
  const bot = page.locator("#chatBox .bot-message");
  await expect(bot.getByRole("button", { name: "Check facts" })).toHaveCount(0);
  await bot.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem").first()).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Check facts" })).toHaveCount(0);
});

test("solid glass for more contrast, no motion when reduced, and below the text on touch", async ({ page }) => {
  await page.emulateMedia({ contrast: "more", reducedMotion: "reduce" } as Parameters<Page["emulateMedia"]>[0]);
  const paragraphs = await open(page);
  await drag(page, paragraphs.nth(1));
  await expect(toolbar(page)).toBeVisible();
  const menu = toolbar(page).locator("..");
  expect(await menu.evaluate((element) => getComputedStyle(element).backdropFilter)).toBe("none");
  expect(await menu.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  // With motion reduced, Escape closes at once.
  await page.keyboard.press("Escape");
  expect(await toolbar(page).count()).toBe(0);

  // A touch selection: the system's own menu sits above, so this one goes below.
  await paragraphs.nth(1).evaluate((paragraph) => {
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    paragraph.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
    paragraph.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" }));
  });
  await expect(toolbar(page)).toBeVisible();
  const [menuBox, textBox] = [await toolbar(page).boundingBox(), await paragraphs.nth(1).boundingBox()];
  expect(menuBox!.y).toBeGreaterThanOrEqual(textBox!.y + textBox!.height - 2);
});
