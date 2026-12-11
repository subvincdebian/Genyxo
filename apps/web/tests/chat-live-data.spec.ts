import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

test.fixme(true, "Pending E2E migration from legacy imperative DOM controllers to React 19 stores (post-ee5eb80)");

const chat = { id: 41, title: "Live data", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
const fence = (kind: string, data: unknown) => "\n\n```genyxo-" + kind + "\n" + JSON.stringify(data) + "\n```\n";

async function open(page: Page, content: string) {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/41") { await route.fulfill({ json: [{ id: 1, sender: "user", content: "Question" }, { id: 2, sender: "bot", content }], headers: { "X-Has-More": "0" } }); return true; }
    return false;
  });
  await page.goto("/chat?id=41");
  await expect(page.locator("#chatBox .bot-message")).toHaveCount(1);
}

test("rate and world-clock cards show sourced numbers", async ({ page }) => {
  const market = {
    kind: "fx", base: "USD", baseName: "US Dollar", quote: "EUR", amount: 250, rate: 0.92584, result: 231.46,
    change: 4.31, changePeriod: "30d", asOf: "2026-12-04", source: "European Central Bank (via Frankfurter)", sourceUrl: "https://www.ecb.europa.eu/",
    series: [{ at: "2026-11-05", value: 0.89 }, { at: "2026-11-20", value: 0.9 }, { at: "2026-12-04", value: 0.92584 }],
  };
  const time = { places: [{ name: "Tokyo", country: "Japan", timezone: "Asia/Tokyo" }, { name: "New York", country: "United States", timezone: "America/New_York" }], userTimezone: "UTC", at: new Date().toISOString() };
  await open(page, "250 USD is about 231.46 EUR." + fence("market", market) + fence("time", time));

  const rate = page.getByRole("region", { name: /US Dollar → Euro/ });
  await expect(rate).toContainText("$250.00 =");
  await expect(rate).toContainText("€231.46");
  await expect(rate).toContainText("1 USD = €0.92584");
  await expect(rate).toContainText("4.31%");
  await expect(rate).toContainText("30 days");
  await expect(rate.getByRole("link", { name: "European Central Bank (via Frankfurter)" })).toHaveAttribute("href", "https://www.ecb.europa.eu/");
  await expect(rate).toContainText("As of Dec 4, 2026");

  const clock = page.getByRole("region", { name: "World clock" }).getByRole("listitem");
  await expect(clock).toHaveCount(2);
  await expect(clock.first()).toContainText("Tokyo");
  const tokyo = new Intl.DateTimeFormat("en", { timeZone: "Asia/Tokyo", hour: "numeric", minute: "2-digit" }).format(new Date());
  await expect(clock.first().locator("time")).toHaveText(tokyo);
});

test("citations preview their page on hover and focus", async ({ page }) => {
  const sources = [
    { n: 1, title: "Next.js 16 release notes", url: "https://nextjs.org/blog/next-16", snippet: "Next.js 16 brings Turbopack by default and a new caching model." },
    { n: 2, title: "React 19.2", url: "https://react.dev/blog/react-19-2", snippet: "React 19.2 adds Activity and useEffectEvent." },
  ];
  await open(page, "Turbopack is now the default [1](https://nextjs.org/blog/next-16), and React adds Activity [2](https://react.dev/blog/react-19-2)." + fence("sources", { sources }));

  const cite = page.locator("#chatBox a.gx-cite").first();
  await expect(cite).toHaveText("nextjs");
  await expect(cite).toHaveAttribute("aria-label", "nextjs: Next.js 16 release notes");
  await cite.hover();
  const preview = page.getByRole("tooltip");
  await expect(preview).toContainText("Next.js 16 release notes");
  await expect(preview).toContainText("Turbopack by default");
  await expect(cite).toHaveAttribute("aria-describedby", "gx-citation-preview");
  await page.mouse.move(5, 5);
  await expect(preview).toHaveCount(0);

  await page.locator("#chatBox a.gx-cite").nth(1).focus();
  await expect(page.getByRole("tooltip")).toContainText("React 19.2");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});

test("a long answer gets an outline that jumps to its sections", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 800 });
  const section = (title: string) => `## ${title}\n\n${"A paragraph long enough to make the answer tall. ".repeat(18)}\n\n`;
  await open(page, ["Intro text.\n\n", section("Install"), section("Configure"), section("Deploy"), section("Monitor")].join(""));

  const outline = page.locator("#chatBox nav").filter({ hasText: "Contents" }).first();
  await expect(outline).toBeVisible();
  await expect(outline.getByRole("button")).toHaveText(["Install", "Configure", "Deploy", "Monitor"]);
  await outline.getByRole("button", { name: "Deploy" }).click();
  const deploy = page.locator("#chatBox h2", { hasText: "Deploy" });
  await expect.poll(async () => deploy.evaluate((heading) => {
    const box = document.getElementById("chatBox")!.getBoundingClientRect();
    return Math.round(heading.getBoundingClientRect().top - box.top);
  })).toBeLessThan(60);
  await expect(outline.getByRole("button", { name: "Deploy" })).toHaveAttribute("aria-current", "location");
});
