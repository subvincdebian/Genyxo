// Optional P02 desktop browser harness. Uses the repo's existing web Playwright installation.
// node apps/desktop/tests/p02-browser.mjs <normal-dist> <fixture-dist> [evidence-directory]
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("playwright");
const [normal, fixture, out] = process.argv.slice(2);
if (!normal || !fixture)
  throw new Error("Supply both built distribution paths.");
if (out) await mkdir(out, { recursive: true });
async function bundled(dir) {
  const names = await readdir(path.join(dir, "assets"));
  return (
    await Promise.all(
      names
        .filter((n) => /\.(js|css|map)$/.test(n))
        .map((n) => readFile(path.join(dir, "assets", n), "utf8")),
    )
  ).join("\n");
}
const ordinary = await bundled(normal),
  examples = await bundled(fixture);
for (const marker of [
  "Francisco",
  "Fix duplicate orders",
  "Inspect checkout",
  "demo-front",
  "Compare sources",
]) {
  assert(!ordinary.includes(marker), "ordinary build leaked " + marker);
  assert(examples.includes(marker), "fixture did not include " + marker);
}
async function serve(dir) {
  const root = path.resolve(dir);
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost"),
        p = path.resolve(
          root,
          "." + (url.pathname === "/" ? "/index.html" : url.pathname),
        );
      if (!p.startsWith(root + path.sep)) throw new Error();
      const content = await readFile(p);
      res.setHeader(
        "Content-Type",
        {
          ".js": "application/javascript",
          ".html": "text/html; charset=utf-8",
          ".css": "text/css",
          ".png": "image/png",
          ".svg": "image/svg+xml",
          ".woff2": "font/woff2",
        }[path.extname(p)] ?? "application/octet-stream",
      );
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      );
      res.end(content);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((ok, fail) =>
    server.once("error", fail).listen(0, "127.0.0.1", ok),
  );
  return {
    origin: "http://127.0.0.1:" + server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
const servers = await Promise.all([serve(normal), serve(fixture)]);
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1918, height: 902 },
  });
  const errors = [];
  page.setDefaultTimeout(6500);
  page.on("pageerror", (err) => errors.push(String(err)));
  const comparisons = [];
  const reference = await browser.newPage();
  const rects = (p, selectors) =>
    p.evaluate(
      (selectors) =>
        selectors.map((s) => {
          const r = document.querySelector(s).getBoundingClientRect();
          return [s, ...[r.x, r.y, r.width, r.height].map(Math.round)];
        }),
      selectors,
    );
  const shot = async (name) => {
    const comparison = /^fixture-(genyxo|code)-(1918|1366)$/.exec(name);
    if (comparison) {
      const mode = comparison[1] === "code" ? "Code" : "Genyxo";
      await reference.setViewportSize(page.viewportSize());
      await reference.goto(
        new URL("../../../docs/desktop/prototype.html", import.meta.url).href,
      );
      await reference.locator('[data-mode="' + mode + '"]').click();
      await reference.evaluate(() => document.fonts.ready);
      const expected = await rects(reference, [
          "#rail",
          ".orb",
          "#composer",
          "#recent",
        ]),
        actual = await rects(page, [
          ".sidebar",
          ".orb",
          ".composer",
          ".recent",
        ]);
      comparisons.push({ name, reference: expected, renderer: actual });
      for (const [i, rect] of actual.entries()) {
        assert(
          Math.abs(rect[1] - expected[i][1]) < 36 &&
            Math.abs(rect[3] - expected[i][3]) < 36,
          "reference horizontal geometry drift: " + name + rect[0],
        );
      }
    }
    if (out) await page.screenshot({ path: path.join(out, name + ".png") });
  };
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const modal = () => page.locator("dialog[open]").last();
  const esc = () => page.keyboard.press("Escape");
  const active = () =>
    page.evaluate(() => document.activeElement?.textContent?.trim());
  const fits = async () =>
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      "overflow: " +
        (await page.evaluate(() =>
          [...document.querySelectorAll("body *")]
            .filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
            .map(
              (e) =>
                e.tagName +
                "." +
                e.className +
                " " +
                Math.round(e.getBoundingClientRect().right),
            )
            .slice(0, 15)
            .join(","),
        )),
    );
  await page.goto(servers[0].origin);
  await page.locator(".native-welcome").waitFor();
  await fits();
  assert.equal(await page.locator(".native-modes button").count(), 2);
  await page.getByTestId("native-prompt").fill("local draft");
  await page.getByTestId("native-prompt").press("Enter");
  assert.equal(
    await page.getByTestId("native-prompt").inputValue(),
    "local draft\n",
  );
  assert(await btn("Отправить").isDisabled());
  await page.keyboard.press("Control+,");
  await page
    .getByRole("combobox", { name: "Язык", exact: true })
    .selectOption("en");
  await page
    .getByRole("combobox", { name: "Theme", exact: true })
    .selectOption("light");
  await esc();
  await page.reload();
  await page.locator(".native-welcome").waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await shot("ordinary-light-1918");

  // The detailed P02 settings/mock flows remain in the explicit fixture.
  await page.goto(servers[1].origin);
  await page.locator(".welcome").waitFor();
  assert.equal(await page.locator(".modes button").count(), 2);
  await page.keyboard.press("Control+,");
  await modal().waitFor();
  assert.equal(await page.getByRole("tab").count(), 13);
  await page
    .getByRole("combobox", { name: "Язык", exact: true })
    .selectOption("en");
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Theme", exact: true })
    .selectOption("light");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await esc();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.keyboard.press("Control+,");
  const find = page.getByRole("searchbox");
  await find.fill("absent-name-for-p02");
  assert.match(await modal().innerText(), /No settings found/);
  await find.fill("passkeys");
  await page.getByRole("button", { name: /Passkeys/ }).click();
  assert.equal(await page.locator("dialog[open]").count(), 2);
  await esc();
  assert.match(await active(), /Passkeys/);
  await esc();
  await shot("fixture-genyxo-1918");
  await btn("Code").click();
  await shot("fixture-code-1918");
  await btn("Genyxo").click();
  await btn("Agent manager").click();
  assert.match(await modal().innerText(), /6 running · 1 queued/);
  await page.getByRole("button", { name: /Performance ·/ }).click();
  await page
    .getByRole("combobox", { name: "Resource profile", exact: true })
    .selectOption("eco");
  await esc();
  assert.match(await active(), /Performance/);
  assert.match(await modal().innerText(), /4 running · 3 queued/);
  await shot("fixture-manager-eco");
  await page.getByRole("button", { name: /Performance ·/ }).click();
  await page
    .getByRole("combobox", { name: "Resource profile", exact: true })
    .selectOption("balanced");
  await esc();
  assert.match(await modal().innerText(), /6 running · 1 queued/);
  await btn("Stop all…").click();
  assert.match(await active(), /Keep running/);
  await esc();
  assert.match(await active(), /Stop all/);
  await esc();
  assert.match(await active(), /Agent manager/);
  await btn("Activity").click();
  assert.equal(await page.locator(".inspector details").count(), 4);
  await esc();
  assert(await btn("Activity").evaluate((x) => x === document.activeElement));
  await btn("Files").focus();
  await page.keyboard.press("Control+Shift+F");
  await page.locator(".inspector").waitFor();
  await btn("orders.csv").first().click();
  assert.match(await page.locator(".inspector pre").innerText(), /A-102/);
  await esc();
  assert.equal(await page.locator(".inspector").count(), 0);
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [1200, 800],
    [960, 720],
    [480, 500],
  ]) {
    await page.setViewportSize({ width, height });
    await fits();
    if (width === 1366) {
      await shot("fixture-genyxo-1366");
      await btn("Code").click();
      await shot("fixture-code-1366");
      await btn("Genyxo").click();
    }
    if (width <= 960) {
      await btn("Open navigation").click();
      await btn("Code").click();
      await btn("Activity").click();
      assert.match(await modal().innerText(), /Environment/);
      await esc();
      assert(
        await btn("Activity").evaluate((x) => x === document.activeElement),
      );
    }
  }
  await page.keyboard.press("Control+,");
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Zoom", exact: true })
    .selectOption("200");
  await btn("Apply").click();
  await esc();
  await fits();
  await shot("fixture-narrow-200");
  await btn("Open navigation").click();
  await btn("Genyxo").click();
  await btn("Files").click();
  await fits();
  await esc();
  assert.deepEqual(errors, []);
  if (out)
    await writeFile(
      path.join(out, "geometry.json"),
      JSON.stringify(
        {
          engine: "Edge " + browser.version(),
          unit: "CSS pixels; [selector,x,y,width,height]",
          comparisons,
        },
        null,
        2,
      ) + "\n",
    );
  console.log(
    "P02 PASS · " +
      browser.version() +
      " · isolation, drafts, 13 tabs, search, language, rollback/reload, queue, keyboard/focus, responsive viewports",
  );
} finally {
  await browser?.close();
  await Promise.all(servers.map((x) => x.close()));
}
