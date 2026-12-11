import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

test.fixme(true, "Pending E2E migration from legacy imperative DOM controllers to React 19 stores (post-ee5eb80)");

const chat = { id: 43, title: "Math", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };

async function open(page: Page, content: string) {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/43") { await route.fulfill({ json: [{ id: 1, sender: "user", content: "Solve it" }, { id: 2, sender: "bot", content }], headers: { "X-Has-More": "0" } }); return true; }
    return false;
  });
  await page.goto("/chat?id=43");
  await expect(page.locator("#chatBox .bot-message")).toHaveCount(1);
  return page.locator("#chatBox .bot-message .message-content");
}

const SOLUTION = [
  "Solve $x^2 - 5x + 6 = 0$ for \\(x \\in \\mathbb{R}\\).",
  "",
  "$$",
  "\\begin{aligned}",
  "x^2 - 5x + 6 &= 0 \\\\",
  "(x - 2)(x - 3) &= 0 \\\\",
  "x_1 = 2,\\quad x_2 &= 3",
  "\\end{aligned}",
  "$$",
  "",
  "1. The discriminant:",
  "   \\[ D = b^2 - 4ac = 25 - 24 = 1 \\]",
  "2. Water is $\\ce{H2O}$; it costs $5 and $10 at the shop.",
  "",
  "| Value | Formula |",
  "|---|---|",
  "| mean | $\\bar{x} = \\frac{1}{n}\\sum_{i=1}^{n} x_i$ |",
  "",
  "Keep `$HOME` literal, and this is broken: $\\frac{1}{$ but the rest is fine.",
].join("\n");

test("formulas render with KaTeX, and nothing else in the answer breaks", async ({ page }) => {
  const answer = await open(page, SOLUTION);

  // Inline, display, inside a list and inside a table.
  await expect(answer.locator(".gx-math-inline .katex")).toHaveCount(4);
  await expect(answer.locator(".gx-math-block .katex-display")).toHaveCount(2);
  await expect(answer.locator("ol > li").first().locator(".gx-math-block")).toHaveCount(1);
  await expect(answer.locator("ol > li")).toHaveCount(2);
  await expect(answer.locator("table td .katex")).toHaveCount(1);
  await expect(answer.locator(".katex-html").first()).toBeVisible();

  // The aligned steps keep each line.
  const steps = answer.locator(".gx-math-block").first();
  await expect(steps.locator(".katex-html")).toContainText("(x−2)(x−3)");

  // Money, inline code and LaTeX that cannot be read are left as written.
  await expect(answer.locator("ol > li").nth(1)).toContainText("it costs $5 and $10 at the shop.");
  await expect(answer.locator("p code").filter({ hasText: "$HOME" })).toHaveCount(1);
  const broken = answer.locator(".gx-math-error");
  await expect(broken).toHaveText("$\\frac{1}{$");
  await expect(broken).toHaveAttribute("title", /end of input/);
  await expect(answer).toContainText("but the rest is fine.");
});

test("a formula copies as its LaTeX", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const answer = await open(page, "Pythagoras:\n\n$$a^2 + b^2 = c^2$$\n");
  const block = answer.locator(".gx-math-block");
  await block.hover();
  const copy = block.getByRole("button", { name: "Copy LaTeX" });
  await expect(copy).toBeVisible();
  await copy.click();
  await expect(block.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("a^2 + b^2 = c^2");

  // Selecting the answer copies formulas as LaTeX too.
  await answer.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
  });
  const copied = await answer.evaluate((node) => {
    const data = new DataTransfer();
    node.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData("text/plain");
  });
  expect(copied).toContain("Pythagoras:");
  expect(copied).toContain("$$\na^2 + b^2 = c^2\n$$");
});

test("a wide formula scrolls inside its frame instead of widening the answer", async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  const terms = Array.from({ length: 40 }, (_, index) => `x_{${index + 1}}`).join(" + ");
  const answer = await open(page, `$$S = ${terms}$$`);
  const scroll = answer.locator(".gx-math-scroll");
  const { client, width, answerWidth } = await scroll.evaluate((node) => ({
    client: node.clientWidth,
    width: node.scrollWidth,
    answerWidth: node.closest(".message-content")!.getBoundingClientRect().width,
  }));
  expect(width).toBeGreaterThan(client);
  expect(client).toBeLessThanOrEqual(Math.ceil(answerWidth));
});
