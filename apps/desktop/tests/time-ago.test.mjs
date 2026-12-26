import assert from "node:assert/strict";
import test from "node:test";
import { timeAgo } from "../src/workspace/time-ago.ts";

const now = new Date(2026, 11, 26, 12, 0);
const ago = (minutes, locale = "ru") =>
  timeAgo(
    new Date(now.getTime() - minutes * 60_000),
    now,
    locale,
    "Только что",
  );
const DAY = 1_440;

test("time reads as minutes, hours and days, then a date", () => {
  assert.equal(ago(0.5), "Только что");
  assert.equal(ago(-3), "Только что");
  assert.equal(ago(1), "1 минуту назад");
  assert.equal(ago(20), "20 минут назад");
  assert.equal(ago(59.9), "59 минут назад");
  assert.equal(ago(60), "1 час назад");
  assert.equal(ago(20 * 60 + 50), "20 часов назад");
  assert.equal(ago(DAY), "1 день назад");
  assert.equal(ago(20 * DAY), "20 дней назад");
  assert.equal(ago(29 * DAY), "29 дней назад");
  assert.match(ago(31 * DAY), /^25 нояб/);
  assert.match(ago(400 * DAY), /2025/);
});

test("every language has its own words and a broken date stays empty", () => {
  assert.equal(ago(1, "en"), "1 minute ago");
  assert.equal(ago(20 * 60, "uk"), "20 годин тому");
  assert.equal(ago(DAY, "de"), "vor 1 Tag");
  assert.equal(timeAgo(new Date("x"), now, "ru", "Только что"), "");
});
