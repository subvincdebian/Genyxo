import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const chat = { id: 41, title: "Long project", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
const PAGE = 60;
// 240 messages: ids 1…240, a question and an answer per turn.
const all = Array.from({ length: 240 }, (_, index) => {
  const id = index + 1;
  const turn = Math.floor(index / 2);
  return id % 2
    ? { id, sender: "user", content: `Question ${turn}` }
    : { id, sender: "bot", content: `Answer ${turn}\n\n- point one\n- point two\n\n\`\`\`js\nconst turn = ${turn};\n\`\`\`` };
});

test("a long chat opens on its latest message and loads earlier pages while scrolling up", async ({ page }) => {
  const requests: string[] = [];
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/41") {
      const url = new URL(route.request().url());
      requests.push(url.search);
      const before = Number(url.searchParams.get("before")) || Infinity;
      const limit = Number(url.searchParams.get("limit")) || 200;
      const older = all.filter((message) => message.id < before);
      await route.fulfill({ json: older.slice(-limit), headers: { "X-Has-More": older.length > limit ? "1" : "0" } });
      return true;
    }
    return false;
  });
  await page.goto("/chat?id=41");

  const box = page.locator("#chatBox");
  await expect(box.locator(".bot-message").last()).toContainText("Answer 119");
  // Only the latest page is asked for, and the view sits on the newest answer.
  expect(requests).toEqual([`?limit=${PAGE}`]);
  const log = page.getByRole("log");
  await expect.poll(() => log.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThan(4);
  await expect(box.locator(".latest-bot-message")).toHaveCount(1);
  await expect(box.locator(".bot-message").last()).toHaveClass(/latest-bot-message/);

  // Scrolling up pulls in the older pages by itself, each one once.
  await box.hover();
  test.slow();
  await expect(async () => {
    await page.mouse.wheel(0, -2500);
    await expect(box.getByText("Question 0", { exact: true })).toBeVisible({ timeout: 60 });
  }).toPass({ intervals: [10], timeout: 60_000 });
  await expect(box.getByText("Question 0", { exact: true })).toBeVisible();
  expect(requests).toEqual([`?limit=${PAGE}`, `?limit=${PAGE}&before=181`, `?limit=${PAGE}&before=121`, `?limit=${PAGE}&before=61`]);
  await expect(box.getByRole("button", { name: "Show earlier messages" })).toHaveCount(0);
});
