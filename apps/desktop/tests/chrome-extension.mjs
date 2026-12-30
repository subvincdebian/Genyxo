import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const at = (file) => fileURLToPath(new URL(file, import.meta.url));
const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("@playwright/test");
const channel = process.env.BROWSER_CHANNEL ?? "msedge";
const shots = process.argv[2];
const extension = at("../dist/extension");
const id = "lapihogocdmboaimimfcimgihonhpaga";
const host = "com.genyxo.desktop";
const vendor = channel === "msedge" ? "Microsoft\\Edge" : "Chromium";
const key = `HKCU\\Software\\${vendor}\\NativeMessagingHosts\\${host}`;
const home = await mkdtemp(path.join(tmpdir(), "genyxo-extension-"));
const log = path.join(home, "log.jsonl");
writeFileSync(log, "");
const entries = () =>
  readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const of = (kind) => entries().filter((entry) => entry.kind === kind);

const html = (title, body) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{font:18px system-ui;margin:60px;max-width:640px;line-height:1.6}input,button{font:inherit;padding:8px 14px}</style>${body}`;
const server = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(
    req.url === "/second"
      ? html("Second page", "<h1>Second</h1><p>Here is the second page.</p>")
      : html(
          "Order form",
          `<h1>Order form</h1><p>Tea from the mountains, 12 euro.</p><label>Name <input id="n"></label> <button onclick="if(event.isTrusted)out.textContent='Saved for '+n.value">Save</button><p id="out"></p>`,
        ),
  );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const site = `http://127.0.0.1:${server.address().port}`;

const models = path.join(home, "models.json");
writeFileSync(
  models,
  JSON.stringify({
    auto: "auto",
    items: [{ id: "auto", label: "Auto", creditCost: 0 }],
  }),
);
const program = path.join(home, "host.bat");
writeFileSync(
  program,
  [
    "@echo off",
    `set "GENYXO_LOG=${log}"`,
    `set "GENYXO_SITE=${site}"`,
    `set "GENYXO_MODELS=${models}"`,
    `set "GENYXO_BUILD=${readFileSync(path.join(extension, "build.txt"), "utf8")}"`,
    `"${process.execPath}" "${at("chrome-extension-host.mjs")}"`,
  ].join("\r\n"),
);
const card = path.join(home, "host.json");
writeFileSync(
  card,
  JSON.stringify({
    name: host,
    description: "Genyxo test",
    path: program,
    type: "stdio",
    allowed_origins: [`chrome-extension://${id}/`],
  }),
);
const reg = (...words) =>
  execFileSync("reg", words, { stdio: "ignore", windowsHide: true });
const taken = (() => {
  try {
    reg("query", key);
    return true;
  } catch {
    return false;
  }
})();
assert.ok(!taken, `${vendor} already has a Genyxo host`);
reg("add", key, "/ve", "/d", card, "/f");

const until = async (what, look, limit = 8_000) => {
  const end = Date.now() + limit;
  for (;;) {
    const value = await look();
    if (value) return value;
    if (Date.now() > end)
      throw new Error(`${what}\n${entries().slice(-8).map((entry) => JSON.stringify(entry).slice(-400)).join("\n")}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
};

const problems = [];
let context;
let done = 0;
const scenario = async (name, work) => {
  await work();
  done += 1;
  console.log(`ok ${name}`);
};
try {
  context = await chromium.launchPersistentContext(path.join(home, "profile"), {
    channel,
    ignoreDefaultArgs: ["--disable-extensions"],
    headless: true,
    viewport: { width: 380, height: 760 },
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  context.setDefaultTimeout(8_000);
  const worker =
    context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  assert.ok(worker.url().startsWith(`chrome-extension://${id}/`));
  worker.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  const watch = (page) => {
    page.on("pageerror", (error) => problems.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error" && page.url().startsWith("chrome-"))
        problems.push(message.text());
    });
    return page;
  };
  const shot = async (page, name) => {
    if (!shots) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(shots, `${name}.png`),
      animations: "disabled",
    });
  };
  const target = watch(context.pages()[0]);
  await target.goto(site);
  const panel = watch(await context.newPage());
  await panel.goto(`chrome-extension://${id}/panel.html`);
  const field = panel.getByRole("textbox", { name: "Ask or give a task" });
  const say = async (text) => {
    await target.bringToFront();
    await panel.locator(".gp-chip:not(.is-off)", { hasText: "Order" }).waitFor();
    await panel.getByRole("button", { name: "Send" }).waitFor();
    await field.fill(text);
    await field.press("Enter");
  };

  await scenario("the panel connects and shows the open page", async () => {
    await panel.getByText("What shall we do?").waitFor();
    assert.match(of("hello")[0].name, /^(Google Chrome|Microsoft Edge)$/);
    await target.bringToFront();
    await panel.locator(".gp-chip", { hasText: "Order form" }).waitFor();
    await shot(panel, "home");
  });

  await scenario("a question carries the text of the page once", async () => {
    await say("What is sold here?");
    await panel.getByText("Read it.").waitFor();
    const [turn] = of("turn");
    const file = turn.files.find(({ name }) => name === "Order form.txt");
    assert.match(file.text, /Tea from the mountains, 12 euro/);
    assert.match(turn.files[0].text, /side panel of the user's own browser/);
    const groups = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ title: "Order form" });
      return chrome.tabGroups.get(tab.groupId);
    });
    assert.equal(groups.title, "Genyxo");
    assert.equal(groups.color, "cyan");
    await shot(panel, "answer");
    await say("And the price?");
    await until("second turn", () => of("turn").length === 2);
    assert.equal(of("turn")[1].conversationId, 77);
    assert.ok(!of("turn")[1].files.some(({ name }) => name === "Order form.txt"));
    await panel.getByRole("button", { name: "Send" }).waitFor();
  });

  await scenario("the agent asks once per site, then types and clicks", async () => {
    await say("Fill the form");
    await panel.getByText("Allow Genyxo to act on 127.0.0.1").waitFor();
    assert.equal(of("acted").length, 0);
    await shot(panel, "asks");
    await panel.getByRole("button", { name: "Allow", exact: true }).click();
    await until("the page changed", async () =>
      (await target.locator("#out").textContent()) === "Saved for Anna",
    );
    assert.deepEqual(
      of("acted").map(({ tool, real }) => [tool, real]),
      [
        ["type", true],
        ["click", true],
      ],
    );
    if (shots)
      await target.screenshot({ path: path.join(shots, "cursor.png") });
    await panel.getByText("Saved for Anna").last().waitFor();
    await until("the tab is free", () => of("place").at(-1).busy.length === 0);
    await shot(panel, "worked");
  });

  await scenario("a new tab of the agent joins the group", async () => {
    await say("Open the second page");
    const second = await until("second page", () =>
      context.pages().find((page) => page.url() === `${site}/second`),
    );
    const same = await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      const of = (title) => tabs.find((tab) => tab.title === title)?.groupId;
      return of("Second page") === of("Order form") && of("Order form") > 0;
    });
    assert.ok(same);
    await panel.getByText("It did not work").waitFor();
    await second.close();
  });

  await scenario("a tab taken out of the group is out of reach", async () => {
    const reach = () => {
      const last = of("event").findLast(({ event }) =>
        ["joined", "left", "page"].includes(event.kind),
      );
      return last?.event.kind;
    };
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ title: "Order form" });
      await chrome.tabs.ungroup(tab.id);
    });
    await until("the tab left", () => reach() === "left");
  });

  await scenario("a closed site is never read", async () => {
    await worker.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: { ...settings, closed: ["localhost"] },
      });
    });
    await target.goto(site.replace("127.0.0.1", "localhost"));
    await target.bringToFront();
    await panel.locator(".gp-page").waitFor({ state: "detached" });
    const refused = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ title: "Order form" });
      return tab.groupId > 0;
    });
    assert.equal(refused, false);
    const before = of("turn").length;
    await field.fill("What is here?");
    await field.press("Enter");
    const turn = await until("a turn", () => of("turn")[before]);
    assert.ok(!turn.files.some(({ text }) => /localhost:|Tea from/.test(text)));
    await panel.getByRole("button", { name: "Send" }).waitFor();
    await target.goto(site);
  });

  await scenario("a temporary chat is removed when it is left", async () => {
    await panel.getByRole("button", { name: "More" }).click();
    await panel.getByRole("menuitem", { name: /Temporary chat/ }).click();
    await say("A secret");
    await panel.getByText("Read it.").waitFor();
    await panel.getByRole("button", { name: "Send" }).waitFor();
    await panel.getByRole("button", { name: "New chat" }).click();
    const gone = await until("removal", () =>
      of("operation").find(
        ({ operation }) => operation === "conversations-delete",
      ),
    );
    assert.deepEqual(gone, {
      kind: "operation",
      operation: "conversations-delete",
      input: { id: 77 },
    });
  });

  await scenario("history, tabs and settings", async () => {
    await panel.bringToFront();
    await panel.getByRole("button", { name: "Chats" }).click();
    await shot(panel, "history");
    await panel.getByRole("button", { name: /Trip to Lviv/ }).click();
    await panel.getByText("Start at Rynok Square.").waitFor();
    await target.bringToFront();
    await panel.getByRole("button", { name: "Tabs Genyxo can see" }).click();
    await panel.getByRole("checkbox", { name: "Order form" }).waitFor();
    await shot(panel, "tabs");
    await panel.keyboard.press("Escape");
    await panel.getByRole("button", { name: "More" }).click();
    await panel.getByRole("menuitem", { name: "Settings" }).click();
    await panel.getByRole("switch", { name: "Keep me on my tab" }).click();
    const closed = panel.getByRole("textbox", { name: /Closed sites/ });
    await closed.fill("https://www.Example.com/path");
    await closed.press("Enter");
    await panel.getByText("example.com", { exact: true }).waitFor();
    const saved = await worker.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      return settings;
    });
    assert.equal(saved.keepFocus, true);
    assert.deepEqual(saved.closed, ["example.com", "localhost"]);
    await shot(panel, "settings");
    await panel.getByRole("button", { name: "Back" }).click();
  });

  await scenario("every menu fits the panel", async () => {
    await panel.getByRole("button", { name: "New chat" }).click();
    const fits = async (name, trigger) => {
      await trigger.click();
      const menu = panel.locator(".gx-popover:popover-open");
      await menu.waitFor();
      const [box, size] = await Promise.all([
        menu.evaluate((node) => ({
          left: node.offsetLeft,
          right: node.offsetLeft + node.offsetWidth,
          top: node.offsetTop,
        })),
        panel.evaluate(() => innerWidth),
      ]);
      assert.ok(
        box.left >= 0 && box.top >= 0 && box.right <= size,
        `${name}: ${JSON.stringify(box)} of ${size}`,
      );
      await shot(panel, `menu-${name}`);
      await panel.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
    };
    await fits("more", panel.getByRole("button", { name: "More" }));
    await fits("mode", panel.locator(".gp-mode"));
    await fits("tabs", panel.locator(".gp-tabs"));
    await fits("model", panel.locator(".gx-model-trigger"));
    await panel.getByRole("button", { name: "More" }).click();
    await panel.getByRole("menuitem", { name: "Settings" }).click();
    await fits("theme", panel.getByRole("button", { name: /^Theme/ }));
    await panel.getByRole("button", { name: "Back" }).click();
  });

  await scenario("dark theme, Ukrainian, narrow", async () => {
    await panel.emulateMedia({ colorScheme: "dark" });
    await panel.setViewportSize({ width: 340, height: 700 });
    await target.bringToFront();
    await panel.getByRole("button", { name: "New chat" }).click();
    await panel.getByText("What shall we do?").waitFor();
    await panel.evaluate(() => {
      const key = "genyxo.desktop.appearance.v1";
      const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
      localStorage.setItem(key, JSON.stringify({ ...saved, lang: "uk" }));
    });
    await panel.reload();
    await panel.getByText("Що робитимемо?").waitFor();
    assert.equal(
      await panel.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await shot(panel, "dark");
  });

  assert.deepEqual(problems, []);
  console.log(`${done} scenarios`);
} catch (error) {
  if (shots)
    for (const [index, page] of (context?.pages() ?? []).entries())
      await page
        .screenshot({ path: path.join(shots, `failed-${index}.png`) })
        .catch(() => undefined);
  console.log(problems.slice(0, 5));
  throw error;
} finally {
  await context?.close();
  server.close();
  if (existsSync(card)) reg("delete", key, "/f");
  await rm(home, { recursive: true, force: true, maxRetries: 5 }).catch(
    () => undefined,
  );
}
