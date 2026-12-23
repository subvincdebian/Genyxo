// node apps/desktop/tests/prototype-visual-browser.mjs <ordinary-dist> [evidence-dir]
// Local visual/geometry QA: prototype.html and ordinary assets in the same
// headless engine. Never loads a live Account, user data or external resources.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, realpath, mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("playwright");
const [, , build, evidence] = process.argv;
if (!build) throw Error("Pass the ordinary Vite dist folder");
const root = await realpath(build);
const prototype = new URL(
  "../../../docs/desktop/prototype.html",
  import.meta.url,
).href;
if (evidence) await mkdir(evidence, { recursive: true });
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "application/javascript",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://127.0.0.1");
    const file = await realpath(
      path.resolve(
        root,
        "." + (u.pathname === "/" ? "/index.html" : u.pathname),
      ),
    );
    if (req.method !== "GET" || !file.startsWith(root + path.sep)) {
      res.writeHead(404).end();
      return;
    }
    const bytes = await readFile(file);
    res
      .writeHead(200, {
        "Content-Type": mime[path.extname(file)] ?? "application/octet-stream",
        "Content-Security-Policy":
          "default-src 'self'; connect-src 'none'; img-src 'self' data:; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'",
      })
      .end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const cases = [
  [1918, 968],
  [1366, 768],
  [390, 740],
];
const reference = {
  surface: "body",
  rail: "#rail",
  header: "main .bar",
  orb: ".orb",
  greeting: "#welcome h1",
  subtitle: "#subtitle, #welcome p",
  composer: "#composer",
  tools: "#tools",
  artifactHead: "#recent > .row",
  artifacts: "#recent",
  cover: "#recent .art",
};
const desktop = {
  surface: ".native-shell",
  rail: ".native-sidebar",
  header: ".native-top",
  orb: ".native-prototype-orb",
  greeting: ".native-welcome h1",
  subtitle: ".native-subtitle",
  composer: ".native-composer",
  tools: ".native-dock-tools",
  artifactHead: ".native-artifacts-head",
  artifacts: ".native-artifacts",
  cover: ".native-artifact-cover",
};
const errors = [];
const outbound = [];
const measurements = [];
let browser;
function diff(observed, target, tolerance, label) {
  assert.ok(
    Number.isFinite(observed) && Math.abs(observed - target) <= tolerance,
    `${label}: ${observed}px, prototype ${target}px (max delta ${tolerance}px)`,
  );
}

async function geometry(page, selectors) {
  return page.evaluate(
    (keys) => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      elements: Object.fromEntries(
        Object.entries(keys).map(([key, selector]) => {
          const el = document.querySelector(selector);
          if (!el) return [key, null];
          const r = el.getBoundingClientRect(),
            css = getComputedStyle(el);
          const number = (n) => Math.round(n * 10) / 10;
          return [
            key,
            {
              x: number(r.x),
              y: number(r.y),
              width: number(r.width),
              height: number(r.height),
              background: css.backgroundColor,
              radius: css.borderTopLeftRadius,
              font: css.fontSize,
              family: css.fontFamily,
            },
          ];
        }),
      ),
    }),
    selectors,
  );
}

async function openPage(width, height, prototypePage) {
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: "dark",
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (err) => errors.push(err.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (prototypePage ? url.protocol === "file:" : url.origin === origin)
      return route.continue();
    outbound.push(url.origin);
    return route.abort();
  });
  if (!prototypePage)
    await page.addInitScript(() => {
      localStorage.setItem(
        "genyxo.desktop.appearance.v1",
        JSON.stringify({ lang: "en", appearance: { theme: "dark" } }),
      );
    });
  await page.goto(prototypePage ? prototype : origin);
  await page.locator(prototypePage ? "#welcome" : ".native-welcome").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return page;
}

try {
  browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
  });
  for (const [width, height] of cases) {
    const target = await openPage(width, height, true);
    const actual = await openPage(width, height, false);
    const a = await geometry(target, reference);
    const b = await geometry(actual, desktop);
    const record = { viewport: [width, height], prototype: a, ordinary: b };
    measurements.push(record);
    if (width === 1918) {
      if (evidence) {
        await target.screenshot({
          path: path.join(evidence, "prototype-1918x968.png"),
          animations: "disabled",
        });
        await actual.screenshot({
          path: path.join(evidence, "desktop-1918x968.png"),
          animations: "disabled",
        });
      }
      await target.keyboard.press("Control+,");
      await target.locator("#prefs[open]").waitFor();
      await actual.keyboard.press("Control+,");
      await actual
        .getByRole("dialog", { name: "Settings", exact: true })
        .waitFor();
      record.settings = {
        prototype: await geometry(target, { dialog: "#prefs" }),
        ordinary: await geometry(actual, {
          dialog: "dialog[open]",
          rail: ".prototype-settings-rail",
        }),
      };
      if (evidence) {
        await target.screenshot({
          path: path.join(evidence, "prototype-settings-1918x968.png"),
          animations: "disabled",
        });
        await actual.screenshot({
          path: path.join(evidence, "desktop-settings-1918x968.png"),
          animations: "disabled",
        });
      }
    } else if (evidence) {
      await target.screenshot({
        path: path.join(evidence, `prototype-${width}x${height}.png`),
        animations: "disabled",
      });
      await actual.screenshot({
        path: path.join(evidence, `desktop-${width}x${height}.png`),
        animations: "disabled",
      });
    }
    await target.close();
    await actual.close();
  }
  if (evidence)
    await writeFile(
      path.join(evidence, "geometry.json"),
      JSON.stringify(measurements, null, 2) + "\n",
    );
  for (const {
    viewport: [width, height],
    prototype: a,
    ordinary: b,
    settings,
  } of measurements) {
    const label = `${width}×${height}`;
    const p = a.elements,
      d = b.elements;
    for (const key of [
      "surface",
      "header",
      "orb",
      "greeting",
      "composer",
      "artifacts",
      "cover",
    ])
      assert.ok(
        d[key]?.width > 0 && d[key]?.height > 0,
        `${label}: ordinary ${key} missing`,
      );
    assert.ok(b.overflow <= 1, `${label}: horizontal page overflow`);
    assert.equal(
      d.surface.background,
      p.surface.background,
      `${label}: dark canvas`,
    );
    assert.equal(
      d.composer.background,
      p.composer.background,
      `${label}: composer surface`,
    );
    assert.equal(
      d.composer.radius,
      p.composer.radius,
      `${label}: composer corners`,
    );
    diff(d.rail?.width ?? 0, p.rail.width, 3, `${label} rail width`);
    diff(d.orb.width, p.orb.width, 4, `${label} orb width`);
    diff(
      d.orb.x + d.orb.width / 2,
      p.orb.x + p.orb.width / 2,
      4,
      `${label} orb center`,
    );
    diff(d.orb.y, p.orb.y, 18, `${label} orb vertical anchor`);
    diff(d.greeting.y, p.greeting.y, 22, `${label} greeting vertical anchor`);
    diff(d.composer.width, p.composer.width, 12, `${label} composer width`);
    diff(d.composer.height, p.composer.height, 6, `${label} composer height`);
    diff(d.composer.y, p.composer.y, 20, `${label} composer vertical anchor`);
    diff(d.artifacts.width, p.artifacts.width, 12, `${label} artifacts width`);
    diff(
      d.artifacts.y,
      p.artifacts.y,
      28,
      `${label} artifacts vertical anchor`,
    );
    if (settings) {
      diff(
        settings.ordinary.elements.dialog?.width,
        settings.prototype.elements.dialog.width,
        6,
        "Settings width",
      );
      diff(
        settings.ordinary.elements.dialog?.height,
        settings.prototype.elements.dialog.height,
        6,
        "Settings height",
      );
      diff(
        settings.ordinary.elements.rail?.width,
        230,
        6,
        "Settings rail width",
      );
    }
  }
  assert.deepEqual(outbound, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS ordinary desktop geometry against prototype.html at 1918×968, 1366×768 and 390×740.",
  );
  console.log(
    "LIMIT headless Edge; no sign-in, physical DPI, installed WebView2 or visual pixel-equality claim.",
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
