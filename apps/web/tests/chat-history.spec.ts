import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

test.fixme(true, "Pending E2E migration from legacy imperative DOM controllers to React 19 stores (post-ee5eb80)");

const chat = { id: 41, title: "Long project", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
const PAGE = 80;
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
  await expect(box.locator(".message")).toHaveCount(PAGE);
  expect(requests).toEqual([`?limit=${PAGE}`]);
  await expect.poll(() => box.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThan(4);
  await expect(box.locator(".latest-bot-message")).toHaveCount(1);
  await expect(box.locator(".bot-message").last()).toHaveClass(/latest-bot-message/);

  // Scrolling up pulls in the older pages, oldest first in reading order.
  await box.hover();
  for (let step = 0; step < 80 && (await box.locator(".message").count()) < all.length; step++) {
    await page.mouse.wheel(0, -2500);
    await page.waitForTimeout(60);
  }
  await expect(box.locator(".message")).toHaveCount(all.length);
  // The server says when nothing older is left, so no empty page is asked for.
  await expect(box.locator(".gx-history-more")).toHaveAttribute("data-state", "start");
  expect(requests).toEqual([`?limit=${PAGE}`, `?before=161&limit=${PAGE}`, `?before=81&limit=${PAGE}`]);
  const questions = await box.locator(".user-message").evaluateAll((nodes) => nodes.map((node) => Number(node.textContent?.match(/Question (\d+)/)?.[1])));
  expect(questions).toEqual(Array.from({ length: 120 }, (_, turn) => turn));
  await expect(box.locator(".latest-bot-message")).toHaveCount(1);
});
