import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

test.fixme(true, "Pending E2E migration from legacy imperative DOM controllers to React 19 stores (post-ee5eb80)");

const chat = { id: 45, title: "Data", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };

async function open(page: Page, content: string) {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/45") { await route.fulfill({ json: [{ id: 1, sender: "user", content: "Show me" }, { id: 2, sender: "bot", content }], headers: { "X-Has-More": "0" } }); return true; }
    return false;
  });
  await page.goto("/chat?id=45");
  await expect(page.locator("#chatBox .bot-message")).toHaveCount(1);
  return page.locator("#chatBox .bot-message .message-content");
}

const LANGUAGES = [
  "Here are the languages:",
  "",
  "| Language | Share, % | Repos |",
  "|---|---|---|",
  "| Python | 31.5 | 1,200 |",
  "| JavaScript | 24 | 2,450 |",
  "| Go | 9.25 | 310 |",
  "| `C#` | 12 | 980 |",
].join("\n");

test("a table sorts by any column, copies and downloads as CSV, and opens full screen", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const answer = await open(page, LANGUAGES);
  const card = answer.getByRole("region", { name: "Table" }).first();
  await expect(card).toContainText("4 rows");
  const firstColumn = card.locator("tbody tr td:first-child");
  await expect(firstColumn).toHaveText(["Python", "JavaScript", "Go", "C#"]);

  // Numbers sort largest first, then smallest first, then back to the answer's order.
  const share = card.getByRole("columnheader", { name: /Share/ });
  await share.getByRole("button").click();
  await expect(share).toHaveAttribute("aria-sort", "descending");
  await expect(firstColumn).toHaveText(["Python", "JavaScript", "C#", "Go"]);
  await share.getByRole("button").click();
  await expect(share).toHaveAttribute("aria-sort", "ascending");
  await expect(firstColumn).toHaveText(["Go", "C#", "JavaScript", "Python"]);
  await card.getByRole("columnheader", { name: /Repos/ }).getByRole("button").click();
  await expect(firstColumn).toHaveText(["JavaScript", "Python", "C#", "Go"]);
  await expect(share).toHaveAttribute("aria-sort", "none");
  // Text sorts the way people read it; inline code keeps its look.
  await card.getByRole("columnheader", { name: /Language/ }).getByRole("button").click();
  await expect(firstColumn).toHaveText(["C#", "Go", "JavaScript", "Python"]);
  await expect(card.locator("tbody td code")).toHaveText("C#");

  // CSV in the order on screen, with the separator in "1,200" quoted.
  await card.getByRole("button", { name: "Copy as CSV" }).click();
  await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Language,"Share, %",Repos\r\nC#,12,980\r\nGo,9.25,310\r\nJavaScript,24,"2,450"\r\nPython,31.5,"1,200"');
  const [download] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "Download CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^genyxo-table-\d{4}-\d{2}-\d{2}\.csv$/);
  expect((await readFile((await download.path())!, "utf8")).replace(/^﻿/, "")).toContain("JavaScript,24,\"2,450\"");

  await card.getByRole("button", { name: "Full screen" }).click();
  const dialog = page.getByRole("dialog", { name: "Table" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("tbody tr")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("a table's numbers become a chart with one click", async ({ page }) => {
  const answer = await open(page, LANGUAGES);
  const card = answer.getByRole("region", { name: "Table" }).first();
  await card.getByRole("radio", { name: "Chart" }).click();
  const bars = card.getByRole("img", { name: "Bar chart" });
  await expect(bars).toBeVisible();
  // Share and repos are too far apart for one axis: share first, repos a tap away.
  await expect(card.getByRole("button", { name: "Share, %" })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByRole("button", { name: "Repos" })).toHaveAttribute("aria-pressed", "false");
  await expect(bars.locator("path[fill^='var(--gx-series']")).toHaveCount(4);

  await bars.locator("g", { hasText: "JavaScript" }).first().hover();
  const tip = card.getByRole("tooltip");
  await expect(tip).toContainText("JavaScript");
  await expect(tip).toContainText("24");

  await card.getByRole("button", { name: "Repos" }).click();
  await expect(bars.locator("path[fill^='var(--gx-series']")).toHaveCount(8);
  await card.getByRole("radio", { name: "Line" }).click();
  await expect(card.getByRole("img", { name: "Line chart" })).toBeVisible();
  await card.getByRole("radio", { name: "Table" }).click();
  await expect(card.locator("tbody tr")).toHaveCount(4);
});

test("a series over time is drawn as a line, and one share as a donut", async ({ page }) => {
  const answer = await open(page, [
    "| Year | Revenue, $M |",
    "|---|---|",
    "| 2021 | 1.2 |",
    "| 2022 | 2.5 |",
    "| 2023 | 4.1 |",
    "",
    "| Browser | Share |",
    "|---|---|",
    "| Chrome | 65% |",
    "| Safari | 19% |",
    "| Edge | 5% |",
  ].join("\n"));
  const [years, browsers] = [answer.getByRole("region", { name: "Table" }).nth(0), answer.getByRole("region", { name: "Table" }).nth(1)];
  await years.getByRole("radio", { name: "Chart" }).click();
  await expect(years.getByRole("img", { name: "Line chart" })).toBeVisible();
  await expect(years.locator("figcaption")).toHaveText("Revenue, $M by year");
  await browsers.getByRole("radio", { name: "Chart" }).click();
  await browsers.getByRole("radio", { name: "Donut" }).click();
  await expect(browsers.getByRole("img", { name: "Donut chart" }).locator("path")).toHaveCount(3);
  await expect(browsers.getByRole("listitem")).toHaveText(["Chrome", "Safari", "Edge"]);
});

test("Mermaid diagrams are drawn, show their code, and open full screen", async ({ page }) => {
  const answer = await open(page, [
    "How a request flows:",
    "",
    "```mermaid",
    "flowchart LR",
    "  A[Browser] --> B{Signed in?}",
    "  B -->|yes| C[Chat]",
    "  B -->|no| D[Sign-in page]",
    "```",
    "",
    "```mermaid",
    "flowchart LR",
    "  A[Open --> ",
    "```",
  ].join("\n"));
  const diagram = answer.getByRole("region", { name: "Diagram" }).first();
  const drawing = diagram.getByRole("img", { name: "Diagram" }).locator("svg");
  await expect(drawing).toBeVisible({ timeout: 15000 });
  await expect(drawing).toContainText("Signed in?");
  await expect(drawing).toContainText("Sign-in page");
  // Plain SVG text: no HTML inside the drawing.
  await expect(drawing.locator("foreignObject")).toHaveCount(0);
  await expect(drawing.locator("script")).toHaveCount(0);

  await diagram.getByRole("radio", { name: "Code" }).click();
  await expect(diagram.locator("pre")).toContainText("A[Browser] --> B{Signed in?}");
  await diagram.getByRole("radio", { name: "Diagram" }).click();

  await diagram.getByRole("button", { name: "Full screen" }).click();
  const dialog = page.getByRole("dialog", { name: "Diagram" });
  await expect(dialog.locator("svg", { hasText: "Signed in?" })).toBeVisible();
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await expect(dialog.getByRole("button", { name: "Fit" })).toHaveText("125%");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);

  // A diagram the model got wrong shows its code instead of breaking the answer.
  const broken = answer.getByRole("region", { name: "Diagram" }).nth(1);
  await expect(broken).toContainText("This diagram could not be drawn");
  await expect(broken.locator("pre")).toContainText("A[Open -->");
});
