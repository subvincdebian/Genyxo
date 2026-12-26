import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const sample = await readFile(
  new URL("./format-sample.md", import.meta.url),
  "utf8",
);
const row = (page, title) => page.locator(".gx-row", { hasText: title });
const answer = (page) => page.locator(".gx-prose.is-root").last();

async function show(page, text) {
  await page.evaluate((content) => {
    window.qa.messages[9] = [
      window.qa.messages[9][0],
      { ...window.qa.messages[9][1], content, sources: [], activity: [] },
    ];
    window.qa.clip = [];
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => void window.qa.clip.push({ text: value }),
        write: async ([item]) =>
          void window.qa.clip.push({
            text: await (await item.getType("text/plain")).text(),
            html: await (await item.getType("text/html")).text(),
          }),
      },
    });
    HTMLAnchorElement.prototype.click = function click() {
      if (this.download) window.qa.saved = this.download;
    };
  }, text);
  if (page.viewportSize().width < 760)
    await page.getByRole("button", { name: /^Показать панель/ }).click();
  await row(page, "Идеи для сайта").getByRole("button").first().click();
  await page
    .locator(".gx-diagram-view img")
    .nth(1)
    .waitFor({ timeout: 25_000 });
  await page.locator(".gx-keyword").first().waitFor();
}

const copied = async (page) => {
  await page.waitForFunction(() => window.qa.clip.length > 0);
  return page.evaluate(() => window.qa.clip.splice(0).at(-1));
};
const saved = (page) => page.evaluate(() => window.qa.saved);

async function looks(page, scheme) {
  const scroller = page.locator(".gx-thread");
  await page.waitForFunction(() => {
    const node = document.querySelector(".gx-thread");
    return node.scrollHeight - node.scrollTop - node.clientHeight < 60;
  });
  const height = await scroller.evaluate((node) => node.scrollHeight);
  for (let top = 0, index = 0; top < height; top += 760, index += 1) {
    await scroller.evaluate((node, y) => (node.scrollTop = y), top);
    await page.waitForTimeout(120);
    await shot(page, `format-${scheme}-${index}`);
  }
}

async function works(page) {
  const prose = answer(page);
  assert.equal(await prose.locator(".gx-callout").count(), 5);
  assert.equal(await prose.locator(".gx-formula .katex").count(), 4);
  assert.equal(await prose.locator('[data-state="source"]').count(), 1);
  assert.equal(await prose.locator(".gx-math .katex").count(), 1);
  assert.equal(await prose.locator(".gx-table").count(), 2);
  assert.equal(await prose.locator(".gx-cite").textContent(), "web.dev");

  const shell = prose.locator(".gx-code", { hasText: "docker compose" });
  await shell.getByRole("button", { name: "Копировать" }).click();
  assert.equal((await copied(page)).text, "pnpm build\ndocker compose up -d");
  const typed = prose.locator(".gx-code", { hasText: "src/orders/total.ts" });
  await typed.getByRole("button", { name: "Сохранить файлом" }).click();
  assert.equal(await saved(page), "total.ts");
  assert.ok((await typed.locator(".gx-function").count()) > 0);
  await typed.getByRole("button", { name: "Перенос строк" }).click();
  assert.equal(await typed.locator("pre[data-wrap]").count(), 1);

  const table = prose.locator(".gx-table").first();
  await table.getByRole("button", { name: "Цена, $" }).click();
  assert.match(await table.locator("tbody tr").first().innerText(), /Компания/);
  await table.getByRole("button", { name: "Скопировать для Excel" }).click();
  const clip = await copied(page);
  assert.match(clip.text, /^Тариф\tЦена, \$/);
  assert.match(clip.html, /<table/);
  await table.getByRole("button", { name: "Сохранить в CSV" }).click();
  assert.equal(await saved(page), "genyxo.csv");

  await prose.locator(".gx-spoiler summary").click();
  await prose.getByText("откат: одна команда").waitFor();
  await prose.locator(".gx-math").click();
  assert.equal((await copied(page)).text, "D = b^2 - 4ac");
  await prose.locator(".gx-note-link").click();
  await prose.locator("[data-note='1']:focus").waitFor();

  const diagram = prose.locator(".gx-diagram").first();
  await diagram.getByRole("button", { name: "Сохранить картинкой" }).click();
  await page.waitForFunction(() => window.qa.saved?.startsWith("genyxo-diag"));
  assert.equal(await saved(page), "genyxo-diagram.png");
  await diagram.getByRole("button", { name: "Увеличить диаграмму" }).click();
  await button(page, "Увеличить").click();
  await shot(page, "format-zoom");
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "detached" });

  await page
    .locator(".is-answer > .gx-message-actions")
    .getByRole("button", { name: "Копировать" })
    .click();
  const whole = await copied(page);
  assert.match(whole.html, /<h2>Формулы<\/h2>/);
  assert.match(whole.text, /^# План запуска/);
}

async function writing(page, text) {
  await page.getByRole("textbox").last().fill("Напиши план");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length > 0);
  await page.evaluate(() => {
    window.qa.raw = [];
    window.qa.watch = new MutationObserver(() => {
      const last = [...document.querySelectorAll(".gx-prose.is-root")].at(-1);
      const copy = last?.cloneNode(true);
      copy
        ?.querySelectorAll("pre, code, .katex, figure")
        .forEach((node) => node.remove());
      const found =
        /.{0,20}(\*\*|~~|==|\$\$|```|\|--|\[!|\\\[|<\/?\w).{0,20}/.exec(
          copy?.textContent ?? "",
        );
      if (found) window.qa.raw.push(found[0]);
    });
    window.qa.watch.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  const size = 23;
  for (let at = 0; at < text.length; at += size) {
    await page.evaluate(
      (part) => window.qa.emit({ token: part }),
      text.slice(at, at + size),
    );
    if (at % (size * 6) === 0) await page.waitForTimeout(12);
    if (at === size * 60) await shot(page, "format-writing");
  }
  await page.evaluate(() => window.qa.emit({ status: "done", messageId: 61 }));
  await answer(page).getByText("Готово.", { exact: true }).waitFor();
  const raw = await page.evaluate(() => {
    window.qa.watch.disconnect();
    return [...new Set(window.qa.raw)];
  });
  assert.deepEqual(raw, []);
}

try {
  const run = async (scheme, viewport) => {
    const page = await open(scheme, viewport);
    try {
      if (viewport?.width < 760) {
        await show(page, sample);
        assert.ok(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
        );
        await looks(page, "narrow");
        return;
      }
      await show(page, sample);
      await looks(page, scheme);
      if (scheme === "dark") {
        await works(page);
        await writing(page, sample);
      }
    } catch (error) {
      await shot(page, `format-failed-${scheme}`);
      throw error;
    }
  };
  await Promise.all([
    run("dark"),
    run("light"),
    run("dark", { width: 520, height: 900 }),
  ]);
  assert.deepEqual(
    problems.filter(
      (text) =>
        !/violates the following Content Security|^Refused to apply a stylesheet/.test(
          text,
        ),
    ),
    [],
  );
  console.log(`PASS, blocked inline styles: ${problems.length}`);
} finally {
  await finish();
}
