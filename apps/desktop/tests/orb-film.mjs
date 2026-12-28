import { readFile, writeFile } from "node:fs/promises";
import { createRequire, stripTypeScriptTypes } from "node:module";

const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("@playwright/test");
const renderer = stripTypeScriptTypes(
  await readFile(
    new URL("../src/parity/orb-renderer.ts", import.meta.url),
    "utf8",
  ),
);
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
  headless: true,
});
const page = await browser.newPage();
await page.addScriptTag({
  type: "module",
  content: `${renderer}\nwindow.createOrbRenderer = createOrbRenderer;`,
});
await page.waitForFunction(() => "createOrbRenderer" in window);
const film = await page.evaluate(async () => {
  const size = 224;
  const columns = 8;
  const frames = 80;
  const overlap = 16;
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (kind, options) {
    return getContext.call(this, kind, {
      ...options,
      failIfMajorPerformanceCaveat: false,
    });
  };
  let next = null;
  window.requestAnimationFrame = (call) => {
    next = call;
    return 1;
  };
  let time = 1_000;
  performance.now = () => time;
  const live = document.createElement("canvas");
  let ready = false;
  const orb = window.createOrbRenderer(
    live,
    size,
    false,
    { state: "idle", level: 0 },
    () => (ready = true),
  );
  while (!ready) {
    await new Promise((done) => setTimeout(done, 20));
    next?.(time);
  }
  orb.setRunning(true);
  const shots = [];
  for (let index = 0; index < frames + overlap; index += 1) {
    for (let part = 0; part < 3; part += 1) next((time += 50));
    const copy = new OffscreenCanvas(size, size);
    copy.getContext("2d").drawImage(live, 0, 0);
    shots.push(copy);
  }
  const sheet = document.createElement("canvas");
  sheet.width = size * columns;
  sheet.height = size * (frames / columns);
  const paper = sheet.getContext("2d");
  for (let index = 0; index < frames; index += 1) {
    const at = [(index % columns) * size, Math.floor(index / columns) * size];
    if (index < overlap) {
      paper.drawImage(shots[frames + index], ...at);
      paper.globalAlpha = index / overlap;
    }
    paper.drawImage(shots[index], ...at);
    paper.globalAlpha = 1;
  }
  return sheet.toDataURL("image/webp", 0.86).split(",")[1];
});
await browser.close();
const file = new URL("../../web/public/images/orb-film.webp", import.meta.url);
await writeFile(file, Buffer.from(film, "base64"));
console.log(`${Math.round((film.length * 3) / 4 / 1024)} KB`);
