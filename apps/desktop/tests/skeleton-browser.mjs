// Ordinary renderer; all pending/error/success timings are explicit test-only IPC.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("playwright");
const root = path.resolve(process.argv[2] ?? "dist");
const ext = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const file = path.resolve(
      root,
      "." + (url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (req.method !== "GET" || !file.startsWith(root + path.sep)) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader(
      "Content-Type",
      ext[path.extname(file)] ?? "application/octet-stream",
    );
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'",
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
  const failures = [],
    outside = [],
    name = (name) => ({ name, exact: true });
  async function make({
    offline = false,
    motion = "reduce",
    width = 1220,
  } = {}) {
    const page = await browser.newPage({
      viewport: { width, height: 810 },
      reducedMotion: motion,
    });
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => failures.push(e.message));
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === origin)
        return route.continue();
      outside.push(route.request().url());
      return route.abort();
    });
    await page.addInitScript((offline) => {
      localStorage.setItem(
        "genyxo.desktop.appearance.v1",
        JSON.stringify({ lang: "en" }),
      );
      if (offline) return;
      // Hold just the skeleton paint delay. Other UI/native timing is untouched.
      const wait = window.setTimeout.bind(window),
        cancel = window.clearTimeout.bind(window);
      const paint = new Map();
      let handle = -1;
      window.setTimeout = (fn, delay, ...args) => {
        if (delay !== 150) return wait(fn, delay, ...args);
        const id = handle--;
        paint.set(id, () => fn(...args));
        return id;
      };
      window.clearTimeout = (id) => {
        if (!paint.delete(id)) cancel(id);
      };
      window.desktopQaPaint = () => {
        const ready = [...paint.values()];
        paint.clear();
        ready.forEach((fn) => fn());
        return ready.length;
      };
      window.desktopQaWaiters = {};
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { label: "main", windowLabel: "main" },
        },
        async invoke(cmd) {
          if (cmd === "desktop_version")
            return {
              version: "0.1.0",
              channel: "preview",
              platform: "windows",
              storage: "ready",
            };
          if (
            ![
              "desktop_account_status",
              "desktop_recent_conversations",
              "desktop_model_catalog",
              "desktop_conversation_detail",
            ].includes(cmd)
          )
            throw Error("Unexpected IPC " + cmd);
          return new Promise((resolve, reject) => {
            window.desktopQaWaiters[cmd] = (value, fail) => {
              delete window.desktopQaWaiters[cmd];
              if (fail) reject(Error("fixture rejected"));
              else resolve(value);
            };
          });
        },
      };
    }, offline);
    await page.goto(origin);
    await page.getByTestId("native-prompt").waitFor();
    return page;
  }
  const status = {
    state: "signed-in",
    canSignIn: false,
    canReadCatalog: true,
    canReadHistory: true,
    canChat: false,
    canStop: false,
    canOpenWeb: false,
  };
  const id = "e9e97024-bdf3-49be-b728-8f838b690dd6";
  const catalog = {
    version: 1,
    models: [],
    capabilities: { stream: false, stop: false },
  };
  async function reply(page, cmd, value, fail = false) {
    await page.waitForFunction((cmd) => !!window.desktopQaWaiters[cmd], cmd);
    await page.evaluate(
      ({ cmd, value, fail }) => window.desktopQaWaiters[cmd](value, fail),
      { cmd, value, fail },
    );
  }
  async function check(page, scope, shape) {
    const bars = scope.locator(".native-load-shape[data-shape=" + shape + "]");
    await bars.waitFor({ state: "attached" });
    assert.equal(await bars.getAttribute("data-painted"), "false");
    assert.equal(await bars.isVisible(), false);
    assert.ok(
      await bars.evaluate((el) => el.getBoundingClientRect().height > 0),
    );
    assert.ok((await page.evaluate(() => window.desktopQaPaint())) > 0);
    await bars.waitFor();
    assert.equal(await bars.getAttribute("aria-hidden"), "true");
    assert.equal(await bars.locator("button,input,a,[tabindex]").count(), 0);
    assert.equal(
      await bars.evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    assert.ok(
      await bars.evaluate((el) => el.getBoundingClientRect().width > 0),
    );
    return bars;
  }
  const page = await make();
  await page.keyboard.press("Control+,");
  const settings = page.getByRole("dialog", name("Settings"));
  await settings.waitFor();
  const checkStatus = page.getByTestId("native-account-state");
  assert.equal(await checkStatus.textContent(), "Checking this installation…");
  await check(page, settings, "account");
  await settings.getByRole("button", name("Capabilities")).click();
  await check(page, settings, "permissions");
  await reply(page, "desktop_account_status", status);
  await settings.getByText("Signed in.", { exact: true }).waitFor();
  assert.equal(await settings.locator(".native-load-shape").count(), 0);
  await page.keyboard.press("Escape");
  const history = page.getByRole("region", name("Recent chats"));
  await history.getByRole("status").waitFor();
  const recent = await check(page, history, "history");
  assert.equal(await history.getByRole("button").count(), 0);
  const modelTrigger = page.getByRole("button", name("Models"));
  await modelTrigger.click();
  const models = page.getByRole("dialog", name("Models"));
  await check(page, models, "models");
  assert.equal(await models.getByRole("searchbox").count(), 0);
  await reply(page, "desktop_model_catalog", null, true);
  await models
    .getByText("The model catalog couldn’t be loaded.", { exact: true })
    .waitFor();
  assert.equal(await models.locator(".native-load-shape").count(), 0);
  await models.getByRole("button", name("Retry")).click();
  const quick = models.locator('.native-load-shape[data-shape="models"]');
  await quick.waitFor({ state: "attached" });
  assert.equal(await quick.isVisible(), false);
  await reply(page, "desktop_model_catalog", catalog);
  await models
    .getByText("Your account has no available models.", { exact: true })
    .waitFor();
  assert.equal(await models.locator(".native-load-shape").count(), 0);
  assert.equal(await page.evaluate(() => window.desktopQaPaint()), 0);
  await page.keyboard.press("Escape");
  await reply(page, "desktop_recent_conversations", {
    version: 1,
    conversations: [
      {
        publicId: id,
        title: "QA saved text",
        lastActivityAt: "2026-12-22T15:00:00Z",
      },
    ],
    hasMore: false,
  });
  await recent.waitFor({ state: "detached" });
  await history.getByRole("button", name("QA saved text")).click();
  const saved = page.getByRole("dialog", name("Saved conversation"));
  await check(page, saved, "transcript");
  await reply(page, "desktop_conversation_detail", null, true);
  await saved
    .getByText("This conversation could not be opened.", { exact: true })
    .waitFor();
  assert.equal(await saved.locator(".native-load-shape").count(), 0);
  await saved.getByRole("button", name("Reload conversation")).click();
  await check(page, saved, "transcript");
  await reply(page, "desktop_conversation_detail", {
    version: 1,
    publicId: id,
    messages: [],
    hasEarlier: false,
  });
  await saved
    .getByText("No text messages in this conversation.", { exact: true })
    .waitFor();
  assert.equal(await saved.locator(".native-load-shape").count(), 0);
  await page.close();

  const guest = await make({
    offline: true,
    width: 390,
    motion: "no-preference",
  });
  await guest.keyboard.press("Control+,");
  const guestSettings = guest.getByRole("dialog", name("Settings"));
  await guest
    .getByTestId("native-account-state")
    .getByText("Native Account is unavailable")
    .waitFor();
  assert.equal(await guestSettings.locator(".native-load-shape").count(), 0);
  await guest.close();
  assert.deepEqual(failures, []);
  assert.deepEqual(outside, []);
  console.log(
    "PASS: truthful delayed skeletons for Account, scopes, history, catalogue and detail; retry/empty/offline; decoration hidden to AT; no motion, outward requests, or model calls",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
