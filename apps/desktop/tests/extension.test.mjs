import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { manifest, PUBLIC_KEY } from "../extension/src/manifest.ts";
import { Parts } from "../extension/src/parts.ts";
import {
  inside,
  open,
  readSettings,
  siteOf,
  usual,
} from "../extension/src/settings.ts";
import { TemporaryChats } from "../extension/src/panel/temporary.ts";
import {
  browserGuide,
  suitsChrome,
  wantsChrome,
  wantsMine,
} from "../src/workspace/browser-agent.ts";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");

test("the key in the manifest gives the id that Desktop lets in", () => {
  const id = createHash("sha256")
    .update(Buffer.from(PUBLIC_KEY, "base64"))
    .digest("hex")
    .slice(0, 32)
    .split("")
    .map((sign) => String.fromCharCode(97 + parseInt(sign, 16)))
    .join("");
  assert.ok(
    read("../src-tauri/src/browser_link.rs").includes(
      `"chrome-extension://${id}/"`,
    ),
  );
});
test("the extension runs only its own code and never asks for cookies or history", () => {
  const made = manifest("1.2.3");
  assert.equal(made.version, "1.2.3");
  assert.match(
    made.content_security_policy.extension_pages,
    /script-src 'self';/,
  );
  for (const name of ["cookies", "history", "downloads", "webRequest"])
    assert.ok(!made.permissions.includes(name), name);
  assert.equal("externally_connectable" in made, false);
  assert.equal("web_accessible_resources" in made, false);
  assert.equal("content_scripts" in made, false);
});
test("every language of the manifest has the same words", () => {
  const words = (lang) =>
    JSON.parse(read(`../extension/public/_locales/${lang}/messages.json`));
  const names = Object.keys(words("en"));
  for (const lang of ["ru", "uk", "de", "es", "fr"]) {
    assert.deepEqual(Object.keys(words(lang)), names);
    for (const name of names) assert.ok(words(lang)[name].message, name);
  }
});
test("broken settings fall back to the careful ones", () => {
  assert.deepEqual(readSettings(null), usual);
  assert.equal(usual.mode, "ask");
  assert.equal(usual.everyTab, false);
  const row = readSettings({ mode: "all", everyTab: 1, closed: ["a.com", 4] });
  assert.equal(row.mode, "ask");
  assert.equal(row.everyTab, false);
  assert.deepEqual(row.closed, ["a.com"]);
});
test("a closed site closes its subdomains, not its neighbours", () => {
  assert.equal(siteOf(" https://WWW.Example.com/a?b "), "example.com");
  assert.equal(siteOf("localhost:3000"), "localhost");
  for (const wrong of ["", "word", "two words.com", "file:///c:/a", "javascript:1"])
    assert.equal(siteOf(wrong), null, wrong);
  assert.ok(inside("mail.example.com", ["example.com"]));
  assert.ok(!inside("notexample.com", ["example.com"]));
  assert.ok(!open("https://mail.example.com/x", ["example.com"]));
  assert.ok(open("https://other.com", ["example.com"]));
  for (const page of ["chrome://settings", "file:///c:/a.txt", "about:blank", ""])
    assert.ok(!open(page, []), page);
});
test("a long message is put back together from its parts", () => {
  const parts = new Parts();
  const text = JSON.stringify({ kind: "reply", value: "Привіт" });
  const part = (id, last, piece) =>
    parts.take({ kind: "part", id, last, text: piece });
  assert.equal(part(1, false, "lost"), null);
  assert.equal(part(2, false, text.slice(0, 9)), null);
  assert.deepEqual(part(2, true, text.slice(9)), {
    kind: "reply",
    value: "Привіт",
  });
  assert.deepEqual(parts.take({ kind: "here" }), { kind: "here" });
});
test("temporary chats left by a closed panel are removed, living ones stay", async () => {
  let saved = "[5,6]";
  const shelf = { getItem: () => saved, setItem: (_, text) => (saved = text) };
  const locks = {
    request: (name, { ifAvailable }, work) =>
      work(ifAvailable && name.endsWith("-6") ? null : {}),
  };
  const removed = [];
  const chats = new TemporaryChats(shelf, locks, async (id) => {
    removed.push(id);
  });
  await chats.sweep();
  assert.deepEqual(removed, [5]);
  assert.equal(saved, "[6]");
  chats.hold(8);
  assert.equal(saved, "[6,8]");
  await chats.drop(8);
  assert.deepEqual(removed, [5, 8]);
  assert.equal(saved, "[6]");
});
test("the user's own browser is taken only when it is named as the place", () => {
  for (const words of [
    "Open my mail in Chrome",
    "открой в моём хроме почту",
    "зайди через Edge на сайт",
    "відкрий у Chrome пошту",
    "abre esto en Google Chrome",
  ])
    assert.ok(wantsChrome(words), words);
  for (const words of [
    "What is Chrome?",
    "сравни Chrome и Firefox",
    "in Chromecast mode",
    "покажи хромированные диски",
  ])
    assert.ok(!wantsChrome(words), words);
  for (const words of [
    "посмотри в моем браузере",
    "відкрий у моєму браузері",
    "check it in my own browser",
    "schau in meinem Browser",
    "ábrelo en mi navegador",
    "ouvre dans mon navigateur",
    "сделай через расширение",
  ])
    assert.ok(wantsMine(words), words);
  for (const words of [
    "посмотри в моем встроенном браузере",
    "что такое браузер",
    "напиши на anna@gmail.com",
    "добавь в мой список",
  ])
    assert.ok(!suitsChrome(words), words);
  assert.ok(suitsChrome("что на chess.com/game/1"));
  assert.match(browserGuide([], true, "missing"), /not connected/);
  assert.doesNotMatch(
    browserGuide([], true, "missing"),
    /This message is for the browser/,
  );
});
