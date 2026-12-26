import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MAX_CSV_BYTES, readCsvSelection, visibleCsvField } from "../src/offline-orders/selection.ts";
import { resolveOrderConflicts, units } from "../src/order-analysis/index.ts";

const fixture = readFileSync(new URL("../../../docs/desktop/fixtures/orders.csv", import.meta.url), "utf8");
const bytes = (data) => typeof data === "string" ? new TextEncoder().encode(data) : data;
function pick(data, name = "Orders.CSV") {
  const content = bytes(data);
  return { name, size: content.byteLength, async arrayBuffer() { return content.slice().buffer; } };
}

test("explicit file selection reads exact synthetic totals and physical source rows", async () => {
  const result = await readCsvSelection(pick(fixture));
  assert.equal(result.state, "ready");
  assert.deepEqual([result.gross, result.removed, result.net].map(units), ["740", "120", "620"]);
  assert.deepEqual(result.groups[1].rows.map(row => row.firstLine), [3, 4]);
});

test("unsupported types, zero bytes and oversized selections are rejected before reading", async () => {
  let reads = 0;
  for (const [name, size, code] of [
    ["report.pdf", 50, "type"], ["orders.csv", 0, "empty"], ["orders.csv", MAX_CSV_BYTES + 1, "size"],
    ["orders.csv", -1, "size"], ["orders.csv", NaN, "size"],
  ]) {
    await assert.rejects(readCsvSelection({ name, size, arrayBuffer() { reads++; } }), { code });
  }
  assert.equal(reads, 0);
});

test("malformed bytes and changed selection are rejected without surfacing sensitive exceptions", async () => {
  await assert.rejects(readCsvSelection(pick(Uint8Array.of(0xff, 0xfe, 1))), { code:"encoding" });
  await assert.rejects(readCsvSelection({ ...pick(fixture), size:5 }), { code:"read" });
  await assert.rejects(readCsvSelection({ ...pick(fixture), async arrayBuffer() { throw new Error("C:/private/file.csv"); } }),
    error => error.code === "read" && !error.message.includes("private"));
  await assert.rejects(readCsvSelection(pick("Order,Status,Total\nprivate-id,Paid,secret-value")), error =>
    error.code === "format" && error.line === 2 && !error.message.includes("private"));
  await assert.rejects(readCsvSelection(pick("Order,Status,Total\n" + "a".repeat(129) + ",Paid,5")), { code:"label" });
});

test("conflicting IDs stay unconfirmed until one real source row per group is chosen", async () => {
  const pending = await readCsvSelection(pick("Order,Status,Total\nA-1,Paid,120\nA-1,Paid,180\nB-1,Pending,10\n"));
  assert.equal(pending.state, "needs-rule");
  assert.equal(pending.conflicts.length, 1);
  assert.equal(pending.net, undefined);
  assert.throws(() => resolveOrderConflicts(pending, new Map([["A-1", 4]])), /stale/);
  const result = resolveOrderConflicts(pending, new Map([["A-1", 3]]));
  assert.equal(units(result.net), "180");
  assert.equal(result.chosen[0].firstLine, 3);
  assert.equal(units(result.unpaidTotal), "10");
});

test("invisible format controls display as data, not source label masquerading", () => {
  assert.equal(visibleCsvField("a\u202e.txt\n"), "a\\u{202E}.txt\\u{A}");
});
