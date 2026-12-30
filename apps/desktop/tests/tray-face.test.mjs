import assert from "node:assert/strict";
import test from "node:test";
import { spentToday, trayFace } from "../src/workspace/tray-face.ts";

const face = (patch = {}) =>
  trayFace({
    t: (en) => en,
    lang: "en",
    locale: "en-US",
    credits: 1284.6,
    money: { spent: 12.34, at: 5 },
    busy: false,
    unread: false,
    ...patch,
  });

test("the tray menu tells the balance, today's spending and when it was read", () => {
  const { facts, tip, updated, here } = face();
  assert.deepEqual(facts, ["Balance: 1,284 credits", "Spent today: 12.3"]);
  assert.equal(tip, "Genyxo: 1,284 credits");
  assert.equal(updated, 5);
  assert.ok(here);
});

test("hidden or unknown money never reaches the tray", () => {
  const { facts, tip, updated } = face({ credits: null });
  assert.deepEqual(facts, []);
  assert.equal(tip, "");
  assert.equal(updated, null);
  assert.equal(face({ credits: null, busy: true }).tip, "Genyxo is answering");
});

test("every label fits what the program accepts", () => {
  const { words } = face();
  assert.equal(words.length, 11);
  assert.ok(words.every((word) => word && word.length < 60));
  assert.ok(words[9].includes("{0}") && words[10].includes("{0}"));
});

test("today's spending is taken from today's row only", () => {
  const now = new Date("2026-12-29T10:00:00Z");
  const days = [
    { date: "2026-12-28", credits: 9 },
    { date: "2026-12-29", credits: 2 },
  ];
  assert.equal(spentToday(days, now), 2);
  assert.equal(spentToday(days.slice(0, 1), now), 0);
});
