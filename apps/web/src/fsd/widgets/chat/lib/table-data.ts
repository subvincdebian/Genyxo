// Tables in answers: reading numbers the way people write them, sorting,
// CSV, and deciding how a table's data is best drawn as a chart.

export type Cell = { html: string; text: string };
export type Align = "left" | "right" | "center" | null;
export type TableData = { head: Cell[]; rows: Cell[][]; align: Align[] };

const MULTIPLIERS: Record<string, number> = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, b: 1e9, B: 1e9, bn: 1e9, mn: 1e6, "тыс": 1e3, "тис": 1e3, "млн": 1e6, "млрд": 1e9 };

/**
 * A number as written in a cell: "1,234.5", "1 234,5", "−12%", "$3.2k",
 * "(150)" for a negative amount, "45 kg". NaN when the cell is not a number.
 */
export function parseNumber(raw: string): number {
  const trimmed = raw.trim();
  // Spaces inside a number only group thousands ("100 000"); "Q1 2025" is not 12025.
  const spaced = /\d[\d\s]*\d/.exec(trimmed);
  if (spaced && /\s/.test(spaced[0]) && !/^\d{1,3}(\s\d{3})+$/.test(spaced[0])) return NaN;
  let text = trimmed.replace(/\s/g, "").replace(/[\u2212\u2013]/g, "-");
  if (!text || text.length > 40) return NaN;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  // A sign, and a currency symbol or code, before the number.
  const lead = /^([+-]?)(?:[$\u20ac\u00a3\u00a5\u20bd\u20b4\u20b9\u20a9\u00a2\u20ba\u20aa\u20a6\u0e3f]|[A-Z]{3}|[A-Z]{2}\$)?([+-]?)(?=[\d.])/.exec(text);
  if (!lead) return NaN;
  if (lead[1] === "-" || lead[2] === "-") negative = !negative;
  text = text.slice(lead[0].length);
  const match = /^(\d[\d.,']*)(\D{0,4})$/.exec(text);
  if (!match) return NaN;
  let digits = match[1].replace(/'/g, "");
  const unit = match[2];
  const commas = (digits.match(/,/g) || []).length;
  const dots = (digits.match(/\./g) || []).length;
  if (commas && dots) {
    // Whichever comes last is the decimal separator.
    digits = digits.lastIndexOf(",") > digits.lastIndexOf(".") ? digits.replace(/\./g, "").replace(",", ".") : digits.replace(/,/g, "");
  } else if (commas) {
    digits = /^\d{1,3}(,\d{3})+$/.test(digits) ? digits.replace(/,/g, "") : commas === 1 ? digits.replace(",", ".") : "";
  } else if (dots > 1) {
    digits = /^\d{1,3}(\.\d{3})+$/.test(digits) ? digits.replace(/\./g, "") : "";
  }
  if (!digits || !/^\d+(\.\d+)?$/.test(digits.replace(/\.$/, ""))) return NaN;
  let value = Number.parseFloat(digits);
  if (unit && MULTIPLIERS[unit]) value *= MULTIPLIERS[unit];
  return negative ? -value : value;
}

/** Whether most filled cells of a column are numbers. */
export function isNumericColumn(rows: Cell[][], column: number) {
  let filled = 0;
  let numbers = 0;
  for (const row of rows) {
    const text = row[column]?.text.trim() || "";
    if (!text || text === "—" || text === "-" || /^n\/?a$/i.test(text)) continue;
    filled++;
    if (Number.isFinite(parseNumber(text))) numbers++;
  }
  return filled > 0 && numbers / filled >= 0.8;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const dateValue = (text: string) => (/\d/.test(text) && /[-/.:\s]|[a-z]{3}/i.test(text) ? Date.parse(text) : NaN);

/** Rows sorted by a column; numbers by value, dates by time, text as people read it. Empty cells last. */
export function sortRows(rows: Cell[][], column: number, direction: "ascending" | "descending") {
  const numeric = isNumericColumn(rows, column);
  const dates = !numeric && rows.every((row) => !row[column]?.text.trim() || Number.isFinite(dateValue(row[column].text.trim())));
  const sign = direction === "ascending" ? 1 : -1;
  const key = (row: Cell[]) => {
    const text = row[column]?.text.trim() || "";
    if (numeric) return parseNumber(text);
    if (dates) return dateValue(text);
    return text;
  };
  return rows
    .map((row, index) => ({ row, index, key: key(row) }))
    .sort((a, b) => {
      const emptyA = a.key === "" || (typeof a.key === "number" && !Number.isFinite(a.key));
      const emptyB = b.key === "" || (typeof b.key === "number" && !Number.isFinite(b.key));
      if (emptyA !== emptyB) return emptyA ? 1 : -1;
      if (emptyA) return a.index - b.index;
      const order = typeof a.key === "number" && typeof b.key === "number" ? a.key - b.key : collator.compare(String(a.key), String(b.key));
      return order * sign || a.index - b.index;
    })
    .map((item) => item.row);
}

/** One CSV field (RFC 4180). Text a spreadsheet would run as a formula is kept as text. */
function csvField(value: string) {
  let text = value.replace(/\r\n?/g, "\n");
  if (/^[=+\-@\t]/.test(text) && !Number.isFinite(parseNumber(text))) text = `'${text}`;
  return /[",\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(table: Pick<TableData, "head" | "rows">) {
  return [table.head, ...table.rows].map((row) => row.map((cell) => csvField(cell.text.trim())).join(",")).join("\r\n");
}

/** A CSV or TSV block as a table; null when its rows do not line up. */
export function readCsv(source: string, given?: string): TableData | null {
  const first = source.trimStart().split("\n", 1)[0];
  const separator = given ?? [",", ";", "\t"].reduce((best, item) => (first.split(item).length > first.split(best).length ? item : best));
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    const row = rows[rows.length - 1];
    if (quoted) {
      if (character !== '"') row[row.length - 1] += character;
      else if (source[index + 1] === '"') row[row.length - 1] += source[index++];
      else quoted = false;
    } else if (character === '"' && !row[row.length - 1]) quoted = true;
    else if (character === separator) row.push("");
    else if (character === "\n") rows.push([""]);
    else if (character !== "\r") row[row.length - 1] += character;
  }
  const filled = rows.filter((row) => row.some((value) => value.trim()));
  const width = filled[0]?.length ?? 0;
  if (quoted || width < 2 || filled.length < 2 || filled.some((row) => row.length !== width)) return null;
  const cell = (value: string): Cell => {
    const text = value.trim();
    return { text, html: text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") };
  };
  const [head, ...body] = filled.map((row) => row.map(cell));
  return { head, rows: body, align: head.map((_, column) => (isNumericColumn(body, column) ? "right" : null)) };
}

export type ChartKind = "bar" | "line" | "pie";
export type ChartPlan = {
  labelColumn: number | null;
  series: number[];
  kinds: ChartKind[];
  kind: ChartKind;
  /** Series shown first: one when their sizes are too far apart to share an axis. */
  visible: number[];
};

const TEMPORAL =
  /^(\d{4}([-/.]\d{1,2}([-/.]\d{1,2})?)?|q[1-4]\s*\d{2,4}|\d{2,4}\s*q[1-4]|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(\s+\d{2,4})?|(янв|фев|мар|апр|ма[йя]|июн|июл|авг|сен|окт|ноя|дек)[а-я]*\.?(\s+\d{2,4})?|(січ|лют|бер|кві|тра|чер|лип|сер|вер|жов|лис|гру)[а-яії]*\.?(\s+\d{2,4})?)$/i;
const isYearColumn = (rows: Cell[][], column: number) =>
  rows.every((row) => /^(1[5-9]|2[01])\d{2}$/.test(row[column]?.text.trim() || ""));

/** How a table can be drawn: which column names the points and which columns are plotted. Null when there is nothing to plot. */
export function planChart(table: TableData): ChartPlan | null {
  const { head, rows } = table;
  if (rows.length < 2 || head.length < 2) return null;
  const numeric = head.map((_, column) => isNumericColumn(rows, column));
  let labelColumn: number | null = numeric.findIndex((isNumber) => !isNumber);
  if (labelColumn < 0) labelColumn = isYearColumn(rows, 0) ? 0 : null;
  const series = head.map((_, column) => column).filter((column) => numeric[column] && column !== labelColumn).slice(0, 8);
  if (!series.length) return null;
  const temporal = labelColumn !== null && rows.length >= 3 && rows.every((row) => TEMPORAL.test(row[labelColumn!]?.text.trim() || ""));
  const values = (column: number) => rows.map((row) => parseNumber(row[column]?.text || "")).filter(Number.isFinite);
  const pieable = series.length === 1 && rows.length <= 8 && values(series[0]).every((value) => value > 0);
  const kinds: ChartKind[] = temporal ? ["line", "bar"] : ["bar", "line"];
  if (pieable && !temporal) kinds.push("pie");
  // One axis for all (never two): series far larger or smaller than the first
  // would flatten the others, so they start hidden, a tap away in the legend.
  const peaks = series.map((column) => Math.max(...values(column).map(Math.abs), 0));
  const near = (peak: number) => peak > 0 && peaks[0] > 0 && Math.max(peak, peaks[0]) / Math.min(peak, peaks[0]) <= 20;
  const visible = series.filter((_, index) => index === 0 || near(peaks[index])).slice(0, 4);
  return { labelColumn, series, kinds, kind: kinds[0], visible };
}

/** Round axis steps (1, 2, 2.5, 5 × 10ⁿ) covering the values, always including zero. */
export function niceTicks(min: number, max: number, count = 5) {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  if (low === high) return [0, 1];
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= raw) || raw;
  const ticks: number[] = [];
  for (let tick = Math.floor(low / step) * step; tick <= high + step * 1e-9; tick += step) ticks.push(Number(tick.toPrecision(12)));
  if (ticks[ticks.length - 1] < high) ticks.push(Number((ticks[ticks.length - 1] + step).toPrecision(12)));
  return ticks;
}
