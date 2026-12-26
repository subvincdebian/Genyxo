import assert from "node:assert/strict";
import test from "node:test";
import { parseBook, SheetCalc, writeBook } from "@genyxo/contracts/sheet-core";
import {
  copyBox,
  fillFrom,
  freeName,
  jump,
  pasteTable,
  readTable,
  readTyped,
  renameSheet,
  resizeAxis,
  select,
  sortRows,
  styleBox,
  summary,
} from "../src/workspace/sheet-edit.ts";

const spot = (row, column) => ({ row, column });
const box = (a, b, c, d) => ({ from: spot(a, b), to: spot(c, d) });
const goods = parseBook(
  "## Склад\n%% style B3 fill=red\nТовар,Ціна,К-сть,Сума\nЧай,20,1,=B2*C2\nСік,5,4,=B3*C3\nКава,90,2,=B4*C4\nРазом,,,=SUM(D2:D4)\n## Звіт\n=Склад!D5",
);

test("rows sort together with formulas and colours, totals stay", () => {
  const next = sortRows(goods, 0, 1, false, "uk");
  assert.deepEqual(next[0].rows, [
    ["Товар", "Ціна", "К-сть", "Сума"],
    ["Сік", "5", "4", "=B2*C2"],
    ["Чай", "20", "1", "=B3*C3"],
    ["Кава", "90", "2", "=B4*C4"],
    ["Разом", "", "", "=SUM(D2:D4)"],
  ]);
  assert.deepEqual([...next[0].styles], [["B2", { fill: "red" }]]);
  assert.equal(sortRows(goods, 0, 1, true, "uk")[0].rows[1][0], "Кава");
});

test("adding and deleting rows keeps every formula right", () => {
  const more = resizeAxis(goods, 0, "row", 1, 2);
  assert.equal(more[0].rows[6][3], "=SUM(D4:D6)");
  assert.equal(more[1].rows[0][0], "=Склад!D7");
  assert.equal(new SheetCalc(more).cell(1, 0, 0).value, 220);
  const less = resizeAxis(goods, 0, "row", 2, -1);
  assert.equal(new SheetCalc(less).cell(1, 0, 0).value, 200);
  assert.equal(less[0].styles.size, 0);
  const column = resizeAxis(goods, 0, "column", 1, 1);
  assert.equal(column[0].rows[1][4], "=C2*D2");
  assert.ok(column[0].styles.has("C3"));
});

test("copy, cut, repeat and paste from another program", () => {
  const clip = copyBox(goods, 0, box(1, 3, 1, 3), "uk", false);
  assert.equal(clip.text, "20");
  const pasted = pasteTable(
    goods,
    0,
    select(spot(5, 3), spot(6, 3)),
    "20",
    clip,
    "uk",
  );
  assert.deepEqual(
    [pasted.book[0].rows[5][3], pasted.book[0].rows[6][3]],
    ["=B6*C6", "=B7*C7"],
  );
  const cut = copyBox(goods, 0, box(1, 0, 1, 1), "uk", true);
  const moved = pasteTable(goods, 0, select(spot(6, 0)), cut.text, cut, "uk");
  assert.equal(moved.book[0].rows[6][1], "20");
  assert.equal(moved.book[0].rows[1][0], "");
  const outside = pasteTable(
    goods,
    1,
    select(spot(2, 0)),
    'Імʼя\t1 250,5\r\n"два\nрядки"\t12,5 ₴\r\n',
    clip,
    "uk",
  );
  assert.deepEqual(outside.book[1].rows.slice(2), [
    ["Імʼя", "1250.5"],
    ["два\nрядки", "12.5"],
  ]);
  assert.deepEqual(outside.book[1].styles.get("B4"), { format: "uah" });
  assert.deepEqual(readTable("a\tb\n\tc"), [
    ["a", "b"],
    ["", "c"],
  ]);
});

test("filling continues series and moves formulas", () => {
  const start = parseBook("1,2026-01-30,x,=A1*2\n3,2026-01-31,x,=A2*2");
  const next = fillFrom(start, 0, box(0, 0, 1, 3), box(0, 0, 3, 3));
  assert.deepEqual(next[0].rows.slice(2), [
    ["5", "2026-02-01", "x", "=A3*2"],
    ["7", "2026-02-02", "x", "=A4*2"],
  ]);
});

test("typed values follow the person's language", () => {
  const uk = (text) => readTyped(text, "uk-UA").value;
  assert.equal(uk("12,5"), "12.5");
  assert.equal(uk("1 250,50"), "1250.50");
  assert.equal(uk("12,5 %"), "12.5%");
  assert.equal(uk("05.02.2026"), "2026-02-05");
  assert.equal(uk("31.02.2026"), "31.02.2026");
  assert.equal(uk("0501234567"), "0501234567");
  assert.equal(uk("кв. 5"), "кв. 5");
  assert.equal(uk("5 яблук"), "5 яблук");
  assert.deepEqual(readTyped("$1,250.5", "en-US"), {
    value: "1250.5",
    format: "usd",
  });
  assert.equal(readTyped("1,5", "en-US").value, "1,5");
});

test("sheets, styles, totals and jumps", () => {
  const named = renameSheet(goods, 0, "Мій склад");
  assert.equal(named[1].rows[0][0], "='Мій склад'!D5");
  assert.equal(freeName(goods, "Звіт"), "Звіт 2");
  assert.deepEqual(summary(goods, 0, box(1, 1, 3, 2)), {
    count: 6,
    numbers: 6,
    sum: 122,
  });
  assert.deepEqual(jump(goods[0], spot(0, 0), 1, 0), spot(4, 0));
  assert.deepEqual(jump(goods[0], spot(4, 0), 0, 1), spot(4, 3));
  const bold = styleBox(goods, 0, box(0, 0, 0, 3), { bold: true });
  assert.match(writeBook(bold), /%% style A1:D1 bold/);
  const plain = styleBox(bold, 0, box(0, 0, 0, 3), { bold: undefined });
  assert.equal(writeBook(plain), writeBook(goods));
});
