import assert from "node:assert/strict";
import test from "node:test";
import {
  EMPTY_VIEW,
  pickRecords,
  readRecordView,
  recordsToCsv,
  shapeRecords,
  sizeText,
} from "../../web/src/fsd/shared/lib/record-view.ts";

const items = [
  { id: "a", name: "Файл 10", size: 5, kind: "image" },
  { id: "b", name: "файл 2", size: 50, kind: "text" },
  { id: "c", name: "Отчёт", size: 7, kind: "image" },
  { id: "d", name: "Архив", size: 1, kind: "other" },
];
const shape = (view = {}, query = "") =>
  shapeRecords({
    items,
    query,
    text: (item) => item.name,
    columns: [
      { id: "name", value: (item) => item.name },
      { id: "size", value: (item) => item.size },
    ],
    filters: [
      {
        id: "kind",
        options: [
          { id: "image", match: (item) => item.kind === "image" },
          { id: "text", match: (item) => item.kind === "text" },
        ],
      },
    ],
    view: { ...EMPTY_VIEW, ...view },
  });
const ids = (result) => result.items.map((item) => item.id).join("");

test("records are sorted by numbers inside names and by size both ways", () => {
  assert.equal(ids(shape({ sort: "name" })), "dcba");
  assert.equal(ids(shape({ sort: "size", down: true })), "bcad");
  assert.equal(ids(shape()), "abcd");
});
test("filter counts follow the search and ignore their own choice", () => {
  const result = shape({ filters: { kind: "text" } }, "файл");
  assert.equal(ids(result), "b");
  assert.deepEqual(result.counts.kind, { "": 2, image: 1, text: 1 });
});
test("an unknown saved filter hides nothing", () => {
  assert.equal(ids(shape({ filters: { kind: "gone" } })), "abcd");
});
test("grouping keeps every record exactly once", () => {
  const result = shape({ group: "kind", sort: "size" });
  assert.deepEqual(
    result.groups.map((group) => [group.id, group.items.length]),
    [["image", 2], ["text", 1], ["", 1]],
  );
  assert.equal(ids(result), "acbd");
});
test("shift selects a range and a plain click toggles one", () => {
  const order = ["a", "b", "c", "d"];
  const one = pickRecords(order, new Set(), "b", null, false);
  assert.deepEqual([...one], ["b"]);
  assert.deepEqual([...pickRecords(order, one, "d", "b", true)], ["b", "c", "d"]);
  assert.deepEqual([...pickRecords(order, one, "b", "b", false)], []);
});
test("a damaged saved view falls back to the initial one", () => {
  const initial = { ...EMPTY_VIEW, sort: "size" };
  assert.equal(readRecordView("{", initial), initial);
  assert.deepEqual(
    readRecordView('{"sort":4,"down":true,"hidden":["x",1]}', initial),
    { ...initial, down: true, hidden: ["x"] },
  );
});
test("CSV cells cannot start a spreadsheet formula", () => {
  assert.equal(
    recordsToCsv([["=1+1", 'a "b"', -3]]),
    '\uFEFF\'=1+1,"a ""b""",-3\r\n',
  );
});
test("sizes use one decimal only for small values", () => {
  assert.equal(sizeText(1536, "en"), "1.5 KB");
  assert.equal(sizeText(900, "en"), "900 B");
});
