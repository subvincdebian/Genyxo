import assert from "node:assert/strict";
import test from "node:test";
import {
  advanced,
  comingTask,
  isLate,
  nextRun,
  readWhen,
  scheduled,
} from "../src/workspace/pet/task-schedule.ts";

const at = (...parts) => new Date(...parts).getTime();
const now = at(2026, 11, 25, 10, 0);
const when = (repeat, time = "09:00", date = "2026-12-01") => ({
  repeat,
  time,
  date,
});

test("a schedule finds the next local time for every kind of repeat", () => {
  assert.equal(nextRun(when("daily"), now), at(2026, 11, 26, 9, 0));
  assert.equal(nextRun(when("daily", "11:30"), now), at(2026, 11, 25, 11, 30));
  assert.equal(nextRun(when("weekdays"), now), at(2026, 11, 28, 9, 0));
  assert.equal(nextRun(when("weekly"), now), at(2026, 11, 29, 9, 0));
  assert.equal(
    nextRun(when("monthly", "09:00", "2026-10-31"), at(2027, 1, 1)),
    at(2027, 1, 28, 9, 0),
  );
  assert.equal(
    nextRun(when("daily", "09:00", "2027-03-05"), now),
    at(2027, 2, 5, 9, 0),
  );
  assert.equal(nextRun(when("once"), now), null);
  assert.equal(
    nextRun(when("once", "10:01", "2026-12-25"), now),
    at(2026, 11, 25, 10, 1),
  );
});
test("a started or skipped task moves on and a single one is over", () => {
  const daily = scheduled({ id: "a" }, when("daily", "10:01"), now);
  assert.equal(comingTask([daily], now - 60_000), null);
  assert.equal(comingTask([daily], now), daily);
  const after = advanced(daily, now);
  assert.equal(after.next, at(2026, 11, 26, 10, 1));
  const once = scheduled({}, when("once", "10:01", "2026-12-25"), now);
  assert.deepEqual(advanced(once, once.next), { when: null, next: null });
});
test("a task missed while the computer was off is late, not started", () => {
  const task = scheduled({}, when("daily", "10:01"), now);
  assert.equal(isLate(task, task.next + 60_000), false);
  assert.equal(isLate(task, task.next + 6 * 60_000), true);
});
test("a broken schedule is dropped", () => {
  for (const broken of [
    null,
    { repeat: "hourly", time: "09:00", date: "2026-12-01" },
    { repeat: "daily", time: "24:00", date: "2026-12-01" },
    { repeat: "daily", time: "09:00", date: "2026-99-01" },
  ])
    assert.equal(readWhen(broken), null);
  assert.deepEqual(readWhen(when("daily")), when("daily"));
});
