// Optional: node apps/desktop/tests/production-account-browser.mjs <ordinary Vite dist>
// Local headless End-to-End renderer check. IPC is a deterministic fixture, not native/auth proof.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, readdir, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import {
  checkApplicationMenu,
  checkScaledMenu,
  checkMenuCommands,
} from "./check-application-menu.mjs";
import {
  checkExtendedMenu,
  createLocalProject,
  verifyEmptyLocalProject,
} from "./check-extended-menu.mjs";
import { checkProductHelp } from "./check-menu-product-help.mjs";
import {
  checkMoveLocalPreview,
  checkPreviewRecipient,
} from "./check-menu-preview-move.mjs";

const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("playwright");
if (!process.argv[2])
  throw new Error("Pass the ordinary renderer build directory");
const root = await realpath(process.argv[2]);
const js = (
  await Promise.all(
    (await readdir(path.join(root, "assets")))
      .filter((name) => name.endsWith(".js"))
      .map((name) => readFile(path.join(root, "assets", name), "utf8")),
  )
).join("\n");
for (const marker of [
  "desktop_open_web_workspace",
  "desktop_open_official_web",
  "desktop_lab_auth_begin",
  "lab-chat-event",
  "demo-front",
  "Francisco",
  "Fix duplicate orders",
])
  assert.ok(
    !js.includes(marker),
    `ordinary Vite assets contain forbidden marker: ${marker}`,
  );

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
    const { pathname } = new URL(req.url, "http://127.0.0.1");
    const file = path.resolve(
      root,
      "." + (pathname === "/" ? "/index.html" : pathname),
    );
    if (req.method !== "GET" || !file.startsWith(root + path.sep))
      return res.writeHead(404).end();
    res
      .writeHead(200, {
        "Content-Type": mime[path.extname(file)] ?? "application/octet-stream",
        "Content-Security-Policy":
          "default-src 'self'; connect-src 'none'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      })
      .end(await readFile(file));
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const denied = [];
const faults = [];
const states = new Set(["unavailable", "signed-out", "signed-in"]);
let browser;
const btn = (page, name) => page.getByRole("button", { name, exact: true });
const nav = (page) =>
  page.getByRole("navigation", { name: "Workspace", exact: true });
const state = (page) => page.getByTestId("native-account-state");
const calls = (page) => page.evaluate(() => window.desktopQaCalls);
async function restoresFocus(locator) {
  // Native close restores in requestAnimationFrame after React unmount.
  // Two real frames tolerate that lifecycle without moving focus in the test.
  return locator.evaluate(async (el) => {
    for (let i = 0; i < 2 && document.activeElement !== el; i++)
      await new Promise((resolve) => requestAnimationFrame(resolve));
    return document.activeElement === el;
  });
}
async function board(
  accountState,
  { windowLabel = "main", pendingPreview = null } = {},
) {
  assert.ok(states.has(accountState));
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => faults.push(String(e)));
  page.on("popup", (popup) => {
    denied.push("popup");
    void popup.close();
  });
  await page.route("**/*", (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === origin && request.method() === "GET")
      return route.continue();
    denied.push(request.url());
    return route.abort();
  });
  await page.addInitScript(
    ({ initial, windowLabel, pendingPreview }) => {
      localStorage.setItem(
        "genyxo.desktop.appearance.v1",
        JSON.stringify({ lang: "en" }),
      );
      window.isTauri = true;
      window.desktopQaCalls = [];
      window.desktopQaMenuActions = [];
      window.desktopQaTerminalAttempts = [];
      window.desktopQaMoveAttempts = [];
      window.desktopQaPreviewReceipts = [];
      let folderAttempt = 0;
      let state = initial;
      let next = 0;
      const status = () => ({
        state,
        canOpenWeb: false,
        canSignIn: state === "signed-out",
        canReadCatalog: state === "signed-in",
        canReadHistory: state === "signed-in",
        canChat: false,
        canStop: false,
      });
      const summaries = [
        {
          publicId: "8b7befaa-da1c-42e0-a13a-ea4eb44f10d0",
          title: "QA oldest summary",
          lastActivityAt: "2025-07-10T06:00:00Z",
        },
        {
          publicId: "e9e97024-bdf3-49be-b728-8f838b690dd6",
          title: "QA latest <em>summary</em>",
          lastActivityAt: "2025-08-10T06:00:00Z",
        },
        {
          publicId: "66923131-69a1-4f5d-9dcb-a4a2a0649e7e",
          title: "QA middle summary",
          lastActivityAt: "2025-07-18T06:00:00Z",
        },
      ];
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        metadata: {
          currentWindow: { label: windowLabel },
          currentWebview: { label: windowLabel, windowLabel },
        },
        transformCallback() {
          return ++next;
        },
        async invoke(cmd, args) {
          window.desktopQaCalls.push(cmd);
          switch (cmd) {
            case "desktop_menu_move_preview":
              window.desktopQaMoveAttempts.push(args);
              if (window.desktopQaMoveAttempts.length === 2)
                throw new Error(
                  "QA fixture existing window cannot be overwritten",
                );
              return window.desktopQaMoveAttempts.length >= 3;
            case "desktop_menu_receive_preview": {
              assertEmptyArgs(args);
              const once = pendingPreview;
              pendingPreview = null;
              return once;
            }
            case "desktop_menu_confirm_preview":
              window.desktopQaPreviewReceipts.push(args);
              return;
            case "desktop_menu_open_terminal":
              // No real process ever starts. Simulate cancellation, success, and
              // a hosted-operation failure without allowing renderer-supplied args.
              window.desktopQaTerminalAttempts.push(args ?? {});
              if (window.desktopQaTerminalAttempts.length > 2)
                throw new Error("QA fixture blocked the launch");
              return window.desktopQaTerminalAttempts.length === 2;
            case "desktop_menu_window":
              window.desktopQaMenuActions.push(args.action);
              return;
            case "desktop_menu_pick_folder":
              return ++folderAttempt === 1
                ? {
                    name: "QA folder",
                    entries: ["one.md", "two.csv"],
                    truncated: false,
                  }
                : {
                    name: "QA folder",
                    entries: ["../private.txt"],
                    truncated: false,
                  };
            case "desktop_version":
              return {
                version: "0.1.0",
                channel: "preview",
                platform: "windows",
                storage: "ready",
              };
            case "plugin:event|listen":
              return ++next;
            case "plugin:event|unlisten":
              return undefined;
            case "desktop_account_status":
              return status();
            case "desktop_account_logout":
              state = "signed-out";
              return status();
            case "desktop_model_catalog":
              if (state !== "signed-in")
                throw new Error("Unauthorized fixture read");
              return {
                version: 1,
                models: [
                  {
                    id: "qa/model",
                    label: "QA unavailable for sending",
                    creditCost: 0,
                    reasoningLevels: [],
                  },
                ],
                capabilities: { stream: false, stop: false },
              };
            case "desktop_recent_conversations":
              if (state !== "signed-in")
                throw new Error("Unauthorized fixture read");
              return { version: 1, conversations: summaries, hasMore: false };
            default:
              throw new Error("Unexpected operation: " + cmd);
          }
        },
      };
      function assertEmptyArgs(args) {
        if (args && Object.keys(args).length)
          throw new Error("Expected zero IPC arguments");
      }
    },
    { initial: accountState, windowLabel, pendingPreview },
  );
  await page.goto(origin);
  await page.getByRole("main").waitFor();
  return page;
}

async function contentFits(page, width, height) {
  await page.setViewportSize({ width, height });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    `horizontal document overflow at ${width}×${height}`,
  );
}

const webCta =
  /open .*web|web workspace|веб.рабоч|открыть.*(?:веб|genyxo web)/i;
const doesNotSend = (cmds) =>
  !cmds.some((cmd) =>
    /(?:^desktop_chat_(?:start|stop)$|open_web|official_web|^lab_chat_)/u.test(
      cmd,
    ),
  );
try {
  browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
  });
  const offline = await board("unavailable");
  assert.equal(await offline.getByRole("main").count(), 1);
  await nav(offline).waitFor();
  for (const label of [
    "New chat",
    "Account",
    "Local tools",
    "Application menu",
  ])
    await btn(offline, label).waitFor();
  for (const role of ["button", "link"])
    assert.equal(await offline.getByRole(role, { name: webCta }).count(), 0);

  await checkApplicationMenu(offline);
  const settings = btn(offline, "Application menu");
  await settings.focus();
  await offline.keyboard.press("Enter");
  await offline
    .getByRole("menuitem", { name: "File", exact: true })
    .press("ArrowRight");
  await offline
    .getByRole("menuitem", { name: "Settings", exact: true })
    .press("Enter");
  const panel = offline.getByRole("dialog", { name: "Settings" });
  await panel.waitFor();
  const settingsSearch = panel.getByRole("searchbox", {
    name: "Search settings",
    exact: true,
  });
  assert.ok(
    await settingsSearch.evaluate((el) => document.activeElement === el),
    "settings search did not receive initial focus",
  );
  for (const key of ["Tab", "Shift+Tab", "Shift+Tab", "Tab"]) {
    await offline.keyboard.press(key);
    const focus = await offline.evaluate(() => {
      const el = document.activeElement;
      return el && [el.tagName, el.id, el.getAttribute("aria-label")];
    });
    assert.ok(
      await panel.evaluate((dialog) => dialog.contains(document.activeElement)),
      `dialog leaked keyboard focus after ${key}: ${JSON.stringify(focus)}`,
    );
  }
  const categories = panel.getByRole("navigation", {
    name: "Settings categories",
    exact: true,
  });
  await settingsSearch.fill("theme");
  await categories
    .getByRole("button", { name: "Appearance", exact: true })
    .click();
  await settingsSearch.fill("");
  const theme = panel.getByRole("combobox", { name: "Theme", exact: true });
  await theme.selectOption("light");
  assert.equal(
    await offline.locator("html").getAttribute("data-theme"),
    "light",
  );
  await theme.selectOption("dark");
  assert.equal(
    await offline.locator("html").getAttribute("data-theme"),
    "dark",
  );
  const scale = panel.getByRole("combobox", {
    name: "Interface scale",
    exact: true,
  });
  await scale.selectOption("200");
  assert.equal(await offline.locator("html").getAttribute("data-zoom"), "200");
  await contentFits(offline, 960, 700);
  await offline.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  await checkScaledMenu(offline);
  await offline.setViewportSize({ width: 960, height: 700 });
  await offline.keyboard.press("Control+,");
  await panel.waitFor();
  await categories
    .getByRole("button", { name: "Appearance", exact: true })
    .click();
  await scale.selectOption("100");
  await categories
    .getByRole("button", { name: "Desktop app", exact: true })
    .click();
  const language = panel.getByRole("combobox", {
    name: "Language",
    exact: true,
  });
  await language.selectOption("ru");
  const ruPanel = offline.getByRole("dialog", {
    name: "Настройки",
    exact: true,
  });
  await ruPanel.waitFor();
  assert.equal(await offline.locator("html").getAttribute("lang"), "ru");
  const ruSearch = ruPanel.getByRole("searchbox", {
    name: "Поиск по настройкам",
    exact: true,
  });
  await ruSearch.fill("язык");
  const ruCategories = ruPanel.getByRole("navigation", {
    name: "Разделы настроек",
    exact: true,
  });
  await ruCategories
    .getByRole("button", { name: "Приложение", exact: true })
    .click();
  await ruSearch.fill("");
  await ruPanel
    .getByRole("combobox", { name: "Язык", exact: true })
    .selectOption("en");
  await panel.waitFor();
  await contentFits(offline, 1366, 768);
  await offline.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.ok(
    await restoresFocus(settings),
    `settings opener did not regain focus; active: ${await offline.evaluate(() => document.activeElement?.tagName + " " + (document.activeElement?.getAttribute("aria-label") ?? ""))}`,
  );
  const toolsButton = btn(offline, "Local tools");
  await toolsButton.focus();
  await offline.keyboard.press("Space");
  const tools = offline.getByRole("dialog", {
    name: "Local tools",
    exact: true,
  });
  await tools.waitFor();
  await tools
    .getByRole("button", { name: "Analyze orders CSV", exact: true })
    .waitFor();
  await offline.keyboard.press("Escape");
  await tools.waitFor({ state: "hidden" });
  assert.ok(
    await restoresFocus(toolsButton),
    "local tools opener did not regain focus",
  );

  for (const [width, height] of [
    [1918, 902],
    [1366, 768],
    [960, 700],
    [390, 740],
  ])
    await contentFits(offline, width, height);
  const toggle = btn(offline, "Toggle navigation");
  await toggle.focus();
  await offline.keyboard.press("Enter");
  await nav(offline).waitFor();
  await offline.keyboard.press("Escape");
  await nav(offline).waitFor({ state: "hidden" });
  assert.ok(
    await restoresFocus(toggle),
    "mobile drawer opener did not regain focus",
  );
  await contentFits(offline, 1366, 768);
  await btn(offline, "Account").click();
  await offline
    .getByText("Native Account is unavailable", { exact: true })
    .waitFor();
  const unavailable = (await state(offline).innerText()).trim();
  assert.match(unavailable, /unavailable|not available|not configured/i);
  assert.ok(
    (await calls(offline)).every((op) =>
      [
        "desktop_version",
        "desktop_account_status",
        "plugin:event|listen",
        "plugin:event|unlisten",
      ].includes(op),
    ),
  );
  await offline.close();

  const signedOut = await board("signed-out");
  await checkMenuCommands(signedOut);
  await checkExtendedMenu(signedOut);
  await checkMoveLocalPreview(signedOut);
  await checkProductHelp(signedOut);
  await btn(signedOut, "Account").click();
  await state(signedOut)
    .filter({ hasText: /^Not signed in$/u })
    .waitFor();
  const signedOutText = (await state(signedOut).innerText()).trim();
  assert.notEqual(
    signedOutText,
    unavailable,
    "unavailable transport and signed-out session look identical",
  );
  assert.match(signedOutText, /signed out|not signed in/i);
  assert.ok(doesNotSend(await calls(signedOut)));
  await signedOut.close();

  await checkPreviewRecipient(board);

  const viewer = await board("signed-in");
  const history = viewer.getByRole("region", { name: "Recent chats" });
  await history
    .getByText("QA latest <em>summary</em>", { exact: true })
    .waitFor();
  assert.deepEqual(await history.getByText(/^QA .*summary/).allTextContents(), [
    "QA latest <em>summary</em>",
    "QA middle summary",
    "QA oldest summary",
  ]);
  assert.equal(
    await history.locator("em").count(),
    0,
    "history label was rendered as markup",
  );
  assert.equal(
    await history.getByRole("link").count(),
    0,
    "metadata-only history offered fake navigation",
  );
  await viewer.keyboard.press("Control+Shift+k");
  const search = viewer.getByRole("dialog", { name: "Search recent chats" });
  await search
    .getByRole("searchbox", { name: "Search recent chats" })
    .fill("middle");
  await search.getByText("QA oldest summary").waitFor({ state: "hidden" });
  assert.equal(await search.getByText("QA middle summary").count(), 1);
  await viewer.keyboard.press("Escape");
  await search.waitFor({ state: "hidden" });
  assert.equal(await btn(viewer, "Send").isEnabled(), false);
  await viewer
    .getByText(
      "Native chat is not available in this session. Your draft stays here.",
      { exact: true },
    )
    .waitFor();
  const draft = viewer.getByTestId("native-prompt");
  await draft.fill("Local unsent draft");
  await draft.press("Enter");
  assert.match(await draft.inputValue(), /^Local unsent draft/);
  await createLocalProject(
    viewer,
    "QA sign-out local project",
    "session.txt",
    "Isolate this fixture on sign-out",
  );
  await btn(viewer, "Account").click();
  await btn(viewer, "Sign out").click();
  await history.getByText("QA middle summary").waitFor({ state: "hidden" });
  await state(viewer)
    .filter({ hasText: /^Not signed in$/u })
    .waitFor();
  await viewer.keyboard.press("Escape");
  await viewer
    .getByRole("dialog", { name: "Settings" })
    .waitFor({ state: "hidden" });
  await verifyEmptyLocalProject(viewer, "QA sign-out local project");
  await btn(viewer, "New chat").click();
  assert.equal(
    await viewer.getByText(/^QA .*summary/).count(),
    0,
    "old account history survived sign-out",
  );
  assert.ok(doesNotSend(await calls(viewer)));
  assert.deepEqual(denied, []);
  assert.deepEqual(faults, []);
  await viewer.close();
  console.log(
    "PASS ordinary renderer: native navigation, no Web fallback or fixture markers, Settings/drawer keyboard focus, realistic account states, sorted history and sign-out isolation.",
  );
  console.log(
    "PASS application menu: six groups, 54 commands and shortcut labels; keyboard focus, off-screen scrolling at 200%, guarded close/reload, local file preview, mocked native folder/window commands, palette, navigation and diagnostics.",
  );
  console.log(
    "PASS extended application menu: bounded offline HTML, mock terminal cancellation/success/failure, split and side chat, read-only keyboard selection, local search, project snapshots and backup round trip.",
  );
  console.log(
    "PASS completion actions: local draft history, mocked move cancellation/failure/commit and isolated recipient receipt, local support/feedback export, manual clipboard fallback, official policy addresses, and honest no-channel update status.",
  );
  console.log(
    "LIMIT headless renderer with stub IPC; no provider, real Account credentials, WebView2 OS accessibility, or installation.",
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
