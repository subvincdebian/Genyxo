// Optional: node apps/desktop/tests/offline-orders-browser.mjs <ordinary-dist>
// Uses the repo web Playwright installation and a local headless Edge only.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("playwright");
const inputDist = process.argv[2];
if (!inputDist) throw new Error("Pass the path to an ordinary Desktop dist.");
const root = path.resolve(inputDist);
const uploads = [];
const server = createServer(async (req, res) => {
  try {
    if (req.method !== "GET" || req.headers["content-length"]) {
      uploads.push(req.method);
      res.writeHead(405).end();
      return;
    }
    const url = new URL(req.url, "http://127.0.0.1");
    const file = path.resolve(
      root,
      "." + (url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (!file.startsWith(root + path.sep))
      throw new Error("outside local build");
    const content = await readFile(file);
    const mime =
      {
        ".html": "text/html; charset=utf-8",
        ".js": "application/javascript",
        ".css": "text/css",
        ".png": "image/png",
        ".svg": "image/svg+xml",
        ".woff2": "font/woff2",
      }[path.extname(file)] ?? "application/octet-stream";
    res
      .writeHead(200, {
        "Content-Type": mime,
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'",
      })
      .end(content);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({
    viewport: { width: 1024, height: 704 },
  });
  const outbound = [];
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin !== origin) {
      outbound.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  await context.addInitScript(() => {
    const real = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      if (this.name === "slow.csv")
        await new Promise((resolve) => setTimeout(resolve, 350));
      return real.call(this);
    };
  });
  const fixture = await readFile(
    new URL("../../../docs/desktop/fixtures/orders.csv", import.meta.url),
    "utf8",
  );
  const changed = fixture.replace(
    /A-102,Paid,120(?=\r?\nA-103)/,
    "A-102,Paid,180",
  );
  assert.notEqual(changed, fixture);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  async function open() {
    const nav = page.getByRole("button", { name: "Навигация", exact: true });
    if (await nav.isVisible()) await nav.click();
    await page
      .getByRole("button", { name: "Локальные инструменты", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "Локальные инструменты", exact: true })
      .getByRole("button", { name: "Анализ CSV с заказами", exact: true })
      .click();
  }
  await open();
  let dialog = page.getByRole("dialog");
  const file = dialog.getByLabel("CSV-файл заказов", { exact: true });
  assert.equal(
    await file.evaluate((input) => {
      const transfer = new DataTransfer();
      transfer.items.add(
        new File(["inert"], "dropped.csv", { type: "text/csv" }),
      );
      return input.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    }),
    false,
  );
  assert.equal(await dialog.getByRole("table").count(), 0);
  const selection = {
    name: "orders.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(fixture),
  };
  // Use the browser's actual file input and chooser event, not a direct call to the analyzer.
  const chooser = page.waitForEvent("filechooser");
  await file.click();
  await (await chooser).setFiles(selection);
  await dialog.getByText("620", { exact: true }).waitFor();
  assert.equal(
    await dialog
      .getByRole("row")
      .filter({ hasText: /4.*A-102.*Paid.*120.*Дубль/ })
      .count(),
    1,
  );
  assert.equal(
    await dialog.getByText(/Сохранение новой копии CSV недоступно/).count(),
    1,
  );
  assert.equal(
    await dialog
      .getByRole("button", { name: /экспорт|сохранить копию/i })
      .count(),
    0,
  );

  await file.setInputFiles({ ...selection, buffer: Buffer.from(changed) });
  const apply = dialog.getByRole("button", { name: "Применить выбор" });
  await apply.waitFor();
  assert.equal(await apply.isDisabled(), true);
  assert.equal(await dialog.getByText("620", { exact: true }).count(), 0);
  await dialog.getByRole("radio", { name: "Строка 4: 180" }).check();
  await apply.click();
  await dialog.getByText("680", { exact: true }).waitFor();
  assert.equal(
    await dialog
      .getByRole("row")
      .filter({ hasText: /4.*A-102.*Paid.*180.*Принят/ })
      .count(),
    1,
  );

  await page.setViewportSize({ width: 480, height: 630 });
  assert.equal(
    await dialog.evaluate(
      (el) => el.getBoundingClientRect().right <= window.innerWidth + 1,
    ),
    true,
  );
  await file.setInputFiles({
    name: "other.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("inert"),
  });
  await dialog.getByRole("alert").getByText("Выберите файл .csv.").waitFor();
  await file.setInputFiles({
    ...selection,
    name: "slow.csv",
    buffer: Buffer.from(changed),
  });
  await file.setInputFiles(selection);
  await dialog.getByText("620", { exact: true }).waitFor();
  await page.waitForTimeout(400);
  assert.equal(await dialog.getByText("620", { exact: true }).count(), 1);
  assert.equal(await dialog.getByRole("radio").count(), 0);

  await dialog.getByRole("button", { name: "Закрыть", exact: true }).click();
  await open();
  dialog = page.getByRole("dialog");
  assert.equal(await dialog.getByText("620", { exact: true }).count(), 0);
  assert.equal(await dialog.getByRole("table").count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(uploads, []);
  assert.deepEqual(outbound, []);
  console.log(
    "PASS: ordinary headless renderer file input, 620/680 totals and source lines, unsupported input/output, blocked drop, stale read, responsive dialog, close clears, no outbound",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
