import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const id = "00000000-0000-4000-8000-000000000001";
const broken = "00000000-0000-4000-8000-000000000002";
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#fff"/><rect x="200" y="300" width="60" height="300" fill="#2a78d6"/><rect x="500" y="200" width="60" height="400" fill="#2a78d6"/></svg>`;
const card = (file: object) => `\n\n\`\`\`genyxo-file\n${JSON.stringify(file)}\n\`\`\`\n\n`;

for (const theme of ["dark", "light"])
  test(`a chart is drawn right in the answer (${theme})`, async ({ page }, info) => {
    await authenticate(page);
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    const reply = `Here it is.${card({ id, kind: "chart", title: "Coffee sales", whole: true })}${card({ id: broken, kind: "board", title: "Plan", whole: true })}`;
    await mockApi(page, async (route, path) => {
      if (path.startsWith("/chat/artifacts/")) {
        await route.fulfill(path.includes(broken) ? { status: 404, json: {} } : { contentType: "image/svg+xml", body: svg });
        return true;
      }
      if (path !== "/chat/stream") return false;
      const events = [{ conversationId: 41, messageId: 501 }, { token: reply }, { status: "done", creditBalance: 140 }];
      await route.fulfill({
        headers: { "content-type": "text/event-stream" },
        body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
      });
      return true;
    });
    await page.goto("/chat");
    await page.locator("#userInput").fill("Draw the sales");
    await page.keyboard.press("Enter");
    const cards = page.locator(".gx-file-card");
    await expect(cards).toHaveCount(2);
    const picture = cards.nth(0).getByRole("img", { name: "Coffee sales" });
    await expect.poll(() => picture.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(1280);
    await expect(cards.nth(0).getByRole("link")).toHaveText(["PDF", "SVG", "CSV"]);
    await expect(cards.nth(1).getByRole("img", { name: "Plan" })).toHaveCount(0);
    await expect(cards.nth(1)).toContainText("Board");
    await page.screenshot({ path: info.outputPath("card.png") });
  });
