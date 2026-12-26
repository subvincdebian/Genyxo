// Optional UI harness: node apps/desktop/tests/native-lab-browser.mjs <ordinary-dist> <native-lab-dist>
// Stubs the fixed Tauri IPC in headless Edge. This is not a native login or transport test.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("playwright");
const [ordinary, native] = process.argv.slice(2);
if (!ordinary || !native)
  throw new Error("Provide ordinary and native-lab builds");
async function jsContents(dir) {
  const base = path.join(dir, "assets");
  return (
    await Promise.all(
      (await readdir(base))
        .filter((x) => x.endsWith(".js"))
        .map((x) => readFile(path.join(base, x), "utf8")),
    )
  ).join("");
}
const [normalJs, labJs] = await Promise.all([
  jsContents(ordinary),
  jsContents(native),
]);
for (const marker of [
  "desktop_lab_auth_begin",
  "lab_chat_start",
  "lab_chat_stop",
  "lab-chat-event",
]) {
  assert(
    !normalJs.includes(marker),
    "normal build includes a test bridge identifier",
  );
  assert(labJs.includes(marker), "lab build lacks its bridge");
}
async function serve(dir) {
  const root = path.resolve(dir);
  const server = createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, "http://localhost");
      const file = path.resolve(
        root,
        "." + (pathname === "/" ? "/index.html" : pathname),
      );
      if (!file.startsWith(root + path.sep)) {
        res.writeHead(404).end();
        return;
      }
      res.setHeader(
        "Content-Type",
        {
          ".js": "application/javascript",
          ".html": "text/html; charset=utf-8",
          ".css": "text/css",
          ".png": "image/png",
          ".svg": "image/svg+xml",
          ".woff2": "font/woff2",
        }[path.extname(file)] ?? "application/octet-stream",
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
  return {
    url: "http://127.0.0.1:" + server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
const server = await serve(native);
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1260, height: 800 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    window.isTauri = true;
    const callbacks = new Map(),
      subscriptions = new Map();
    let next = 0,
      auth = "signed-out",
      active = null;
    window.testCalls = [];
    function emit(payload) {
      for (const [event, fn] of subscriptions.values())
        if (event === "lab-chat-event") fn({ event, id: 1, payload });
    }
    window.approveTestBrowser = () => {
      auth = "signed-in";
    };
    window.stopTestStream = () => {
      const run = active;
      if (run) {
        active = null;
        emit({ ...run, seq: 2, type: "cancelled" });
        run.done();
      }
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener(_event, id) {
        subscriptions.delete(id);
      },
    };
    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      transformCallback(fn) {
        const n = ++next;
        callbacks.set(n, fn);
        return n;
      },
      async invoke(name, args = {}) {
        window.testCalls.push([name, args]);
        switch (name) {
          case "plugin:event|listen": {
            const id = ++next;
            if (
              args.event === "lab-chat-event" &&
              (args.target.kind !== "WebviewWindow" ||
                args.target.label !== "main")
            )
              throw Error("not main");
            subscriptions.set(id, [args.event, callbacks.get(args.handler)]);
            return id;
          }
          case "plugin:event|unlisten":
            return;
          case "desktop_version":
            return {
              version: "0.1.0",
              channel: "preview",
              platform: "windows",
              storage: "ready",
            };
          case "desktop_lab_auth_begin":
            auth = "awaiting-browser";
            return {
              state: auth,
              synthetic: true,
              verificationCode: "AB-3456",
            };
          case "desktop_lab_auth_status":
            return {
              state: auth,
              synthetic: true,
              ...(auth === "awaiting-browser"
                ? { verificationCode: "AB-3456" }
                : {}),
            };
          case "desktop_lab_auth_logout":
            auth = "signed-out";
            return { state: auth, synthetic: true };
          case "lab_chat_start": {
            const { requestId, prompt } = args.request;
            if (auth !== "signed-in" || active) throw Error("cannot start");
            return new Promise((done) => {
              active = { requestId, done };
              setTimeout(() => {
                if (active?.requestId !== requestId) return;
                emit({
                  requestId: "unrelated-scope",
                  seq: 1,
                  type: "token",
                  token: "FOREIGN",
                });
                emit({
                  requestId,
                  seq: 1,
                  type: "token",
                  token: "Локальная строка 🧪 <i>text</i>",
                });
                if (prompt === "synthetic hold") return;
                setTimeout(() => {
                  if (active?.requestId !== requestId) return;
                  active = null;
                  emit({
                    requestId,
                    seq: 1,
                    type: "token",
                    token: "duplicate",
                  });
                  emit({
                    requestId,
                    seq: 2,
                    type: "token",
                    token: " · готово",
                  });
                  emit({ requestId, seq: 3, type: "done" });
                  done();
                }, 220);
              }, 80);
            });
          }
          case "lab_chat_stop":
            return active?.requestId === args.requestId;
          default:
            throw Error("unexpected command " + name);
        }
      },
    };
  });
  await page.goto(server.url);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const prompt = page.locator("#prompt");
  await prompt.fill("offline draft");
  assert(await btn("Отправить").isDisabled());
  await btn("Открыть аккаунт стенда").click();
  await btn("Войти на стенд").click();
  const verification = page.getByTestId("native-verification-code");
  await verification.waitFor();
  assert.equal(await verification.innerText(), "AB-3456");
  await page.evaluate(() => window.approveTestBrowser());
  await btn("Выйти со стенда").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await prompt.inputValue(), "");
  await prompt.fill("synthetic done");
  await btn("Отправить").click();
  const answer = page.getByTestId("native-response").first();
  await answer.waitFor();
  assert.match(await answer.innerText(), /Локальная строка 🧪/);
  assert.equal(await answer.locator("i").count(), 0);
  await page.getByText("Тестовый ответ получен.", { exact: true }).waitFor();
  assert.equal(
    await answer.innerText(),
    "Локальная строка 🧪 <i>text</i> · готово",
  );
  await prompt.fill("synthetic hold");
  await prompt.press("Enter");
  await page.getByTestId("native-response").nth(1).waitFor();
  await btn("Остановить тестовый ответ").click();
  await page
    .getByText("Ожидаем подтверждения остановки…", { exact: true })
    .waitFor();
  assert.equal(
    await page.getByText("Тестовый поток остановлен.", { exact: true }).count(),
    0,
  );
  await page.evaluate(() => window.stopTestStream());
  await page.getByText("Тестовый поток остановлен.", { exact: true }).waitFor();
  await btn("Аккаунт стенда").click();
  await btn("Выйти со стенда").click();
  await btn("Войти на стенд").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.getByTestId("native-response").count(), 0);
  assert.equal(
    await page.getByText("synthetic done", { exact: true }).count(),
    0,
  );
  assert.equal(await prompt.inputValue(), "");
  assert.equal(
    await page.evaluate(
      () => window.testCalls.filter((x) => x[0] === "lab_chat_start").length,
    ),
    2,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: renderer native-lab auth/callback, streaming, HTML-as-text, scoped cancellation acknowledgement, logout isolation and ordinary bundle separation",
  );
} finally {
  await browser?.close();
  await server.close();
}
