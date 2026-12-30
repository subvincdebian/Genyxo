import { createServer } from "node:http";
import { readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { wav } from "../src/workspace/speech.ts";
import { bridge, catalog } from "./workspace-double.mjs";

const root = path.resolve(fileURLToPath(new URL("../dist", import.meta.url)));
const { [process.env.GENYXO_BROWSER ?? "chromium"]: engine } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("@playwright/test");
const shots = process.argv[2];
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
const { csp } = JSON.parse(
  await readFile(
    new URL("../src-tauri/tauri.windows.conf.json", import.meta.url),
    "utf8",
  ),
).app.security;
const server = createServer(async (req, res) => {
  const name = new URL(req.url, "http://x").pathname;
  const file = path.resolve(root, "." + (name === "/" ? "/index.html" : name));
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res
      .writeHead(200, {
        "content-type": types[path.extname(file)] ?? "application/octet-stream",
        "content-security-policy": csp,
      })
      .end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const phrase = path.join(tmpdir(), `genyxo-phrase-${process.pid}.wav`);
const rate = 16_000;
const samples = new Uint8Array(rate * 4 * 2);
const sound = new DataView(samples.buffer);
for (let index = rate; index < rate * 2; index += 1)
  sound.setInt16(
    index * 2,
    Math.sin((index * 2 * Math.PI * 220) / rate) * 9_000,
    true,
  );
await writeFile(phrase, wav(samples, rate));

export const safari = process.env.GENYXO_BROWSER === "webkit";
export const browser = await engine.launch(
  safari
    ? { headless: true }
    : {
        channel: process.env.BROWSER_CHANNEL ?? "msedge",
        headless: true,
        args: [
          "--use-fake-device-for-media-stream",
          "--use-fake-ui-for-media-stream",
          `--use-file-for-fake-audio-capture=${phrase}`,
          "--autoplay-policy=no-user-gesture-required",
        ],
      },
);
export const problems = [];
export async function open(
  scheme,
  viewport = { width: 1440, height: 900 },
  options = {},
) {
  const context = await browser.newContext({
    viewport,
    colorScheme: scheme,
    locale: "ru-RU",
    ...((options.mac || safari) && {
      userAgent: `Mozilla/5.0 (${options.mac ? "Macintosh; Intel Mac OS X 10_15_7" : "Windows NT 10.0; Win64; x64"}) AppleWebKit/605.1.15 (KHTML, like Gecko)`,
    }),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(safari ? 20_000 : 6_000);
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !(page.shooting && message.text().startsWith("Refused to apply")) &&
      !message.location().url.endsWith("/favicon.ico")
    )
      problems.push(message.text());
  });
  if (options.live) await page.addInitScript(() => (window.isTauri = true));
  if (options.label)
    await page.addInitScript(
      (label) => (window.qaLabel = label),
      options.label,
    );
  await page.addInitScript(bridge, catalog());
  if (options.prepare) await page.addInitScript(options.prepare);
  if (options.noProfile)
    await page.addInitScript(() => (window.qa.noProfile = true));
  await page.addInitScript(
    ([theme, lang]) =>
      localStorage.setItem(
        "genyxo.desktop.appearance.v1",
        JSON.stringify({ appearance: { theme }, lang, base: "en" }),
      ),
    [scheme, options.lang ?? "ru"],
  );
  await page.goto(origin);
  if (options.live || options.lang) return page;
  if (viewport.width < 760)
    await page.getByRole("button", { name: /^Показать панель/ }).click();
  await page.getByRole("button", { name: "Плагины", exact: true }).click();
  await page.getByRole("heading", { name: "Популярные" }).waitFor();
  return page;
}
export const shot = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(500);
  page.shooting = safari;
  await page.screenshot({
    path: path.join(shots, `${page.shots ?? ""}${name}.png`),
  });
  page.shooting = false;
};
export const button = (page, name) =>
  page.getByRole("button", { name, exact: true });
export const fits = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".gx-scroll")].every(
      (item) => item.scrollWidth <= item.clientWidth,
    ),
  );
export async function finish() {
  await browser.close();
  server.close();
  await rm(phrase, { force: true });
}
