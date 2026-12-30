import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const chat = { id: 51, title: "Plan", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
const PLAN = `A one-page site for the cafe.\n\n\`\`\`genyxo-plan\n${JSON.stringify({ steps: ["Structure and texts", "Page design", "Check on a phone"] })}\n\`\`\``;
const mark = (done: number) => `\`\`\`genyxo-plan\n{"done": ${done}}\n\`\`\``;

async function open(page: Page, sent: string[]) {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/51") {
      await route.fulfill({ json: [{ id: 1, sender: "user", content: "Build a website for a cafe" }, { id: 2, sender: "bot", content: PLAN }], headers: { "X-Has-More": "0" } });
      return true;
    }
    if (path !== "/chat/stream") return false;
    sent.push((route.request().postDataJSON() as { message: string }).message);
    const reply = `${mark(0)}\n\nThe texts are ready.\n\n${mark(2)}`;
    const events = [{ conversationId: 51, messageId: 8 }, ...(reply.match(/[\s\S]{1,7}/g) ?? []).map((token) => ({ token })), { status: "done", messageId: 501, creditBalance: 90 }];
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") });
    return true;
  });
  await page.goto("/chat?id=51");
  await expect(page.locator(".gx-plan li")).toHaveCount(3);
  await expect(page.locator("#userInput")).toBeEnabled();
}

test("a plan starts with one button and then shows its progress in the new answer", async ({ page }, info) => {
  const sent: string[] = [];
  await open(page, sent);
  await page.screenshot({ path: info.outputPath("offer.png") });
  await page.getByRole("button", { name: "Start on the plan" }).click();
  await expect(page.locator("#chatBox .bot-message")).toHaveCount(2);
  expect(sent).toEqual(["Start working on the plan."]);
  const answers = page.locator("#chatBox .bot-message");
  await expect(answers.last().locator('.gx-plan li[data-status="done"]')).toHaveCount(2);
  await expect(answers.first().locator(".gx-plan")).toHaveCount(0);
  await expect(answers.last()).not.toContainText("done");
  await expect(page.locator(".gx-plan-offer")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("progress.png") });
});

test("changing the plan puts the start of the request in the field", async ({ page }) => {
  const sent: string[] = [];
  await open(page, sent);
  await page.getByRole("button", { name: "Change the plan" }).click();
  await expect(page.locator("#userInput")).toHaveValue("Change the plan: ");
  await expect(page.locator("#userInput")).toBeFocused();
  expect(sent).toEqual([]);
});
