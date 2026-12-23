// Optional: node apps/desktop/tests/offline-patch-browser.mjs <ordinary-dist>.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("playwright");
if (!process.argv[2])
  throw new Error("Pass the ordinary renderer build directory");
const root = path.resolve(process.argv[2]);
const external = [];
const requests = [];
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const file = path.resolve(
      root,
      "." + (url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (req.method !== "GET" || !file.startsWith(root + path.sep)) {
      requests.push(req.method);
      res.writeHead(405).end();
      return;
    }
    res.setHeader(
      "Content-Type",
      mime[path.extname(file)] ?? "application/octet-stream",
    );
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === origin)
      return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(() => {
    window.qaClipboardAttempts = 0;
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText() {
          window.qaClipboardAttempts++;
          return Promise.reject(
            new DOMException("Denied by fixture", "NotAllowedError"),
          );
        },
      },
    });
  });
  await page.goto(origin);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const tools = button("Локальные инструменты");
  async function open() {
    await tools.click();
    await page
      .getByRole("dialog", { name: "Локальные инструменты", exact: true })
      .getByRole("button", { name: "Проверить патч локально", exact: true })
      .click();
  }
  await open();
  const modal = page.getByRole("dialog");
  const before = modal.getByRole("textbox", { name: "До", exact: true });
  const after = modal.getByRole("textbox", { name: "После", exact: true });
  await before.fill("one\nold line\nlast\n");
  await after.fill("one\nnew line\nlast\n");
  await button("Сравнить тексты").click();
  await modal.getByRole("table").waitFor();
  assert.equal(
    await modal
      .getByRole("row")
      .filter({ hasText: /old line/ })
      .count(),
    1,
  );
  assert.equal(
    await modal
      .getByRole("row")
      .filter({ hasText: /new line/ })
      .count(),
    1,
  );
  assert(await button("Подготовить копию патча (0)").isDisabled());
  await modal
    .getByRole("checkbox", { name: "Включить эту группу в копию" })
    .check();
  await button("Подготовить копию патча (1)").click();
  assert.equal(await page.evaluate(() => window.qaClipboardAttempts), 0);
  const copy = modal.getByRole("textbox", {
    name: "Только выбранные изменения (pasted-text.txt)",
  });
  assert(await copy.evaluate((node) => node.readOnly));
  assert.match(await copy.inputValue(), /^-old line$/m);
  assert.match(await copy.inputValue(), /^\+new line$/m);
  await button("Скопировать патч в буфер обмена").click();
  await modal.getByText(/Буфер обмена недоступен/).waitFor();
  assert.equal(await page.evaluate(() => window.qaClipboardAttempts), 1);
  await after.fill("one\nupdated\nlast\n");
  assert.equal(await copy.count(), 0);
  await page.keyboard.press("Escape");
  assert(await tools.evaluate((node) => node === document.activeElement));
  await open();
  assert.equal(await before.inputValue(), "");
  assert.equal(await after.inputValue(), "");
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  assert.deepEqual(requests, []);
  console.log(
    "PASS: Code patch modal, source rows and selective copy, denied clipboard fallback, stale input, Escape focus, no outbound",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
