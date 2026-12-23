import { readOrdersCsv, spreadsheetCell } from './csv.ts';

export interface OrderRow {
  readonly id: string;
  readonly status: string;
  readonly hundredths: bigint; // Exact decimal units; no currency is assumed or converted.
  readonly firstLine: number;
  readonly lastLine: number;
}
interface Group {
  readonly id: string;
  readonly rows: readonly OrderRow[];
}
interface Snapshot {
  readonly groups: readonly Group[];
  readonly unpaid: readonly OrderRow[];
  readonly unpaidTotal: bigint;
  readonly gross: bigint;
}
export interface PendingAnalysis extends Snapshot {
  readonly state: 'needs-rule';
  readonly conflicts: readonly Group[];
}
export interface ReadyAnalysis extends Snapshot {
  readonly state: 'ready';
  readonly chosen: readonly OrderRow[]; // One per group in order of its first paid appearance.
  readonly net: bigint;
  readonly removed: bigint;
}
export type Analysis = ReadyAnalysis | PendingAnalysis;

export function units(n: bigint): string {
  const fraction = n % 100n;
  return String(n / 100n) + (fraction === 0n ? '' : '.' + String(fraction).padStart(2, '0'));
}

function sum(rows: readonly OrderRow[]): bigint {
  return rows.reduce((n, r) => n + r.hundredths, 0n);
}

function ready(snapshot: Snapshot, chosen: readonly OrderRow[]): ReadyAnalysis {
  const { groups, unpaid, unpaidTotal, gross } = snapshot;
  const net = sum(chosen);
  return { state: 'ready', groups, unpaid, unpaidTotal, gross, chosen, net, removed: gross - net };
}

/** Analyse an already authorised text snapshot. No file paths, IO, network or side effects. */
export function analyzeOrders(csv: string): Analysis {
  const [header, ...records] = readOrdersCsv(csv);
  if (!header || header.fields.length !== 3 || !['Order', 'Status', 'Total'].every((s, i) => s === header.fields[i]))
    throw new Error('Expected header Order,Status,Total');
  const paid = new Map<string, OrderRow[]>(), unpaid: OrderRow[] = [];
  let gross = 0n;
  for (const { fields, firstLine, lastLine } of records) {
    const [id, status, total] = fields;
    if (fields.length !== 3 || !id.trim() || !status.trim())
      throw new Error('CSV line ' + firstLine + ': expected Order,Status,Total and non-empty order/status');
    if (!/^\d{1,18}(?:\.\d{1,2})?$/u.test(total) || total.trim() !== total)
      throw new Error('CSV line ' + firstLine + ', order ' + JSON.stringify(id) + ': invalid total ' + JSON.stringify(total));
    const [integer, frac = ''] = total.split('.');
    const hundredths = BigInt(integer) * 100n + BigInt(frac.padEnd(2, '0'));
    const row = { id, status, hundredths, firstLine, lastLine };
    if (status !== 'Paid') { unpaid.push(row); continue; }
    gross += hundredths;
    const rows = paid.get(id);
    if (rows) rows.push(row);
    else paid.set(id, [row]);
  }
  const groups = Array.from(paid, ([id, rows]) => ({ id, rows }));
  const conflicts = groups.filter(g => g.rows.some(r => r.hundredths !== g.rows[0].hundredths));
  const snapshot = { groups, unpaid, unpaidTotal: sum(unpaid), gross };
  return conflicts.length ? { state: 'needs-rule', ...snapshot, conflicts } : ready(snapshot, groups.map(g => g.rows[0]));
}

/** The owner must choose one cited physical source row per conflicting ID in this snapshot. */
export function resolveOrderConflicts(pending: PendingAnalysis, keepLines: ReadonlyMap<string, number>): ReadyAnalysis {
  const choices = new Map<string, OrderRow>();
  if (pending.state !== 'needs-rule' || keepLines.size !== pending.conflicts.length)
    throw new Error('Choose exactly one source row per conflicting order');
  for (const { id, rows } of pending.conflicts) {
    const chosen = rows.find(r => r.firstLine === keepLines.get(id));
    if (!chosen) throw new Error('Missing or stale source row for ' + JSON.stringify(id));
    choices.set(id, chosen);
  }
  return ready(pending, pending.groups.map(g => choices.get(g.id) ?? g.rows[0]));
}

export function cleanOrdersCsv(result: ReadyAnalysis): string {
  if (result.state !== 'ready') throw new Error('Cannot export: conflicting orders need a rule');
  return ['Order,Status,Total', ...result.chosen.map(r =>
    [r.id, r.status, units(r.hundredths)].map(spreadsheetCell).join(','))].join('\r\n') + '\r\n';
}

// Numeric references keep imported labels inert inside Markdown tables and links.
function label(s: string): string {
  return s.replace(/[^\p{L}\p{N} -]/gu, c => '&#' + c.codePointAt(0) + ';');
}
function reference(r: OrderRow): string {
  return '[стр. ' + r.firstLine + (r.lastLine === r.firstLine ? '' : '–' + r.lastLine) +
    '](orders.csv#L' + r.firstLine + (r.lastLine === r.firstLine ? '' : '-L' + r.lastLine) + ')';
}

export function ordersMarkdown(result: Analysis): string {
  const out = ['# Сверка оплаченных заказов', '', 'Источник: [orders.csv](orders.csv). Строки физические; валюта не задана.',
    '', 'Оплаченные строки до сверки: **' + units(result.gross) + '**.'];
  if (result.state === 'ready') out.push('Снято при сверке: **' + units(result.removed) + '**.',
    'Уникальных оплаченных заказов: ' + result.chosen.length + '. Итог: **' + units(result.net) + '**.');
  else out.push('**Нужно решение владельца.** Выберите строку для каждого спорного ID. Итог и очищенный CSV недоступны.');
  out.push('', '| ID | Число оплаченных строк | Сумма и источник каждой строки | Принято |',
    '| --- | ---: | --- | --- |');
  const conflicts = new Set(result.state === 'needs-rule' ? result.conflicts.map(g => g.id) : []);
  result.groups.forEach((g, i) => {
    const row = result.state === 'ready' ? result.chosen[i] : g.rows[0];
    out.push('| ' + label(g.id) + ' | ' + g.rows.length + ' | ' +
      g.rows.map(r => units(r.hundredths) + ' ' + reference(r)).join('; ') +
      ' | ' + (conflicts.has(g.id) ? 'Требуется выбор' : units(row.hundredths) + ' ' + reference(row)) + ' |');
  });
  out.push('', 'Прочие статусы (не включены): ' + result.unpaid.length + ' строк, сумма ' + units(result.unpaidTotal) + '.');
  for (const r of result.unpaid) out.push('- ' + label(r.id) + ', ' + label(r.status) + ': ' + units(r.hundredths) + ', ' + reference(r));
  return out.join('\n') + '\n';
}
