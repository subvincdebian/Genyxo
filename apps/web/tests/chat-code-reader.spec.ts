import { expect, test, type Page, type Route } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";


const fence = "```";
const chat = { id: 47, title: "Code", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
type Message = { id: number; sender: "user" | "bot"; content: string; meta?: unknown; activity?: string[] };

async function open(page: Page, messages: Message[], extra?: (route: Route, path: string) => Promise<boolean>) {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/47") { await route.fulfill({ json: messages, headers: { "X-Has-More": "0" } }); return true; }
    return extra ? extra(route, path) : false;
  });
  await page.goto("/chat?id=47");
  await expect(page.locator("#chatBox .bot-message")).toHaveCount(messages.filter((message) => message.sender === "bot").length);
}
const answer = (content: string, meta?: unknown): Message[] => [{ id: 1, sender: "user", content: "Help" }, { id: 2, sender: "bot", content, meta }];

test("code blocks number their lines, wrap on request, and mark lines and diffs", async ({ page }) => {
  await open(page, answer([
    `${fence}python {2}`,
    "def add(a, b):",
    "    return a + b  # a long comment that goes on and on so the line is far wider than the answer column itself, and then it keeps going for a good while longer still",
    "print(add(2, 3))",
    fence,
    "",
    `${fence}diff`,
    "@@ -1,3 +1,3 @@",
    "-const total = 1;",
    "+const total = 2;",
    " export { total };",
    fence,
  ].join("\n")));
  const [python, diff] = [page.locator("#chatBox [data-answer] figure").nth(0), page.locator("#chatBox [data-answer] figure").nth(1)];
  const lines = python.locator("[data-line]");
  await expect(lines).toHaveCount(3);
  await expect(python.locator("[data-numbers]")).toHaveCount(1);
  expect(await lines.evaluateAll((items) => items.map((item) => item.getAttribute("data-line")))).toEqual(["1", "2", "3"]);
  await expect(lines.nth(1)).toHaveAttribute("data-marked", "true");
  await expect(lines.nth(0)).not.toHaveAttribute("data-marked", "true");
  // Line numbers are not part of the copied text.
  expect(await lines.nth(0).evaluate((line) => getComputedStyle(line, "::before").userSelect)).toBe("none");

  const wrap = python.getByRole("button", { name: "Wrap lines" });
  await expect(wrap).toHaveAttribute("aria-pressed", "false");
  const scrollWidth = () => python.locator("pre").evaluate((pre) => pre.scrollWidth - pre.clientWidth);
  expect(await scrollWidth()).toBeGreaterThan(0);
  await wrap.click();
  await expect(python.locator("pre")).toHaveAttribute("data-wrap", "true");
  await expect(wrap).toHaveAttribute("aria-pressed", "true");
  // Every block follows, and the choice is remembered.
  await expect(diff.locator("pre")).toHaveAttribute("data-wrap", "true");
  expect(await scrollWidth()).toBeLessThanOrEqual(1);
  await page.goto("/chat?id=47");
  await expect(page.locator("#chatBox [data-answer] figure pre").first()).toHaveAttribute("data-wrap", "true");

  const diffLines = page.locator("#chatBox [data-answer] figure").nth(1).locator("[data-line]");
  await expect(diffLines.nth(0)).toHaveAttribute("data-kind", "hunk");
  await expect(diffLines.nth(1)).toHaveAttribute("data-kind", "remove");
  await expect(diffLines.nth(2)).toHaveAttribute("data-kind", "add");
  await expect(diffLines.nth(3)).not.toHaveAttribute("data-kind", /add|remove/);
});

test("a revised version of earlier code shows what changed", async ({ page }) => {
  const v1 = ["def total(items):", "    s = 0", "    for i in items:", "        s += i", "    return s"].join("\n");
  const v2 = ["def total(items):", "    s = 0", "    for i in items:", "        s += i.price", "    return round(s, 2)"].join("\n");
  await open(page, [
    { id: 1, sender: "user", content: "Sum items" },
    { id: 2, sender: "bot", content: `${fence}python file=calc.py\n${v1}\n${fence}` },
    { id: 3, sender: "user", content: "Use prices" },
    { id: 4, sender: "bot", content: `Updated:\n\n${fence}python\n${v2}\n${fence}` },
  ]);
  const revised = page.locator("#chatBox .bot-message").nth(1).locator("[data-answer] figure");
  await expect(revised.getByRole("button", { name: "Show changes" })).toHaveText("+2 −2");
  await expect(revised.locator("[data-changed]")).toHaveCount(2);
  await expect(revised.locator("[data-changed]").first()).toContainText("s += i.price");
  // The first version has nothing to compare with.
  await expect(page.locator("#chatBox .bot-message").nth(0).getByRole("button", { name: "Show changes" })).toHaveCount(0);

  await revised.getByRole("button", { name: "Show changes" }).click();
  await expect(revised.locator("[data-kind=remove]")).toHaveText(["        s += i", "    return s"]);
  await expect(revised.locator("[data-kind=add]")).toHaveText(["        s += i.price", "    return round(s, 2)"]);
  await revised.getByRole("button", { name: "Hide changes" }).click();
  await expect(revised.locator("[data-kind=remove]")).toHaveCount(0);
});

test("JavaScript runs in an isolated worker, and an endless loop never freezes the chat", async ({ page }) => {
  await open(page, answer([
    `${fence}js`,
    'console.log("sum", [1, 2, 3].reduce((a, b) => a + b));',
    "console.log({ a: 1, list: [1, 2] });",
    'console.warn("careful");',
    "console.log(typeof document, typeof localStorage, typeof parent);",
    "await new Promise((resolve) => setTimeout(resolve, 50));",
    'console.log("after await");',
    fence,
    "",
    `${fence}javascript`,
    "while (true) {}",
    fence,
  ].join("\n")));
  const block = page.locator("#chatBox [data-answer] figure").first();
  await block.getByRole("button", { name: "Run code" }).click();
  const output = block.getByRole("region", { name: "Output" });
  await expect(output).toContainText("Finished with errors");
  await expect(output.locator("pre > span")).toHaveText(["sum 6", "{ a: 1, list: [1, 2] }", "careful", "undefined undefined undefined", "after await"]);
  await expect(output.locator("[data-stream=err]")).toHaveText("careful");
  await expect(output.locator("small")).toHaveText(/\d+ ms|\d\.\d\d s/);

  const loop = page.locator("#chatBox [data-answer] figure").nth(1);
  await loop.getByRole("button", { name: "Run code" }).click();
  await expect(loop.getByRole("region", { name: "Output" })).toContainText("Running");
  // The page keeps answering while the loop spins in its worker.
  const started = Date.now();
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
  expect(Date.now() - started).toBeLessThan(1500);
  await loop.getByRole("button", { name: "Stop" }).click();
  await expect(loop.getByRole("region", { name: "Output" })).toContainText("Stopped.");
  await expect(page.locator("iframe[sandbox]")).toHaveCount(0);
});

test("Python runs in the server sandbox with its plots, and HTML previews in a sealed frame", async ({ page }) => {
  let body: unknown = null;
  const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAwMBAWQx0V8AAAAASUVORK5CYII=";
  await open(page, answer(`${fence}python\nprint(2 + 3)\n${fence}\n\n${fence}html\n<h1 id="hello">Hello</h1>\n${fence}`), async (route, path) => {
    if (path !== "/chat/run") return false;
    body = route.request().postDataJSON();
    await route.fulfill({ json: { ok: true, stdout: "5\n", stderr: "", error: null, seconds: 0.12, files: [{ name: "plot.png", mime: "image/png", size: 70, data: pixel }] } });
    return true;
  });
  const python = page.locator("#chatBox [data-answer] figure").first();
  await python.getByRole("button", { name: "Run code" }).click();
  const output = python.getByRole("region", { name: "Output" });
  await expect(output).toContainText("Finished");
  await expect(output.locator("pre > span")).toHaveText(["5"]);
  await expect(output.locator("small")).toHaveText("120 ms");
  await expect(output.getByRole("img", { name: "plot.png" })).toBeVisible();
  expect(body).toEqual({ language: "python", code: "print(2 + 3)" });
  await output.getByRole("button", { name: "Run again" }).click();
  await expect(output.locator("pre > span")).toHaveText(["5"]);
  await output.getByRole("button", { name: "Close output" }).click();
  await expect(output).toHaveCount(0);

  const html = page.locator("#chatBox [data-answer] figure").nth(1);
  await html.getByRole("button", { name: "Preview" }).click();
  const frame = page.locator("iframe[sandbox]");
  await expect(frame).toHaveAttribute("sandbox", /^(?!.*allow-same-origin).*allow-scripts/);
  await expect(page.frameLocator("iframe[sandbox]").locator("#hello")).toHaveText("Hello");
});

test("how the model got there: timed steps and its reasoning, outside the answer", async ({ page }) => {
  await open(page, answer("Next.js 16 uses Turbopack by default.", {
    reasoning: {
      steps: [
        { title: "Preparing attachments", ms: 4 },
        { title: "Generating response", ms: 40 },
        { title: "Searching the web: next.js 16 bundler", ms: 300 },
        { title: "Reading nextjs.org", ms: 1500 },
        { title: "Writing the answer", ms: 4200 },
      ],
      thoughts: "**Planning the search**\n\nI should check the release notes.\n\n**Comparing sources**\n\n- The blog says Turbopack\n- The docs agree",
      firstTokenMs: 4200,
      totalMs: 6100,
    },
  }));
  const bot = page.locator("#chatBox .bot-message").first();
  const toggle = bot.getByRole("button", { name: /Thought for 4\.2 s/ });
  await expect(toggle).toContainText("2 steps");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(bot.locator("[data-answer]")).toHaveText("Next.js 16 uses Turbopack by default.");
  await toggle.click();
  const panel = bot.getByRole("region", { name: "How the model got to the answer" });
  const steps = panel.locator("ol > li");
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0)).toContainText("Searching the web: next.js 16 bundler");
  await expect(steps.nth(0)).toContainText("1.2 s");
  await expect(steps.nth(1)).toContainText("2.7 s");
  await expect(steps.nth(2)).toContainText("Wrote the answer");
  await expect(steps.nth(2)).toContainText("1.9 s");
  await expect(panel.getByRole("heading", { name: "Planning the search" })).toBeVisible();
  await expect(panel.locator("ul li")).toHaveText(["The blog says Turbopack", "The docs agree"]);
  await expect(panel).toContainText("Answered in 6.1 s");
});

test("a streamed answer shows its steps and thoughts, and inline <think> stays out of the text", async ({ page }) => {
  const events = [
    { conversationId: 47, messageId: 9 },
    { status: "activity", step: "Generating response", at: 20 },
    { status: "activity", step: "Getting the weather", at: 200 },
    { status: "thought", text: "**Checking the forecast**\n\n" },
    { status: "thought", text: "Rain is likely after noon." },
    { token: "Take an umbrella." },
    { status: "reasoning", reasoning: { steps: [{ title: "Generating response", ms: 20 }, { title: "Getting the weather", ms: 200 }, { title: "Writing the answer", ms: 2400 }], thoughts: "**Checking the forecast**\n\nRain is likely after noon.", firstTokenMs: 2400, totalMs: 2900 } },
    { status: "done", creditBalance: 90 },
  ];
  await open(page, [{ id: 1, sender: "user", content: "Count the r's" }, { id: 2, sender: "bot", content: "<think>Strawberry has r at 3, 8 and 9.</think>There are **3**." }], async (route, path) => {
    if (path !== "/chat/stream") return false;
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") });
    return true;
  });
  const inline = page.locator("#chatBox .bot-message").first();
  await expect(inline.locator("[data-answer]")).toHaveText("There are 3.");
  await inline.getByRole("button", { name: /Thought process/ }).click();
  await expect(inline.getByRole("region", { name: "How the model got to the answer" })).toContainText("Strawberry has r at 3, 8 and 9.");

  await page.locator("#userInput").fill("Weather?");
  await page.keyboard.press("Enter");
  const streamed = page.locator("#chatBox .bot-message").nth(1);
  await expect(streamed.locator("[data-answer]")).toHaveText("Take an umbrella.");
  const toggle = streamed.getByRole("button", { name: /Thought for 2\.4 s/ });
  await expect(toggle).toContainText("1 step");
  await toggle.click();
  await expect(streamed.locator("ol > li").first()).toContainText("Getting the weather");
  await expect(streamed.getByRole("heading", { name: "Checking the forecast" })).toBeVisible();
});

test("reading mode: large type, a simpler version, and read aloud with the sentence highlighted", async ({ page }) => {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    let current: { text: string; onend?: () => void; onboundary?: (event: unknown) => void } | null = null;
    const synth = {
      spoken,
      speaking: false,
      getVoices: () => [],
      cancel: () => { current = null; },
      speak(utterance: typeof current) {
        current = utterance;
        setTimeout(() => current === utterance && utterance?.onboundary?.({ name: "word", charIndex: 0, charLength: 4 }), 30);
        setTimeout(() => {
          if (current !== utterance) return;
          spoken.push(utterance!.text);
          utterance!.onend?.();
        }, 300);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
    (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class { text: string; constructor(text: string) { this.text = text; } };
  });
  let simplified = 0;
  await open(page, answer("Photosynthesis turns light into chemical energy. Plants use chlorophyll to capture light. The process releases oxygen.\n\nIt happens in **chloroplasts**."), async (route, path) => {
    if (path !== "/chat/messages/2/simplify") return false;
    simplified++;
    await route.fulfill({ json: { markdown: "Plants make food from sunlight.\n\nThey give off oxygen.", cached: false } });
    return true;
  });
  const bot = page.locator("#chatBox .bot-message").first();
  await bot.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Reading mode" }).click();
  const reader = page.getByRole("dialog", { name: "Reading mode" });
  await expect(reader).toBeVisible();
  const article = reader.locator("article");
  await expect(article).toContainText("Photosynthesis turns light into chemical energy.");
  const size = () => article.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  const before = await size();
  expect(before).toBeGreaterThanOrEqual(20);
  await reader.getByRole("button", { name: "Larger text" }).click();
  expect(await size()).toBeGreaterThan(before);
  await reader.getByRole("button", { name: "Serif font" }).click();
  expect(await article.evaluate((element) => getComputedStyle(element).fontFamily)).toMatch(/Georgia|Charter|serif/i);

  // Read aloud: one sentence at a time, the one being read highlighted.
  await expect(reader.getByText("1 / 4")).toBeVisible();
  await reader.getByRole("button", { name: "Read aloud" }).click();
  await expect(reader.getByRole("button", { name: "Pause" })).toBeVisible();
  expect(await page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has("gx-reading"))).toBe(true);
  await expect(reader.getByText("2 / 4")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window.speechSynthesis as unknown as { spoken: string[] }).spoken[0])).toBe("Photosynthesis turns light into chemical energy.");
  await reader.getByRole("button", { name: "Pause" }).click();
  await expect(reader.getByRole("button", { name: "Read aloud" })).toBeVisible();
  await reader.getByRole("button", { name: "Next sentence" }).click();
  await expect(reader.getByText(/3 \/ 4|4 \/ 4/)).toBeVisible();

  await reader.getByRole("radio", { name: "Simpler" }).click();
  await expect(article).toContainText("Plants make food from sunlight.");
  await expect(article).toContainText("They give off oxygen.");
  await expect(article).not.toContainText("Photosynthesis");
  await expect(reader).toContainText("A simpler retelling of the answer");
  await reader.getByRole("radio", { name: "Original" }).click();
  await reader.getByRole("radio", { name: "Simpler" }).click();
  expect(simplified).toBe(1);

  await page.keyboard.press("Escape");
  await expect(reader).toHaveCount(0);
  expect(await page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has("gx-reading"))).toBe(false);
});
