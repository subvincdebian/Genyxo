import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { finish, open, problems, shot } from "./browser-kit.mjs";

const read = (file, pattern) =>
  [
    ...readFileSync(
      new URL(`../../web/src/fsd/shared/lib/${file}`, import.meta.url),
      "utf8",
    ).matchAll(pattern),
  ].map(([, text]) => text);
const russian = /[ыэъё]/i;
const cyrillic = /[а-яё]/i;
const own = [
  "Русский",
  "Українська",
  "Nyx",
  "Старый черновик",
  "Отвечай коротко",
  "Работа",
  "Учёба",
  "Объясняй по шагам",
  "Сайт",
  "QA Tester",
  "qa@example.test",
  "C:\\Users\\qa\\Downloads",
  "0 min",
  "auto",
  "gpt",
];
const names =
  /^(Ctrl|Shift|Enter|Space|Delete|Genyxo|Linear|Nord|reduce|Pack 100|100 credits)$|, |sum|^GPT|^Failed request$|^(OpenRouter|OpenAI|Anthropic|Google Gemini)$|^(Dracula|Catppuccin|Gruvbox|Everforest)$/;
const people = read("voice-catalog.ts", /name: "([^"]+)"/g).concat(
  read("pets.ts", /name: "([^"]+)"/g),
);
const english = new Set();
const translated = Object.fromEntries(
  ["uk", "es", "de", "fr"].map((lang) => [
    lang,
    JSON.parse(
      readFileSync(
        new URL(`../src/workspace/words/${lang}.json`, import.meta.url),
        "utf8",
      ),
    ),
  ]),
);

async function pass(lang) {
  const page = await open(lang === "de" ? "dark" : "light", undefined, {
    lang,
  });
  page.shots = `${lang}-`;
  await page.locator(".gx-composer").first().waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
  const texts = (root) =>
    page.evaluate((selector) => {
      const found = [];
      const walker = document.createTreeWalker(
        document.querySelector(selector),
        NodeFilter.SHOW_TEXT,
      );
      while (walker.nextNode()) {
        const { parentElement, data } = walker.currentNode;
        if (
          parentElement.checkVisibility() &&
          !parentElement.closest("pre, .gx-hunk") &&
          data.trim()
        )
          found.push(data.trim());
      }
      return found;
    }, root);
  await shot(page, "home");
  await page.keyboard.press("Control+Comma");
  await page.locator(".gx-dialog.is-settings").waitFor();
  const tabs = page.locator(".gx-dialog.is-settings [role=tab]");
  const notes = [];
  for (let at = 0; at < (await tabs.count()); at += 1) {
    await tabs.nth(at).click();
    await page.waitForTimeout(250);
    const name = await tabs.nth(at).innerText();
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll(".gx-dialog.is-settings *")]
        .filter(
          (item) =>
            item.scrollWidth > item.clientWidth + 1 &&
            getComputedStyle(item).overflowX === "auto" &&
            !item.closest("pre, .gx-hunk"),
        )
        .map((item) => item.className),
    );
    if (wide.length) notes.push([name, "wide", wide]);
    const seen = await texts(".gx-dialog.is-settings");
    if (lang === "en") seen.forEach((text) => english.add(text));
    const words = seen.filter(
      (text) =>
        !own.includes(text) &&
        ((lang === "uk" ? russian : cyrillic).test(text) ||
          (lang !== "en" &&
            english.has(text) &&
            /[a-z]{3}/.test(text) &&
            translated[lang][text] !== text &&
            !names.test(text) &&
            !people.includes(text))),
    );
    if (words.length) notes.push([name, "words", words]);
    if (at < 6) await shot(page, `tab-${at}`);
  }
  await page.context().close();
  return notes;
}
const notes = { en: await pass("en") };
for (const pair of [
  ["uk", "de"],
  ["es", "fr"],
])
  await Promise.all(
    pair.map(async (lang) => {
      notes[lang] = await pass(lang);
    }),
  );
console.log(JSON.stringify(notes));
await finish();
assert.deepEqual(problems, []);
assert.deepEqual(notes, { en: [], uk: [], de: [], es: [], fr: [] });
console.log("PASS");
