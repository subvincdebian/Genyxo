import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { analyzeOrders, cleanOrdersCsv, ordersMarkdown, resolveOrderConflicts, units } from '../src/order-analysis/index.ts';
import { readOrdersCsv, spreadsheetCell } from '../src/order-analysis/csv.ts';

const fixture = new URL('../../../docs/desktop/fixtures/', import.meta.url);
const original = readFileSync(new URL('orders.csv', fixture), 'utf8');
const scenario = JSON.parse(readFileSync(new URL('scenario.json', fixture), 'utf8'));
const header = 'Order,Status,Total\n';
const append = (key) => original.trimEnd() + '\n' + scenario.variants[key].append.join(',') + '\n';

test('fixture: deterministic totals, physical sources, first-seen order and separate copy', () => {
  const base = analyzeOrders(original);
  assert.equal(base.state, 'ready');
  assert.deepEqual([base.gross, base.removed, base.net].map(units), ['740', '120', '620']);
  assert.deepEqual(base.groups.map(g => g.rows.map(r => r.firstLine)), [[2], [3, 4], [5]]);
  assert.equal(cleanOrdersCsv(base), 'Order,Status,Total\r\nA-101,Paid,300\r\nA-102,Paid,120\r\nA-103,Paid,200\r\n');
  const report = ordersMarkdown(base);
  assert.match(report, /A-102 \| 2 \| .*orders\.csv#L3.*orders\.csv#L4/);
  for (const n of ['740', '120', '620']) assert.ok(report.includes('**' + n + '**'));
  assert.deepEqual(base, analyzeOrders(original));
  assert.equal(report, ordersMarkdown(analyzeOrders(original)));
  assert.equal(readFileSync(new URL('orders.csv', fixture), 'utf8'), original);
});

test('changed paid amount requires a choice even when most values agree; no final export before decision', () => {
  const { id, lastPaidTotal } = scenario.variants.conflict;
  const lines = original.trimEnd().split(/\r?\n/);
  lines[3] = [id, 'Paid', lastPaidTotal].join(',');
  const pending = analyzeOrders(lines.join('\n'));
  assert.equal(pending.state, 'needs-rule');
  assert.deepEqual(pending.conflicts.map(g => [g.id, g.rows.map(r => units(r.hundredths))]), [['A-102', ['120', '180']]]);
  assert.ok(!('net' in pending)); assert.ok(!('removed' in pending));
  assert.match(ordersMarkdown(pending), /120 .*orders\.csv#L3.*180 .*orders\.csv#L4/);
  assert.throws(() => cleanOrdersCsv(pending), /need a rule/);
  for (const m of [new Map(), new Map([[id, 5]]), new Map([['other', 4]]), new Map([[id, 4], ['other', 4]])])
    assert.throws(() => resolveOrderConflicts(pending, m));
  for (const [line, amount] of [[3, '620'], [4, '680']]) {
    const ready = resolveOrderConflicts(pending, new Map([[id, line]]));
    assert.equal(units(ready.net), amount);
    assert.equal(ready.chosen[1].firstLine, line);
  }
  assert.equal(pending.state, 'needs-rule');
  const majority = analyzeOrders(lines.join('\n') + '\n' + lines[2]);
  assert.equal(majority.state, 'needs-rule');
});

test('document task variants: pending, zero, empty, invalid and a second snapshot', () => {
  const unpaid = analyzeOrders(append('unpaid'));
  assert.equal(units(unpaid.net), '620');
  assert.match(ordersMarkdown(unpaid), /1 строк, сумма 80[\s\S]*A-104, Pending: 80.*#L6/);
  assert.doesNotMatch(cleanOrdersCsv(unpaid), /Pending/);
  const zero = analyzeOrders(append('zero'));
  assert.equal(zero.chosen.length, 4); assert.equal(units(zero.net), '620');
  assert.match(cleanOrdersCsv(zero), /A-105,Paid,0/);
  const empty = analyzeOrders(header);
  assert.equal(empty.chosen.length, 0); assert.equal(empty.net, 0n);
  assert.equal(cleanOrdersCsv(empty), 'Order,Status,Total\r\n');
  assert.throws(() => analyzeOrders(append('invalid')), /line 6.*A-106.*12x/);
  assert.equal(units(analyzeOrders(append('extra')).net - analyzeOrders(original).net), '40');
});

test('strict decimal parsing uses exact arithmetic even above Number.MAX_SAFE_INTEGER', () => {
  const base = analyzeOrders(header + 'a,Paid,0.10\nb,Paid,0.20\nc,Paid,999999999999999999.99');
  assert.equal(units(base.net), '1000000000000000000.29');
  for (const n of ['', '-1', '+4', 'NaN', '1e9', '0.001', '1 ', ' 1', '"1\n"', '1.0x', '1000000000000000000'])
    assert.throws(() => analyzeOrders(header + 'a,Paid,' + n), /invalid total/);
  assert.equal(analyzeOrders(header + 'a,Paid,2.5\na,Paid,2.50').state, 'ready');
});

test('quoted fields, BOM, blank physical lines, multiline references, and malformed input', () => {
  const input = '\uFEFF' + header.trimEnd() + '\r\n\r\n"A, ""x""\r\ny",Paid,12.50\r\nB,Paid,1';
  const base = analyzeOrders(input);
  assert.equal(base.chosen[0].id, 'A, "x"\r\ny');
  assert.deepEqual(base.chosen.map(r => [r.firstLine, r.lastLine]), [[3, 4], [5, 5]]);
  assert.match(ordersMarkdown(base), /orders\.csv#L3-L4/);
  assert.equal(analyzeOrders(cleanOrdersCsv(base)).net, base.net);
  for (const s of ['', 'Order,Total,Status', header + 'a,Paid', header + 'a,Paid,1,2', header + ',Paid,1',
    header + 'a,,1', header + 'a,"Paid,1', header + 'x"y,Paid,1', header + '"a"x,Paid,1', header + 'a\0,Paid,1'])
    assert.throws(() => analyzeOrders(s));
  assert.throws(() => analyzeOrders('x'.repeat(2_000_001)), /exceeds/);
  assert.throws(() => analyzeOrders(header + 'a,Paid,1\n'.repeat(20_001)), /exceeds/);
});

test('formula-safe CSV output preserves CSV structure and keeps untrusted Markdown inert', () => {
  const attacks = ['=1+1', '+4', '-1', '@SUM(A1)', '  =1', '\ttext', '\rX', '\uFEFF@x', '＝4', '＝A1,2"3', '\u0001@x'];
  for (const text of attacks) {
    const [row] = readOrdersCsv(spreadsheetCell(text) + ',Paid,4');
    assert.equal(row.fields[0], "'" + text);
    assert.equal(row.fields.length, 3);
  }
  const base = analyzeOrders(header + '"=1,2",Paid,3\n"[go](file:x)|<img>",Paid,1');
  assert.equal(readOrdersCsv(cleanOrdersCsv(base))[1].fields[0], "'=1,2");
  assert.doesNotMatch(ordersMarkdown(base), /<img>|\(file:x\)/);
  assert.equal(spreadsheetCell('A-102'), 'A-102');
});
