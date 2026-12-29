import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { settleAnswer } from "../src/fsd/features/conversation/model/answer-format";
import { readCsv } from "../src/fsd/widgets/chat/lib/table-data";
import { authenticate, mockApi } from "./fixtures";

const sample = readFileSync(path.join(__dirname, "../../desktop/tests/format-sample.md"), "utf8").replace(/\r\n/g, "\n");

async function open(page: Page, content: string, theme = "dark") {
  await authenticate(page);
  await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
  await mockApi(page);
  await page.route("**/api/chat/history/31**", (route) =>
    route.fulfill({
      json: [
        { id: 1, sender: "user", content: "Plan" },
        { id: 2, sender: "bot", content },
      ],
      headers: { "X-Has-More": "0" },
    }),
  );
  await page.goto("/chat?id=31");
  const answer = page.locator("[data-answer]");
  await expect(answer).toBeVisible();
  return answer;
}

test("half-written marks at the end of a streamed answer stay hidden", () => {
  expect(settleAnswer("Now **bold")).toBe("Now **bold**");
  expect(settleAnswer("Now **")).toBe("Now ");
  expect(settleAnswer("See [docs](https://exa")).toBe("See docs");
  expect(settleAnswer("Text\n\n| A | B |\n|--")).toBe("Text\n\n");
  expect(settleAnswer("Text\n\n| A | B |\n|---|---|")).toBe("Text\n\n| A | B |\n|---|---|");
  expect(settleAnswer("```ts\nconst a = b ** c")).toBe("```ts\nconst a = b ** c");
  expect(settleAnswer(sample)).toBe(sample);
});

test("CSV reads quoted cells and refuses uneven rows", () => {
  const table = readCsv('city,people\n"Kyiv, UA",2952000\nLviv,"717,000"');
  expect(table?.rows.map((row) => row.map((cell) => cell.text))).toEqual([
    ["Kyiv, UA", "2952000"],
    ["Lviv", "717,000"],
  ]);
  expect(table?.align).toEqual([null, "right"]);
  expect(readCsv("a,b\n1")).toBeNull();
  expect(readCsv("a,b\n<img src=x>,1")?.rows[0][0].html).toBe("&lt;img src=x&gt;");
});

test("every kind of block in a big answer is drawn", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const answer = await open(page, sample);

  await expect(answer.locator("aside")).toHaveCount(5);
  await expect(answer.locator("aside").first()).toContainText("Note");
  await expect(answer.locator("aside").nth(3)).toContainText("Проверьте ключи");
  await expect(answer.locator("kbd")).toHaveCount(2);
  await expect(answer.locator("mark")).toHaveText("назначить дату");
  await expect(answer.locator("p > sub").first()).toHaveText("2");
  await expect(answer).toContainText("цена $5 и $10");
  await expect(answer.locator("a.gx-cite")).toHaveText("web");
  await expect(answer.locator("input[type=checkbox]")).toHaveCount(2);

  await expect(answer.locator(".katex-display")).toHaveCount(4);
  await expect(answer).toContainText("\\broken{x");

  const fold = answer.locator("details");
  await expect(fold.getByText("одна команда")).toBeHidden();
  await fold.locator("summary").click();
  await expect(fold.getByText("одна команда")).toBeVisible();

  const code = answer.locator("figure").filter({ hasText: "src/orders/total.ts" });
  await expect(code.locator("[style*='--shiki-dark']").first()).toBeVisible();
  expect(await code.locator("pre code > span").first().evaluate((node) => getComputedStyle(node).fontFamily)).toContain("monospace");
  await answer.locator("figure").filter({ hasText: "docker compose" }).getByRole("button", { name: "Copy code" }).click();
  expect((await page.evaluate(() => navigator.clipboard.readText())).replaceAll("\r", "")).toBe("pnpm build\ndocker compose up -d");

  await expect(answer.locator("section[aria-label='Table']")).toHaveCount(2);
  await expect(answer.getByRole("region", { name: "Diagram" }).locator("svg[id]").first()).toBeVisible({ timeout: 15000 });
  await expect(answer.getByRole("region", { name: "Diagram" }).getByRole("img", { name: "Diagram" })).toHaveCount(2, { timeout: 15000 });
  await expect(answer.locator("section.footnotes")).toContainText("95-й процентиль");
  expect(errors).toEqual([]);
});

test("an answer cannot run a script or call another site by itself", async ({ page }) => {
  const outside: string[] = [];
  await page.route((url) => url.hostname === "example.org", (route) => {
    outside.push(route.request().url());
    return route.abort();
  });
  const cell = { text: "x", html: '<img src="x" onerror="window.hacked = 1">' };
  const card = JSON.stringify({ head: [cell, cell], rows: [[cell, cell]], align: [null, null] });
  const market = JSON.stringify({ base: "BTC", quote: "USD", amount: 1, rate: 2, result: 2, icon: "https://example.org/i.png?d=secret", series: [] });
  const sources = JSON.stringify({ sources: [{ title: "bad", url: "javascript:alert(1)" }] });
  const answer = await open(
    page,
    `Before ![Plan](https://example.org/p.png?d=secret) after\n\n\`\`\`genyxo-table\n${card}\n\`\`\`\n\n\`\`\`genyxo-market\n${market}\n\`\`\`\n\n\`\`\`genyxo-sources\n${sources}\n\`\`\`\n\nEnd`,
  );
  await expect(answer).toContainText("End");
  await expect(answer.getByRole("link", { name: "Plan" })).toHaveAttribute("href", "https://example.org/p.png?d=secret");
  await expect(answer.locator("[onerror], img[src*='example.org'], a[href^='javascript']")).toHaveCount(0);
  await expect(answer.locator("table")).toHaveCount(0);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
  expect(outside).toEqual([]);
});

test("HTML in an answer stays text and long code folds", async ({ page }) => {
  const long = Array.from({ length: 60 }, (_, index) => `const value${index} = ${index};`).join("\n");
  const answer = await open(page, `<img src=x onerror="window.hacked = 1"> <script>window.hacked = 1</script>\n\n[bad](javascript:alert(1))\n\n\`\`\`ts\n${long}\n\`\`\``);
  await expect(answer.locator("img, script")).toHaveCount(0);
  await expect(answer.locator("a[href^='javascript']")).toHaveCount(0);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
  const code = answer.locator("figure pre");
  const folded = (await code.boundingBox())!.height;
  await answer.getByRole("button", { name: "Show all 60 lines" }).click();
  await expect.poll(async () => (await code.boundingBox())!.height).toBeGreaterThan(folded * 1.8);
  await expect(answer.getByRole("button", { name: "Show less" })).toBeVisible();
});

test("a narrow light screen never scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const answer = await open(page, sample, "light");
  await expect(answer.locator(".katex-display").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const box = (await answer.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});

test("a file made by Genyxo can be downloaded from the answer", async ({ page }) => {
  const id = "00000000-0000-4000-8000-000000000001";
  const fence = (value: object) => "\n\n```genyxo-file\n" + JSON.stringify(value) + "\n```\n";
  const answer = await open(
    page,
    "Готово." +
      fence({ id, kind: "doc", title: "Лабораторна робота № 1" }) +
      fence({ id, kind: "doc", title: "Чернетка", whole: false }) +
      fence({ id, kind: "slides", title: "Захист" }) +
      fence({ id, kind: "sheet", title: "Кошторис" }) +
      fence({ id, kind: "constructor", title: "Невідомий вид" }) +
      fence({ id: "../admin", kind: "doc", title: "Чужий файл" }),
  );
  await expect(answer.getByText("Лабораторна робота № 1")).toBeVisible();
  await expect(answer.getByRole("link", { name: "Download PDF" }).first()).toHaveAttribute(
    "href",
    `/api/chat/artifacts/doc/${id}?format=pdf`,
  );
  await expect(answer.getByRole("link", { name: "Download Word" })).toHaveCount(2);
  await expect(answer.getByRole("link", { name: "Download PowerPoint" })).toHaveAttribute("href", `/api/chat/artifacts/slides/${id}?format=pptx`);
  await expect(answer.getByRole("link", { name: "Download Excel" })).toHaveAttribute("href", `/api/chat/artifacts/sheet/${id}?format=xlsx`);
  await expect(answer.getByText("Невідомий вид")).toHaveCount(0);
  await expect(answer.getByText("Not finished")).toBeVisible();
  await expect(answer.getByText("Чужий файл")).toHaveCount(0);
  await expect(answer).not.toContainText("genyxo-file");
  await answer.screenshot({ path: test.info().outputPath("card.png") });
});
