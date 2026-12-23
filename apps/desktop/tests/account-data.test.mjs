import assert from "node:assert/strict";
import test from "node:test";
import {
  dailyCsv,
  readProfile,
  normalizeDisplayName,
  readNameAccess,
  readNameWrite,
  validNameWrite,
  readUsage,
} from "../src/native-workspace/account-data.ts";

const profile = {
  version: 1,
  name: "Alice <b>Example</b>",
  email: "alice@example.invalid",
};
const usage = {
  version: 1,
  period: 7,
  timezone: "UTC",
  days: Array.from({ length: 7 }, (_, i) => ({
    date: "2026-12-0" + (i + 1),
    credits: i / 2,
    requests: i,
  })),
  totalCredits: 10.5,
  requests: 21,
  models: [{ name: "Test model", credits: 10.5, requests: 21 }],
  creditsBalance: 14.27,
};
const ready = (data) => ({ state: "ready", data });
test("explicit Account read grants, strict identity fields and no renderer bearer", () => {
  assert.deepEqual(readProfile(ready(profile)), ready(profile));
  assert.deepEqual(readProfile({ state: "consentRequired" }), {
    state: "consentRequired",
  });
  assert.equal(readProfile({ state: "consentRequired", data: profile }), null);
  assert.equal(
    readProfile(ready({ ...profile, loginHint: "not identity" })),
    null,
  );
  assert.equal(readProfile(ready({ ...profile, email: "no domain@" })), null);
  assert.equal(
    readProfile(ready({ ...profile, name: "Hello\u202eWorld" })),
    null,
  );
});
test("UTC totals require exact solicited period and bounded monotonic daily rows", () => {
  assert.deepEqual(readUsage(ready(usage), 7), ready(usage));
  assert.equal(readUsage(ready(usage), 30), null);
  assert.equal(readUsage(ready({ ...usage, creditsBalance: -1 }), 7), null);
  assert.equal(readUsage(ready({ ...usage, requests: 20 }), 7), null);
  assert.equal(readUsage(ready({ ...usage, totalCredits: 11 }), 7), null);
  assert.equal(readUsage(ready({ ...usage, timezone: "EST" }), 7), null);
  assert.equal(
    readUsage(
      ready({
        ...usage,
        days: usage.days.map((r, i) =>
          i === 2 ? { ...r, date: "2026-12-31" } : r,
        ),
      }),
      7,
    ),
    null,
  );
  assert.equal(
    readUsage(ready({ ...usage, models: Array(65).fill(usage.models[0]) }), 7),
    null,
  );
  assert.equal(
    readUsage(
      ready({ ...usage, models: [usage.models[0], usage.models[0]] }),
      7,
    ),
    null,
  );
  assert.equal(readUsage(ready({ ...usage, privateRows: [] }), 7), null);
});
test("daily CSV exports UTC dates and numbers only, not labels or profile data", () => {
  const csv = dailyCsv(usage);
  assert.equal(csv.split("\r\n").length, 9);
  assert.match(csv, /^date_utc,credits,requests\r\n2026-12-01,0,0\r\n/);
  assert.match(csv, /2026-12-07,3,6\r\n$/);
  assert.doesNotMatch(csv, /model|@|<b>/);
});

test("the exact editable snapshot and single confirmed write preserve NFC and raw CAS baseline", () => {
  assert.equal(normalizeDisplayName("  Jose\u0301  "), "José");
  for (const bad of [
    "",
    "a",
    "x\n",
    "<img>",
    "xx\u202e",
    "x\uD800",
    "🔥".repeat(51),
  ]) {
    assert.equal(normalizeDisplayName(bad), null);
  }
  assert.deepEqual(readNameAccess({ state: "consentRequired" }), {
    state: "consentRequired",
  });
  assert.deepEqual(readNameAccess({ state: "notEditable" }), {
    state: "notEditable",
  });
  const baseline = {
    state: "editable",
    data: { version: 1, expectedName: "  Jose\u0301  " },
  };
  assert.deepEqual(readNameAccess(baseline), baseline);
  assert.equal(
    readNameAccess({ state: "editable", data: { version: 1 } }),
    null,
  );
  assert(validNameWrite("José", baseline.data.expectedName));
  assert(validNameWrite("José", ""));
  assert(!validNameWrite("José", "A".repeat(256)));
  assert.deepEqual(readNameWrite({ state: "conflict" }, "José"), {
    state: "conflict",
  });
  const confirmed = {
    state: "confirmed",
    data: { status: "saved", name: "José" },
  };
  assert.deepEqual(readNameWrite(confirmed, "José"), confirmed);
  assert.equal(readNameWrite(confirmed, "Other"), null);
  assert.equal(
    readNameWrite({ ...confirmed, token: "ignored?" }, "José"),
    null,
  );
});
