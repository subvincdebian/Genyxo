// Optional: node apps/desktop/tests/native-workspace-renderer.mjs <ordinary-dist> [evidence-directory]
// Headless only; no real credentials/model provider or native window.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { inMenu } from "./check-application-menu.mjs";
const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("playwright");
const [dist, evidence] = process.argv.slice(2);
if (!dist) throw new Error("Pass the ordinary renderer build directory");
if (evidence) await mkdir(evidence, { recursive: true });
const root = path.resolve(dist);
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://127.0.0.1");
    const file = path.resolve(
      root,
      "." + (u.pathname === "/" ? "/index.html" : u.pathname),
    );
    if (req.method !== "GET" || !file.startsWith(root + path.sep)) {
      res.writeHead(404).end();
      return;
    }
    const mime = {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript",
      ".css": "text/css",
      ".png": "image/png",
      ".svg": "image/svg+xml",
      ".woff2": "font/woff2",
    };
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
const outward = [];
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: true,
  });
  const errors = [];
  async function clean(viewport) {
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    page.setDefaultTimeout(6500);
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin === origin) return route.continue();
      outward.push(u.origin);
      return route.abort();
    });
    return page;
  }
  async function snapshot(page, name) {
    await page.evaluate(() => document.fonts.ready);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    if (evidence)
      await page.screenshot({ path: path.join(evidence, name + ".png") });
  }
  const ui = await clean({ width: 1918, height: 1021 });
  await ui.goto(origin);
  await ui
    .getByRole("heading", { name: "Что мы можем создать вместе?" })
    .waitFor();
  await snapshot(ui, "ordinary-1918-dark-ru");
  assert.equal(await ui.locator(".native-prototype-orb img").count(), 2);
  await ui.getByRole("button", { name: "Проекты", exact: true }).click();
  await ui
    .getByRole("dialog", { name: "Локальные проекты", exact: true })
    .waitFor();
  await ui.keyboard.press("Escape");
  // A plain browser build cannot launch the native Windows terminal.
  await ui
    .getByRole("button", { name: "Меню приложения", exact: true })
    .click();
  await ui
    .getByRole("menuitem", { name: "Вид", exact: true })
    .press("ArrowRight");
  assert.ok(
    await ui
      .getByRole("menuitem", { name: "Терминал", exact: true })
      .isDisabled(),
  );
  await ui.keyboard.press("Escape");
  await ui.keyboard.press("Escape");
  assert(
    await ui
      .getByRole("button", { name: "Отправить", exact: true })
      .isDisabled(),
  );
  await ui.getByRole("button", { name: "Code", exact: true }).click();
  await ui.getByRole("heading", { name: "Что будем создавать?" }).waitFor();
  assert.equal(
    await ui.getByTestId("native-prompt").getAttribute("readonly"),
    "",
  );
  await ui
    .getByRole("button", { name: "Проверить патч локально", exact: true })
    .click();
  await ui
    .getByRole("dialog", { name: "Проверить патч локально", exact: true })
    .waitFor();
  await ui.keyboard.press("Escape");
  await ui.getByRole("button", { name: "Genyxo", exact: true }).click();
  await ui
    .getByRole("button", { name: "Свернуть боковую панель", exact: true })
    .click();
  await ui
    .getByRole("complementary", { name: "Боковая панель", exact: true })
    .waitFor({ state: "hidden" });
  await ui.getByRole("button", { name: "Навигация", exact: true }).click();
  await ui
    .getByRole("complementary", { name: "Боковая панель", exact: true })
    .waitFor();
  await ui.keyboard.press("Control+,");
  await ui.getByRole("button", { name: "Приложение", exact: true }).click();
  await ui.getByRole("combobox", { name: "Язык" }).selectOption("en");
  await ui.getByRole("button", { name: "Appearance", exact: true }).click();
  await ui.getByRole("combobox", { name: "Theme" }).selectOption("light");
  await ui.keyboard.press("Escape");
  await ui.setViewportSize({ width: 1366, height: 768 });
  await snapshot(ui, "ordinary-1366-light-en");
  await ui.setViewportSize({ width: 390, height: 740 });
  await snapshot(ui, "ordinary-390-light-en");
  assert(
    await ui
      .locator(".native-welcome h1")
      .evaluate(
        (h) =>
          h.getBoundingClientRect().height <=
          parseFloat(getComputedStyle(h).lineHeight) + 1,
      ),
    "the English prototype heading wrapped at 390px and 100%",
  );
  await ui.close();

  const zoomed = await clean({ width: 390, height: 740 });
  await zoomed.addInitScript(() =>
    localStorage.setItem(
      "genyxo.desktop.appearance.v1",
      JSON.stringify({ lang: "en", appearance: { zoom: "200" } }),
    ),
  );
  await zoomed.goto(origin);
  await zoomed.locator(".native-welcome").waitFor();
  assert.equal(await zoomed.locator("html").getAttribute("data-zoom"), "200");
  await snapshot(zoomed, "ordinary-390-dark-en-200");
  await zoomed.close();

  const page = await clean({ width: 1366, height: 768 });
  await page.addInitScript(() => {
    window.isTauri = true;
    window.chatRequests = [];
    localStorage.setItem(
      "genyxo.desktop.appearance.v1",
      JSON.stringify({ lang: "en" }),
    );
    const fns = new Map(),
      subs = new Map();
    let id = 0,
      signIn = true,
      chatAvailable = true;
    let usageGranted = true,
      nameGranted = true,
      serverName = "  Alice Privacy  ",
      nextSave = "";
    window.nameWrites = [];
    window.setServerName = (name) => {
      serverName = name;
    };
    window.setNextNameSave = (outcome) => {
      nextSave = outcome;
    };
    window.revokeName = () => {
      nameGranted = false;
    };
    window.revokeUsage = () => {
      usageGranted = false;
    };
    window.revokeFixtureChat = () => {
      chatAvailable = false;
      window.dispatchEvent(new Event("focus"));
    };
    const status = () => ({
      state: signIn ? "signed-in" : "signed-out",
      canSignIn: !signIn,
      canReadCatalog: signIn,
      canReadHistory: signIn,
      canChat: signIn && chatAvailable,
      canStop: false,
      canOpenWeb: false,
    });
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener(_event, id) {
        subs.delete(id);
      },
    };
    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      transformCallback(fn) {
        const n = ++id;
        fns.set(n, fn);
        return n;
      },
      async invoke(op, args = {}) {
        const emit = (payload) => {
          for (const [event, fn] of subs.values())
            if (event === "desktop:account-chat") fn({ event, id: 1, payload });
        };
        switch (op) {
          case "desktop_version":
            return {
              version: "0.1.0",
              channel: "preview",
              platform: "windows",
              storage: "ready",
            };
          case "plugin:event|listen": {
            if (
              args.event === "desktop:account-chat" &&
              (args.target.kind !== "WebviewWindow" ||
                args.target.label !== "main")
            )
              throw Error("Wrong event target");
            const n = ++id;
            subs.set(n, [args.event, fns.get(args.handler)]);
            return n;
          }
          case "plugin:event|unlisten":
            return;
          case "desktop_account_status":
            return status();
          case "desktop_account_logout":
            signIn = false;
            return status();
          case "desktop_account_profile":
            if (!signIn) throw Error("Signed out");
            return {
              state: "ready",
              data: {
                version: 1,
                name: "Alice <b>Privacy</b>",
                email: "alias@example.invalid",
              },
            };
          case "desktop_account_name_state":
            if (!signIn) throw Error("Signed out");
            return nameGranted
              ? {
                  state: "editable",
                  data: { version: 1, expectedName: serverName },
                }
              : { state: "consentRequired" };
          case "desktop_account_save_name": {
            if (!signIn || !nameGranted)
              throw Error("Missing display-name grant");
            const write = args.request;
            window.nameWrites.push(write);
            if (write.expectedName !== serverName) return { state: "conflict" };
            if (nextSave === "uncertain") {
              nextSave = "";
              return { state: "uncertain" };
            }
            serverName = write.name;
            return {
              state: "confirmed",
              data: { status: "saved", name: serverName },
            };
          }
          case "desktop_account_usage":
            if (!signIn || ![7, 30, 90].includes(args.period))
              throw Error("Out of scope");
            if (!usageGranted || args.period === 90)
              return { state: "consentRequired" };
            return {
              state: "ready",
              data: {
                version: 1,
                timezone: "UTC",
                period: args.period,
                days: Array.from({ length: args.period }, (_, i) => ({
                  date: new Date(Date.UTC(2026, 0, i + 1))
                    .toISOString()
                    .slice(0, 10),
                  credits: 2,
                  requests: 1,
                })),
                totalCredits: args.period * 2,
                requests: args.period,
                creditsBalance: 83.5,
                models: [
                  {
                    name: "Real-contract fixture",
                    credits: args.period * 2,
                    requests: args.period,
                  },
                ],
              },
            };
          case "desktop_conversation_detail":
            if (
              !signIn ||
              args.publicId !== "66923131-69a1-4f5d-9dcb-a4a2a0649e7e"
            )
              throw Error("No such accessible conversation");
            return {
              version: 1,
              publicId: args.publicId,
              messages: [
                {
                  role: "assistant",
                  text: "Private preview <b>literal</b>",
                  truncated: false,
                },
              ],
              hasEarlier: false,
            };
          case "desktop_recent_conversations":
            return {
              version: 1,
              conversations: [
                {
                  publicId: "66923131-69a1-4f5d-9dcb-a4a2a0649e7e",
                  title: "Still permitted summary",
                  lastActivityAt: "2025-07-18T06:00:00Z",
                },
              ],
              hasMore: false,
            };
          case "desktop_model_catalog":
            return {
              version: 1,
              models: [
                {
                  id: "test/zero",
                  label: "Zero-credit model",
                  creditCost: 0,
                  reasoningLevels: [],
                },
                {
                  id: "test/paid",
                  label: "Paid model",
                  creditCost: 12,
                  reasoningLevels: [],
                },
              ],
              capabilities: { stream: true, stop: false },
            };
          case "desktop_chat_start": {
            const { clientRequestId, message, model, maxCreditCost } =
              args.request;
            if (
              !signIn ||
              !chatAvailable ||
              model !== "test/zero" ||
              maxCreditCost !== 0 ||
              !/^[0-9a-f-]{36}$/.test(clientRequestId)
            )
              throw Error("Wrong request");
            window.chatRequests.push(args.request);
            // Emit before the command promise resolves, to catch listener/setup races.
            emit({
              kind: "conversation",
              clientRequestId,
              seq: 1,
              conversationId: 10,
            });
            emit({
              kind: "token",
              clientRequestId,
              seq: 2,
              text: "Safe <b>plain text</b>",
            });
            setTimeout(() => {
              const broken = message === "Stream gap";
              if (!broken)
                emit({
                  kind: "token",
                  clientRequestId,
                  seq: 3,
                  text: " continues ⚙",
                });
              emit({
                kind: "terminal",
                clientRequestId,
                seq: 4,
                status: "done",
              });
            }, 180);
            return { accepted: true };
          }
          default:
            throw Error("Unexpected operation " + op);
        }
      },
    };
  });
  await page.goto(origin);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  await btn("Models").click();
  assert(await page.getByRole("button", { name: /Paid model/ }).isDisabled());
  await page.getByRole("button", { name: /Zero-credit model/ }).click();
  const prompt = page.getByTestId("native-prompt");
  await prompt.fill("Test turn");
  await btn("Send").click();
  await page.getByText("Response complete.", { exact: true }).waitFor();
  const answer = page.getByTestId("native-response").first();
  assert.equal(await answer.innerText(), "Safe <b>plain text</b> continues ⚙");
  assert.equal(await answer.locator("b").count(), 0);
  const transcript = await answer.innerText();
  await btn("New chat").click();
  await answer.waitFor({ state: "hidden" });
  await prompt.fill("A separate local draft");
  await page.keyboard.press("Control+Shift+BracketLeft");
  await answer.waitFor();
  assert.equal(await answer.innerText(), transcript);
  assert.equal(await prompt.inputValue(), "");
  await page.keyboard.press("Control+Shift+BracketRight");
  await answer.waitFor({ state: "hidden" });
  assert.equal(await prompt.inputValue(), "A separate local draft");
  assert.equal(await page.evaluate(() => window.chatRequests.length), 1);
  await prompt.fill("Stream gap");
  await btn("Send").click();
  await page
    .getByText("The outcome is unknown. Nothing was retried automatically.", {
      exact: true,
    })
    .waitFor();
  assert.equal(await btn("Stop").count(), 0);
  assert.equal(await page.evaluate(() => window.chatRequests.length), 2);

  const permittedSummary = page.getByText("Still permitted summary", {
    exact: true,
  });
  await permittedSummary.click();
  const saved = page.getByRole("dialog", { name: "Saved conversation" });
  await saved
    .getByText("Private preview <b>literal</b>", { exact: true })
    .waitFor();
  assert.equal(await saved.locator("b").count(), 0);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await saved.getByText("The preview has been cleared.").waitFor();
  assert.equal(
    await saved
      .getByText("Private preview <b>literal</b>", { exact: true })
      .count(),
    0,
  );
  await saved.getByRole("button", { name: "Reload conversation" }).click();
  await saved
    .getByText("Private preview <b>literal</b>", { exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await prompt.inputValue(), "");
  await prompt.fill("Revoked chat draft must be purged");
  await page.evaluate(() => window.revokeFixtureChat());
  await page
    .getByText(
      "Native chat is not available in this session. Your draft stays here.",
      { exact: true },
    )
    .waitFor();
  assert.equal(await prompt.inputValue(), "");
  await answer.waitFor({ state: "hidden" });
  await permittedSummary.waitFor();
  await page
    .getByRole("button", { name: /^(?:Models|Zero-credit model)$/ })
    .click();
  await page
    .getByRole("searchbox", { name: "Search models", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: /Zero-credit model\s+0 credits/ })
    .waitFor();
  await page.keyboard.press("Escape");

  await btn("Account").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByText("alias@example.invalid", { exact: true }).waitFor();
  assert.equal(
    await settings
      .getByText("Alice <b>Privacy</b>", { exact: true })
      .locator("b")
      .count(),
    0,
  );
  const editName = settings.getByRole("button", {
    name: "Edit display name",
    exact: true,
  });
  await editName.click();
  const nameField = settings.getByRole("textbox", { name: "New display name" });
  const saveName = settings.getByRole("button", { name: "Save display name" });
  const reloadName = settings.getByRole("button", {
    name: "Reload current name",
  });
  await nameField.fill("<b>");
  assert(await saveName.isDisabled());
  await nameField.fill("  Jose\u0301  ");
  await page.evaluate(() => window.setServerName("  Parallel update  "));
  await saveName.click();
  await settings.getByText(/Your account name changed elsewhere/).waitFor();
  assert.equal(await nameField.inputValue(), "  Jose\u0301  ");
  assert(await saveName.isDisabled());
  assert.deepEqual(await page.evaluate(() => window.nameWrites), [
    { name: "José", expectedName: "  Alice Privacy  " },
  ]);
  await reloadName.click();
  await settings.getByText("Parallel update", { exact: true }).waitFor();
  assert.equal(await nameField.inputValue(), "  Jose\u0301  ");
  await page.evaluate(() => window.setNextNameSave("uncertain"));
  await saveName.click();
  await settings.getByText(/The save wasn’t confirmed/).waitFor();
  assert(await saveName.isDisabled());
  assert.equal(await page.evaluate(() => window.nameWrites.length), 2);
  await reloadName.click();
  await saveName.click();
  await settings.getByText("Display name saved.", { exact: true }).waitFor();
  await settings.getByText("José", { exact: true }).waitFor();
  assert.deepEqual((await page.evaluate(() => window.nameWrites)).at(-1), {
    name: "José",
    expectedName: "  Parallel update  ",
  });
  await settings.getByRole("button", { name: "Usage", exact: true }).click();
  await settings.getByText("Real-contract fixture", { exact: true }).waitFor();
  await settings.getByText("83.5", { exact: true }).waitFor();
  await settings.getByText("Daily table", { exact: true }).click();
  await settings.getByText("2026-01-30", { exact: true }).waitFor();
  const download = page.waitForEvent("download");
  await settings
    .getByRole("button", { name: "Export CSV", exact: true })
    .click();
  assert.equal(
    (await download).suggestedFilename(),
    "genyxo-usage-2026-01-30-30d.csv",
  );
  await settings.getByRole("button", { name: "7 days", exact: true }).click();
  await settings.getByText("14", { exact: true }).first().waitFor();
  assert.equal(
    await settings.getByText("2026-01-30", { exact: true }).count(),
    0,
  );
  await settings.getByRole("button", { name: "90 days", exact: true }).click();
  await settings.getByText(/This session doesn’t have access/).waitFor();
  assert.equal(await settings.getByText("83.5", { exact: true }).count(), 0);
  await settings.getByRole("button", { name: "Billing", exact: true }).click();
  await settings.getByText("83.5", { exact: true }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await settings.getByText("The private view was cleared.").waitFor();
  assert.equal(await settings.getByText("83.5", { exact: true }).count(), 0);
  await page.evaluate(() => window.revokeUsage());
  await settings.getByRole("button", { name: "Reload Account data" }).click();
  await settings.getByText(/This session doesn’t have access/).waitFor();
  await settings
    .getByRole("navigation", { name: "Settings categories" })
    .getByRole("button", { name: "Account", exact: true })
    .click();
  await page.evaluate(() => window.revokeName());
  await settings.getByRole("button", { name: "Billing", exact: true }).click();
  await settings
    .getByRole("navigation", { name: "Settings categories" })
    .getByRole("button", { name: "Account", exact: true })
    .click();
  await settings.getByText(/To edit your name, sign out/).waitFor();
  assert.equal(await editName.count(), 0);
  await btn("Sign out").click();
  await page
    .getByTestId("native-account-state")
    .filter({ hasText: /^Not signed in$/u })
    .waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.getByTestId("native-response").count(), 0);
  assert.equal(await prompt.inputValue(), "");
  await inMenu(page, "Go", async (go) => {
    for (const name of ["Previous Chat", "Next Chat"])
      assert.ok(
        await go.getByRole("menuitem", { name, exact: true }).isDisabled(),
      );
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  assert.deepEqual(outward, []);
  console.log(
    "PASS: ordinary screenshots, desktop launcher-free UI, sequenced mocked native stream, local previous/next without a re-send, no paid/stop, conservative unknown, logout isolation",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
