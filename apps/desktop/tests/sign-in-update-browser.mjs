import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../dist", import.meta.url)));
const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("@playwright/test");
const shots = process.argv[2];
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  const name = new URL(req.url, "http://x").pathname;
  const file = path.resolve(root, "." + (name === "/" ? "/index.html" : name));
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res
      .writeHead(200, {
        "content-type": types[path.extname(file)] ?? "application/octet-stream",
      })
      .end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

function bridge(start) {
  const callbacks = new Map();
  const events = new Map();
  let next = 1;
  const signedOut = { state: "signed-out", canSignIn: true, workspace: false };
  const signedIn = { state: "signed-in", canSignIn: false, workspace: true };
  const saved = JSON.parse(sessionStorage.getItem("qa") ?? "null");
  const qa = {
    account: saved?.account ?? (start.signedIn ? signedIn : signedOut),
    update: { state: "current" },
    offline: false,
    calls: [],
    signedOut,
    push(update) {
      qa.update = update;
      callbacks.get(events.get("desktop:update"))?.({
        event: "desktop:update",
        id: 1,
        payload: update,
      });
    },
  };
  window.qa = qa;
  window.isTauri = true;
  const talk = {
    id: 7,
    title: "План запуска",
    projectId: null,
    pinned: false,
    archived: false,
    lastActivityAt: "2026-12-20T10:00:00.000Z",
  };
  const workspace = (operation) => {
    if (qa.offline) throw { code: "offline" };
    if (operation === "conversations-list")
      return { items: [talk], hasMore: false };
    if (operation === "models-list") return { auto: "auto", items: [] };
    return { items: [], hasMore: false };
  };
  window.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label: "main" },
      currentWebview: { label: "main", windowLabel: "main" },
    },
    transformCallback(callback) {
      const id = next++;
      callbacks.set(id, callback);
      return id;
    },
    unregisterCallback: (id) => callbacks.delete(id),
    async invoke(name, input) {
      qa.calls.push(name);
      if (name === "plugin:event|listen") {
        events.set(input.event, input.handler);
        return input.handler;
      }
      if (name === "desktop_account_status") return qa.account;
      if (name === "desktop_account_cancel") return (qa.account = signedOut);
      if (name === "desktop_account_begin")
        return (qa.account = {
          state: "awaiting-browser",
          canSignIn: false,
          workspace: false,
          verificationCode: "48151623",
        });
      if (name === "desktop_update_download")
        qa.push({ state: "downloading", version: "0.3.0", percent: 0 });
      if (name === "desktop_update_restart") {
        sessionStorage.setItem("qa", JSON.stringify({ account: qa.account }));
        qa.push({ state: "restarting", version: "0.3.0" });
        return new Promise(() => {});
      }
      if (name.startsWith("desktop_update_")) return qa.update;
      if (name === "desktop_workspace_call") return workspace(input.operation);
      if (name === "desktop_code_terminal_busy") return false;
      if (name === "desktop_version") return { version: "0.2.0" };
      return null;
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
  headless: true,
});
const problems = [];
async function open(start, scheme = "dark") {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: scheme,
    locale: "ru-RU",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6_000);
  page.on("pageerror", (error) => problems.push(error.message));
  await page.addInitScript(bridge, start);
  await page.addInitScript(() =>
    localStorage.setItem(
      "genyxo.desktop.appearance.v1",
      JSON.stringify({ lang: "ru", base: "en" }),
    ),
  );
  await page.goto(origin);
  return page;
}
const shot = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
};

try {
  const entry = await open({ signedIn: false });
  await entry.getByRole("button", { name: "Войти" }).click();
  await entry.getByText("4815 1623").waitFor();
  await entry.evaluate(() => {
    qa.account = { ...qa.signedOut, notice: "declined" };
  });
  await entry.getByRole("heading", { name: "Вход отменён" }).waitFor();
  await shot(entry, "declined");
  await entry.getByRole("button", { name: "Войти" }).click();
  await entry.getByText("4815 1623").waitFor();
  await entry.evaluate(() => {
    qa.account = { ...qa.signedOut, notice: "expired" };
  });
  await entry.getByRole("heading", { name: "Время входа вышло" }).waitFor();
  await entry.getByRole("button", { name: "Повторить" }).click();
  await entry.getByText("4815 1623").waitFor();

  const page = await open({ signedIn: true });
  await page.getByText("План запуска").first().click();
  await page.locator("textarea").first().fill("Недописанная мысль");
  assert.equal(await page.locator(".gx-update").count(), 0);
  await page.evaluate(() => qa.push({ state: "available", version: "0.3.0" }));
  const pill = page.locator(".gx-update");
  await shot(page, "available");
  await pill.click();
  await page.evaluate(() =>
    qa.push({ state: "downloading", version: "0.3.0", percent: 42 }),
  );
  await page.getByText("42%").waitFor();
  assert.equal(await pill.isDisabled(), true);
  await shot(page, "downloading");
  await page.evaluate(() => qa.push({ state: "failed", version: "0.3.0" }));
  await page.getByText("Не обновилось. Повторить").waitFor();
  await shot(page, "failed");
  await page.evaluate(() => qa.push({ state: "ready", version: "0.3.0" }));
  await shot(page, "ready");
  await page.getByRole("button", { name: "Перезапустить и обновить" }).click();
  await page.getByText("Перезапуск", { exact: true }).waitFor();
  await page.reload();
  await page.waitForFunction(
    () => document.querySelector("textarea")?.value === "Недописанная мысль",
  );
  assert.equal(
    await page.evaluate(() => qa.calls.includes("desktop_account_begin")),
    false,
  );
  assert.equal(
    await page.evaluate(() =>
      localStorage.getItem("genyxo.desktop.handoff.v1"),
    ),
    null,
  );

  await page.evaluate(() => {
    qa.offline = true;
  });
  await page.getByRole("button", { name: "Библиотека" }).first().click();
  await page.getByText("Библиотека не загрузилась").waitFor();
  await page.evaluate(() => {
    qa.offline = false;
  });
  await page.getByRole("button", { name: "Повторить" }).first().click();
  await page.getByText("Здесь пока пусто").waitFor();

  const light = await open({ signedIn: true }, "light");
  await light.getByText("План запуска").first().waitFor();
  await light.evaluate(() => qa.push({ state: "ready", version: "0.3.0" }));
  await shot(light, "ready-light");
  assert.deepEqual(problems, []);
  console.log("PASS: refusal, expiry, retry, update states and resumed work");
} finally {
  await browser.close();
  server.close();
}
