import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  dueReminder,
  fromNotice,
  readReminders,
  snoozed,
  withReminder,
} from "../src/workspace/pet/reminders.ts";
import {
  deviceName,
  noticeKind,
  readNotice,
  readSource,
} from "../src/workspace/account-records.ts";
import { readHandoff } from "../src/workspace/handoff.ts";
import {
  languages,
  locales,
  lookUp,
  makeBook,
} from "../src/workspace/languages.ts";
import { mentionsScreen } from "../src/workspace/screen-words.ts";
import {
  entries,
  findSections,
  findSettings,
} from "../src/workspace/settings/catalog.ts";
import {
  bindingHere,
  bindingToSave,
  fixedCommand,
  keyCaps,
} from "../src/workspace/shortcuts.ts";
import { appWords } from "./words.mjs";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const slots = (text) => (text.match(/\{\d+\}/g) ?? []).sort();

test("every visible text has all four translations with the same places for values", () => {
  const needed = appWords();
  assert.ok(needed.length > 1_000);
  for (const { id } of languages) {
    assert.ok(locales[id]);
    if (id === "ru" || id === "en") continue;
    const words = JSON.parse(read(`../src/workspace/words/${id}.json`));
    assert.deepEqual(
      needed.filter((text) => !words[text]?.trim()),
      [],
      `${id}: no translation`,
    );
    for (const [from, to] of Object.entries(words))
      assert.deepEqual(slots(to), slots(from), `${id}: ${from}`);
  }
});
test("translation fills values, translates known values and keeps unknown text", () => {
  const book = makeBook({
    "Delete {0}": "Видалити {0}",
    "{0}: {1}. Change": "{1} ({0}). Змінити",
    Model: "Модель",
    "Delete {0} files?": "Видалити файли ({0})?",
  });
  assert.equal(lookUp(book, "Delete a.txt"), "Видалити a.txt");
  assert.equal(lookUp(book, "Delete 3 files?"), "Видалити файли (3)?");
  assert.equal(lookUp(book, "Model: Auto. Change"), "Auto (Модель). Змінити");
  assert.equal(lookUp(book, "Something else"), "Something else");
});
test("settings search finds a setting by either language and by extra words", () => {
  assert.equal(findSettings("скриншот")[0].id, "pet-screen");
  assert.equal(findSettings("contrast")[0].id, "contrast");
  assert.equal(findSettings("dracula")[0].id, "preset");
  const german = (text) => (text === "Contrast" ? "Kontrast" : text);
  assert.equal(findSettings("kontrast", german)[0].id, "contrast");
  assert.deepEqual(findSettings("  "), []);
  assert.deepEqual(findSettings("щщщ"), []);
  assert.equal(new Set(entries.map(({ id }) => id)).size, entries.length);
});
test("a section of settings is found by the start of its name", () => {
  const ids = (query) => findSections(query).map(({ id }) => id);
  assert.deepEqual(ids("Appearance"), ["appearance"]);
  assert.deepEqual(ids("внешний"), ["appearance"]);
  assert.deepEqual(ids("щщщ"), []);
  assert.ok(ids("").length > 15);
});
test("the screen chooser is offered for words about the screen only", () => {
  for (const text of [
    "Что у меня на экране?",
    "Що на моєму екрані",
    "What is on my screen?",
    "Mira mi pantalla",
    "Schau auf meinen Bildschirm",
    "Regarde mon écran",
  ])
    assert.ok(mentionsScreen(text), text);
  for (const text of ["Привет, как дела?", "Write a window function in SQL"])
    assert.ok(!mentionsScreen(text), text);
});
test("reminders wait, come back and survive damaged storage", () => {
  const notice = readNotice({
    id: 5,
    title: "Scheduled task finished: Отчёт",
    message: "Готово",
    createdAt: "2026-12-01T10:00:00Z",
  });
  const item = fromNotice(notice, 100);
  assert.equal(item.title, "Отчёт");
  assert.equal(item.scheduled, true);
  const list = withReminder(withReminder([], item), item);
  assert.equal(list.length, 1);
  assert.equal(dueReminder(list, 100).key, item.key);
  assert.equal(dueReminder(snoozed(list, item.key, 700), 100), null);
  assert.deepEqual(readReminders(JSON.stringify(list)), list);
  assert.deepEqual(readReminders("{"), []);
  assert.deepEqual(readReminders('[{"key":1}]'), []);
});
test("account records are read strictly", () => {
  assert.equal(noticeKind("Support replied"), "support");
  assert.equal(readSource({ id: "x", kind: "camera" }), null);
  assert.match(
    deviceName("Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36"),
    /Chrome.*Windows/,
  );
  const handoff = { to: "main", settings: "pets" };
  assert.equal(readHandoff(JSON.stringify(handoff), "main").settings, "pets");
  assert.equal(
    readHandoff(JSON.stringify({ to: "main", settings: "x" }), "main").settings,
    undefined,
  );
});
test("shortcuts keep the desktop habits and know the built-in ones", () => {
  assert.equal(bindingHere("new", "Ctrl+Shift+KeyO"), "Ctrl+KeyN");
  assert.equal(bindingToSave("new", "Ctrl+KeyN"), "Ctrl+Shift+KeyO");
  assert.equal(bindingHere("new", "Alt+KeyJ"), "Alt+KeyJ");
  assert.equal(fixedCommand("Ctrl+KeyC"), "edit");
  assert.equal(fixedCommand("Alt+Shift+KeyJ"), undefined);
  assert.deepEqual(keyCaps("Ctrl+Shift+KeyM"), ["Ctrl", "Shift", "M"]);
});
test("the app can download exactly the fonts offered in settings", () => {
  const pair = (source, pattern) =>
    [...source.matchAll(pattern)].map(([, id]) => id).sort();
  assert.deepEqual(
    pair(read("../src-tauri/src/font_files.rs"), /^\s+\("([a-z-]+)", "[A-Z]/gm),
    pair(
      read("../../web/src/fsd/shared/lib/fonts.ts"),
      /(?:^  web\(\s*|id: (?="[a-z-]+",\s+label: "[^"]+",\s+category: "fun"))"([a-z-]+)"/gm,
    ),
  );
});

test("English is the first language and an old default Russian moves to it once", async () => {
  const { readLang } = await import("../src/p02/preferences.ts");
  assert.equal(languages[0].id, "en");
  assert.equal(readLang(undefined), "en");
  assert.equal(readLang("xx"), "en");
  assert.equal(readLang("ru", null), "en");
  assert.equal(readLang("uk", null), "uk");
  assert.equal(readLang("ru", "en"), "ru");
});
