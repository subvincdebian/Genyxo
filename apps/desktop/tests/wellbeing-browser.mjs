// Real product UI, isolated browser storage, no IPC stubs or outbound network.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { menuCommand } from "./check-application-menu.mjs";
const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("playwright");
const root = path.resolve(process.argv[2] ?? "dist");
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
    const mime = {
      ".js": "text/javascript",
      ".css": "text/css",
      ".html": "text/html",
      ".woff2": "font/woff2",
      ".svg": "image/svg+xml",
      ".png": "image/png",
    };
    res.setHeader(
      "Content-Type",
      mime[path.extname(file)] ?? "application/octet-stream",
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
  const page = await browser.newPage({
    viewport: { width: 1280, height: 820 },
    timezoneId: "Europe/Kyiv",
  });
  const errors = [],
    outside = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === origin)
      return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem("genyxo.desktop.appearance.v1"))
      localStorage.setItem(
        "genyxo.desktop.appearance.v1",
        JSON.stringify({ lang: "en" }),
      );
  });
  await page.clock.install({ time: new Date("2026-12-22T10:00:00Z") });
  await page.goto(origin);
  const dialog = page.getByRole("dialog");
  const button = (name, scope = page) =>
    scope.getByRole("button", { name, exact: true });
  const open = async (category) => {
    await page.keyboard.press("Control+,");
    await dialog.waitFor();
    await button(category, dialog).click();
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  };
  await page.getByTestId("native-prompt").waitFor();
  await open("Wellbeing");
  const freq = dialog.getByRole("combobox", { name: "Break reminders" });
  assert.equal(await freq.inputValue(), "0");
  await freq.selectOption("15");
  const quiet = dialog.getByRole("checkbox", {
    name: "Quiet hours",
    exact: true,
  });
  await quiet.check();
  await dialog.getByLabel("Start time", { exact: true }).fill("00:00");
  await dialog.getByLabel("End time", { exact: true }).fill("00:00");
  await close();
  await page.clock.runFor(905000);
  const reminder = page.getByRole("complementary", {
    name: "Break reminder",
    exact: true,
  });
  assert.equal(await reminder.count(), 0);
  await page.reload();
  await page.getByTestId("native-prompt").waitFor();
  await open("Wellbeing");
  assert.equal(await freq.inputValue(), "15");
  assert.equal(await quiet.isChecked(), true);
  assert.equal(
    await dialog.getByLabel("Start time", { exact: true }).inputValue(),
    "00:00",
  );
  await quiet.uncheck();
  await close();
  await page.clock.runFor(905000);
  await reminder.waitFor();
  await button("Dismiss", reminder).click();
  await reminder.waitFor({ state: "hidden" });
  await open("Wellbeing");
  await freq.selectOption("0");
  await close();
  await open("Appearance");
  const choose = (label, value) =>
    dialog
      .getByRole("combobox", { name: label, exact: true })
      .selectOption(value);
  await choose("Transcript width", "narrow");
  await choose("Interface font", "serif");
  await choose("Response font", "mono");
  await choose("Contrast", "high");
  await choose("Theme", "dark");
  await close();
  assert.equal(
    await page
      .locator(".native-dock")
      .evaluate((el) => Math.round(el.getBoundingClientRect().width)),
    620,
  );
  assert.match(
    await page
      .locator(".native-shell")
      .evaluate((el) => getComputedStyle(el).fontFamily),
    /Georgia/,
  );
  await open("Code");
  await choose("Code font", "consolas");
  await choose("Code font size", "18");
  await choose("Light code theme", "paper");
  await choose("Dark code theme", "midnight");
  const face = (el) => {
    const c = getComputedStyle(el);
    return [c.fontFamily, c.fontSize, c.backgroundColor];
  };
  const specimen = await dialog
    .locator(".prototype-code-sample")
    .evaluate(face);
  assert.match(specimen[0], /Consolas/);
  assert.equal(specimen[1], "18px");
  assert.equal(specimen[2], "rgb(16, 22, 39)");
  await close();
  await page.reload();
  await page.getByTestId("native-prompt").waitFor();
  await open("Privacy");
  assert.equal(
    await button("Clear imported copies…", dialog).isDisabled(),
    true,
  );
  await close();
  await menuCommand(page, "File", "New Project…");
  await dialog
    .getByLabel("Project name", { exact: true })
    .fill("Local settings QA");
  await button("Create project", dialog).click();
  await dialog.locator('input[type="file"][multiple]').setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("isolated copy"),
  });
  await button("notes.txt", dialog).click();
  const preview = dialog.locator(".gx-project-preview pre");
  assert.equal(await preview.textContent(), "isolated copy");
  assert.deepEqual(await preview.evaluate(face), specimen);
  await close();
  await open("Privacy");
  await button("Clear imported copies…", dialog).click();
  await button("Cancel", dialog).click();
  assert.equal(
    await button("Clear imported copies…", dialog).isEnabled(),
    true,
  );
  await button("Clear imported copies…", dialog).click();
  await button("Confirm clearing copies", dialog).click();
  await dialog
    .getByText("Imported copies cleared in this window.", { exact: true })
    .waitFor();
  assert.equal(
    await button("Clear imported copies…", dialog).isDisabled(),
    true,
  );
  await close();
  await menuCommand(page, "File", "New Project…");
  assert.equal(
    await dialog
      .getByRole("combobox", { name: "Project", exact: true })
      .locator("option:checked")
      .textContent(),
    "Local settings QA",
  );
  assert.equal(await button("notes.txt", dialog).count(), 0);
  await close();
  await open("Capabilities");
  const permission = dialog.getByRole("region", {
    name: "Current Account permissions",
  });
  await permission
    .getByText("The native Account connection is unavailable.")
    .waitFor();
  assert.equal(
    await permission
      .getByText("Not available in this session", { exact: true })
      .count(),
    4,
  );
  await button("Open local projects", dialog).click();
  await page
    .getByRole("dialog", { name: "Local projects", exact: true })
    .waitFor();
  assert.equal(
    await dialog
      .getByRole("combobox", { name: "Project", exact: true })
      .locator("option:checked")
      .textContent(),
    "Local settings QA",
  );
  await close();
  await open("Capabilities");
  await button("Compare texts", dialog).click();
  await page
    .getByRole("dialog", { name: "Review patch offline", exact: true })
    .waitFor();
  await dialog.getByLabel("Before", { exact: true }).fill("before\n");
  await dialog.getByLabel("After", { exact: true }).fill("after\n");
  await button("Compare the texts", dialog).click();
  await dialog.getByRole("table").waitFor();
  await close();

  // A test-only native response validates presentation, not the remote service.
  const signed = await browser.newPage();
  signed.on("pageerror", (e) => errors.push(e.message));
  await signed.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === origin)
      return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });
  await signed.addInitScript(() => {
    localStorage.setItem(
      "genyxo.desktop.appearance.v1",
      JSON.stringify({ lang: "en" }),
    );
    const calls = [];
    window.desktopQaCalls = calls;
    window.isTauri = true;
    let active = true;
    const status = () => ({
      state: active ? "signed-in" : "signed-out",
      canSignIn: !active,
      canReadCatalog: active,
      canReadHistory: active,
      canChat: false,
      canStop: false,
      canOpenWeb: false,
    });
    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main", windowLabel: "main" },
      },
      async invoke(cmd) {
        calls.push(cmd);
        switch (cmd) {
          case "desktop_account_status":
            return status();
          case "desktop_account_logout":
            active = false;
            return status();
          case "desktop_account_profile":
            return { state: "consentRequired" };
          case "desktop_model_catalog":
            return {
              version: 1,
              models: [],
              capabilities: { stream: false, stop: false },
            };
          case "desktop_recent_conversations":
            return { version: 1, conversations: [], hasMore: false };
          case "desktop_version":
            return {
              version: "0.1.0",
              channel: "preview",
              platform: "windows",
              storage: "ready",
            };
          default:
            throw Error("Unexpected desktop call: " + cmd);
        }
      },
    };
  });
  await signed.goto(origin);
  await signed.getByTestId("native-prompt").waitFor();
  await signed.waitForFunction(() =>
    window.desktopQaCalls.includes("desktop_recent_conversations"),
  );
  const calls = () => signed.evaluate(() => window.desktopQaCalls.slice());
  await signed.keyboard.press("Control+,");
  await signed.waitForFunction(() =>
    window.desktopQaCalls.includes("desktop_account_profile"),
  );
  const baseline = await calls();
  const panel = signed.getByRole("dialog", { name: "Settings", exact: true });
  const cap = panel.getByRole("button", { name: "Capabilities", exact: true });
  await cap.click();
  const signedPerms = panel.getByRole("region", {
    name: "Current Account permissions",
  });
  await signedPerms.getByText("Signed in.", { exact: true }).waitFor();
  assert.equal(
    await signedPerms.getByText("Permission reported", { exact: true }).count(),
    2,
  );
  assert.equal(
    await signedPerms
      .getByText("Not available in this session", { exact: true })
      .count(),
    2,
  );
  assert.deepEqual(await calls(), baseline);
  await panel
    .getByRole("navigation")
    .getByRole("button", { name: "Account", exact: true })
    .click();
  await panel.getByRole("button", { name: "Sign out", exact: true }).click();
  await cap.click();
  await signedPerms.getByText("Not signed in.", { exact: true }).waitFor();
  assert.equal(
    await signedPerms
      .getByText("Not available in this session", { exact: true })
      .count(),
    4,
  );
  await signed.close();
  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: persistent S53, actual reminder, scoped cleanup, live code styles, account permission transitions, local projects/compare, no outside requests",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
