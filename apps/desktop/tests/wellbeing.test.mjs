import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeFocus,
  encodeFocus,
  focusDefaults,
  newClock,
  quietAt,
  tickFocus,
} from "../src/native-workspace/wellbeing.ts";

test("reminders default off; malformed or unsupported values cannot enable them; persisted keys are bounded", () => {
  for (const raw of [
    null,
    "{",
    "null",
    '{"minutes":15}',
    "x".repeat(513),
    encodeFocus({ ...focusDefaults, minutes: -1 }),
    encodeFocus({ ...focusDefaults, minutes: 15, start: "24:00" }),
  ])
    assert.deepEqual(decodeFocus(raw), focusDefaults);
  const p = { ...focusDefaults, quiet: true, days: 0, minutes: 15 };
  assert.deepEqual(decodeFocus(encodeFocus(p)), p);
  assert.equal(
    encodeFocus({ ...p, activity: "do not persist" }).includes("activity"),
    false,
  );
});
test("quiet windows use the local day that starts them, including end-exclusive weekly wrap", () => {
  const p = { ...focusDefaults, quiet: true, days: 1 << 6 };
  const local = (day, h, m) => new Date(2026, 11, day, h, m);
  assert.equal(local(26, 12, 0).getDay(), 6);
  for (const [d, h, m, expected] of [
    [26, 21, 59, false],
    [26, 22, 0, true],
    [27, 6, 59, true],
    [27, 7, 0, false],
    [28, 2, 0, false],
  ])
    assert.equal(quietAt(p, local(d, h, m)), expected);
  assert.equal(
    quietAt({ ...p, start: "08:00", end: "10:00" }, local(26, 8, 0)),
    true,
  );
  assert.equal(quietAt({ ...p, start: p.end }, local(26, 0, 0)), true);
  assert.equal(quietAt({ ...p, start: p.end }, local(27, 0, 0)), false);
  assert.equal(quietAt({ ...p, days: 0 }, local(26, 23, 0)), false);
});
test("focus ticks never catch up after blur, suspend, clock shift or quiet hours", () => {
  const p = { ...focusDefaults, minutes: 15 };
  const c = newClock();
  let now = new Date(2026, 11, 22, 12).getTime();
  const step = (n = 5000, visible = true, cfg = p) =>
    tickFocus(c, cfg, (now += n), visible);
  assert.equal(step(0), false);
  for (let i = 0; i < 179; i++) assert.equal(step(), false);
  assert.equal(step(), true);
  assert.equal(step(), false);
  step(0, false);
  assert.deepEqual(c, newClock());
  step();
  step();
  step(600000);
  assert.equal(c.elapsed, 0);
  step();
  step(-3600000);
  assert.equal(c.elapsed, 0);
  step();
  step(5000, true, { ...p, quiet: true, start: "00:00", end: "00:00" });
  assert.deepEqual(c, newClock());
});
