import {
  cellName,
  cellSpot,
  dateSerial,
  MAX_COLUMNS,
  MAX_ROWS,
  readCell,
  renameInFormula,
  resizeFormula,
  serialDate,
  SheetCalc,
  SheetFault,
  shiftFormula,
  showCell,
  type Book,
  type CellBox,
  type CellFormat,
  type CellSpot,
  type CellStyle,
  type Sheet,
} from "@genyxo/contracts/sheet-core";

export type Selection = Readonly<{ at: CellSpot; to: CellSpot }>;
export type SheetAxis = "row" | "column";
export type Clip = Readonly<{
  text: string;
  cells: readonly (readonly string[])[];
  styles: ReadonlyMap<string, CellStyle>;
  box: CellBox;
  sheet: string;
  cut: boolean;
}>;

export const boxOf = ({ at, to }: Selection): CellBox => ({
  from: {
    row: Math.min(at.row, to.row),
    column: Math.min(at.column, to.column),
  },
  to: { row: Math.max(at.row, to.row), column: Math.max(at.column, to.column) },
});
export const select = (at: CellSpot, to: CellSpot = at): Selection => ({
  at,
  to,
});
export const inBox = ({ from, to }: CellBox, row: number, column: number) =>
  row >= from.row &&
  row <= to.row &&
  column >= from.column &&
  column <= to.column;
export const boxName = ({ from, to }: CellBox) => {
  const first = cellName(from.row, from.column);
  const last = cellName(to.row, to.column);
  return first === last ? first : `${first}:${last}`;
};
export const widthOf = (sheet: Sheet) =>
  sheet.rows.reduce((most, row) => Math.max(most, row.length), 0);
export const rawOf = (sheet: Sheet, row: number, column: number) =>
  sheet.rows[row]?.[column] ?? "";

const replaced = (book: Book, at: number, sheet: Sheet): Book =>
  book.map((page, index) => (index === at ? sheet : page));

export type Write = Readonly<{ row: number; column: number; value: string }>;
export function writeCells(
  book: Book,
  at: number,
  writes: readonly Write[],
): Book {
  const rows = book[at].rows.map((row) => [...row]);
  for (const { row, column, value } of writes) {
    if (row >= MAX_ROWS || column >= MAX_COLUMNS) continue;
    if (!value && !rows[row]?.[column]) continue;
    while (rows.length <= row) rows.push([]);
    const line = rows[row];
    while (line.length <= column) line.push("");
    line[column] = value;
  }
  for (const line of rows)
    while (line.length && !line[line.length - 1]) line.pop();
  while (rows.length && !rows[rows.length - 1].length) rows.pop();
  return replaced(book, at, { ...book[at], rows });
}

export function eachCell(
  { from, to }: CellBox,
  visit: (row: number, column: number) => void,
) {
  for (let row = from.row; row <= to.row; row += 1)
    for (let column = from.column; column <= to.column; column += 1)
      visit(row, column);
}

export function clampBox(sheet: Sheet, { from, to }: CellBox): CellBox {
  return {
    from,
    to: {
      row: Math.max(from.row, Math.min(to.row, sheet.rows.length - 1)),
      column: Math.max(from.column, Math.min(to.column, widthOf(sheet) - 1)),
    },
  };
}

export function clearBox(book: Book, at: number, box: CellBox): Book {
  const writes: Write[] = [];
  eachCell(clampBox(book[at], box), (row, column) =>
    writes.push({ row, column, value: "" }),
  );
  return writeCells(book, at, writes);
}

export function styleBox(
  book: Book,
  at: number,
  box: CellBox,
  patch: CellStyle | null,
): Book {
  const sheet = book[at];
  const styles = new Map(sheet.styles);
  const wide = {
    from: box.from,
    to: {
      row: Math.min(
        box.to.row,
        Math.max(sheet.rows.length - 1, box.from.row, 0) + 40,
      ),
      column: Math.min(
        box.to.column,
        Math.max(widthOf(sheet) - 1, box.from.column, 0) + 10,
      ),
    },
  };
  eachCell(wide, (row, column) => {
    const key = cellName(row, column);
    const merged = patch ? { ...styles.get(key), ...patch } : {};
    const kept = Object.fromEntries(
      Object.entries(merged).filter(
        ([, value]) => value !== undefined && value !== false,
      ),
    );
    if (Object.keys(kept).length) styles.set(key, kept);
    else styles.delete(key);
  });
  return replaced(book, at, { ...sheet, styles });
}

export function resizeAxis(
  book: Book,
  at: number,
  axis: SheetAxis,
  index: number,
  count: number,
): Book {
  const target = book[at];
  const move = (value: number) =>
    value < index
      ? value
      : count > 0
        ? value + count
        : value >= index - count
          ? value + count
          : null;
  const rows = target.rows.map((row) => [...row]);
  const blank = (size: number) => Array.from({ length: size }, () => "");
  if (axis === "row") {
    if (count < 0) rows.splice(index, -count);
    else if (index < rows.length)
      rows.splice(index, 0, ...Array.from({ length: count }, () => []));
  } else
    for (const row of rows) {
      if (count < 0) row.splice(index, -count);
      else if (index < row.length) row.splice(index, 0, ...blank(count));
      while (row.length && !row[row.length - 1]) row.pop();
    }
  while (rows.length && !rows[rows.length - 1].length) rows.pop();
  const styles = new Map<string, CellStyle>();
  for (const [name, style] of target.styles) {
    const spot = cellSpot(name);
    const next = spot && move(spot[axis]);
    if (spot && next !== null)
      styles.set(
        axis === "row" ? cellName(next, spot.column) : cellName(spot.row, next),
        style,
      );
  }
  const widths = new Map<number, number>();
  for (const [column, size] of target.widths) {
    const next = axis === "column" ? move(column) : column;
    if (next !== null) widths.set(next, size);
  }
  const freeze =
    axis === "row" && index < target.freeze
      ? Math.max(
          0,
          count > 0
            ? target.freeze + count
            : Math.max(index, target.freeze + count),
        )
      : target.freeze;
  return replaced(book, at, { ...target, rows, styles, widths, freeze }).map(
    (sheet, own) => ({
      ...sheet,
      rows: sheet.rows.map((row) =>
        row.map((value) =>
          resizeFormula(value, own === at, target.name, axis, index, count),
        ),
      ),
    }),
  );
}

const rank = (value: ReturnType<SheetCalc["cell"]>["value"]) =>
  value === null
    ? 4
    : value instanceof SheetFault
      ? 3
      : typeof value === "boolean"
        ? 2
        : typeof value === "string"
          ? 1
          : 0;

export function sortRows(
  book: Book,
  at: number,
  column: number,
  down: boolean,
  locale: string,
): Book {
  const sheet = book[at];
  const calc = new SheetCalc(book);
  const start = sheet.freeze || (looksLikeHead(sheet) ? 1 : 0);
  let end = sheet.rows.length;
  while (end > start + 1 && isTotal(sheet, end - 1, start)) end -= 1;
  const compare = new Intl.Collator(locale, { numeric: true }).compare;
  const order = Array.from({ length: end - start }, (_, index) => {
    const row = start + index;
    return { row, value: calc.cell(at, row, column).value };
  }).sort((a, b) => {
    const [first, second] = [rank(a.value), rank(b.value)];
    if (first === 4 || second === 4 || first !== second) return first - second;
    const way =
      typeof a.value === "number" && typeof b.value === "number"
        ? a.value - b.value
        : compare(String(a.value), String(b.value));
    return down ? -way : way;
  });
  const rows = sheet.rows.map((row) => [...row]);
  const styles = new Map(sheet.styles);
  for (const name of sheet.styles.keys()) {
    const spot = cellSpot(name);
    if (spot && spot.row >= start && spot.row < end) styles.delete(name);
  }
  const places = new Map(order.map(({ row }, index) => [row, start + index]));
  order.forEach(({ row }, index) => {
    rows[start + index] = sheet.rows[row].map((value) =>
      shiftFormula(value, start + index - row, 0),
    );
  });
  for (const [name, style] of sheet.styles) {
    const spot = cellSpot(name);
    const next = spot && places.get(spot.row);
    if (spot && next !== undefined && next !== null)
      styles.set(cellName(next, spot.column), style);
  }
  return replaced(book, at, { ...sheet, rows, styles });
}

export function looksLikeHead(sheet: Sheet) {
  const [first, second] = sheet.rows;
  return Boolean(
    first?.length &&
    second?.length &&
    first.every(
      (value) =>
        !value.startsWith("=") && typeof readCell(value).value !== "number",
    ) &&
    second.some(
      (value) =>
        value.startsWith("=") || typeof readCell(value).value === "number",
    ),
  );
}

const isTotal = (sheet: Sheet, row: number, start: number) =>
  sheet.rows[row].some((value) => {
    const match =
      /^=\s*(?:SUM|AVERAGE|COUNTA?|MIN|MAX)\(\$?[A-Z]+\$?(\d+):\$?[A-Z]+\$?(\d+)\)$/i.exec(
        value,
      );
    return (
      match !== null &&
      Number(match[1]) - 1 <= start + 1 &&
      Number(match[2]) - 1 >= start &&
      Number(match[2]) - 1 < row
    );
  });

export function copyBox(
  book: Book,
  at: number,
  picked: CellBox,
  locale: string,
  cut: boolean,
): Clip {
  const sheet = book[at];
  const box = clampBox(sheet, picked);
  const calc = new SheetCalc(book);
  const cells: string[][] = [];
  const shown: string[][] = [];
  const styles = new Map<string, CellStyle>();
  eachCell(box, (row, column) => {
    const line = row - box.from.row;
    const style = sheet.styles.get(cellName(row, column));
    (cells[line] ??= []).push(rawOf(sheet, row, column));
    (shown[line] ??= []).push(
      showCell(calc.cell(at, row, column), style, locale),
    );
    if (style) styles.set(cellName(line, column - box.from.column), style);
  });
  const quote = (value: string) =>
    /[\t\n"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  return {
    text: shown.map((row) => row.map(quote).join("\t")).join("\n"),
    cells,
    styles,
    box,
    sheet: sheet.name,
    cut,
  };
}

export function readTable(text: string): string[][] {
  const rows: string[][] = [[]];
  const source = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  let at = 0;
  while (at <= source.length) {
    let value = "";
    if (source[at] === '"' && /"(?:\t|\n|$)/.test(source.slice(at + 1))) {
      at += 1;
      while (at < source.length) {
        if (source[at] !== '"') value += source[at];
        else if (source[at + 1] === '"') {
          value += '"';
          at += 1;
        } else break;
        at += 1;
      }
      at += 1;
    } else
      while (at < source.length && !/[\t\n]/.test(source[at])) {
        value += source[at];
        at += 1;
      }
    rows[rows.length - 1].push(value);
    if (at >= source.length) break;
    if (source[at] === "\n") rows.push([]);
    at += 1;
  }
  return rows;
}

export function pasteTable(
  book: Book,
  at: number,
  selection: Selection,
  text: string,
  clip: Clip | null,
  locale: string,
): Readonly<{ book: Book; selection: Selection }> {
  const own = clip && clip.text === text.replace(/\r\n?/g, "\n") ? clip : null;
  const table = own ? own.cells : readTable(text);
  const box = boxOf(selection);
  const tall = table.length;
  const wide = Math.max(1, ...table.map((row) => row.length));
  const repeat = (size: number, step: number) =>
    own?.cut || size % step ? step : size;
  const height = repeat(box.to.row - box.from.row + 1, tall);
  const width = repeat(box.to.column - box.from.column + 1, wide);
  let next = book;
  if (own?.cut) {
    const source = next.findIndex((sheet) => sheet.name === own.sheet);
    if (source >= 0) {
      next = clearBox(next, source, own.box);
      next = styleBox(next, source, own.box, null);
    }
  }
  const writes: Write[] = [];
  const styled: [CellSpot, CellStyle][] = [];
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const row = box.from.row + y;
      const column = box.from.column + x;
      const value = table[y % tall][x % wide] ?? "";
      if (!own) {
        const typed = readTyped(value, locale);
        writes.push({ row, column, value: typed.value });
        if (typed.format)
          styled.push([{ row, column }, { format: typed.format }]);
        continue;
      }
      writes.push({
        row,
        column,
        value: own.cut
          ? value
          : shiftFormula(
              value,
              row - own.box.from.row - (y % tall),
              column - own.box.from.column - (x % wide),
            ),
      });
      const style = own.styles.get(cellName(y % tall, x % wide));
      if (style) styled.push([{ row, column }, style]);
    }
  next = writeCells(next, at, writes);
  for (const [spot, style] of styled)
    next = styleBox(next, at, { from: spot, to: spot }, style);
  return {
    book: next,
    selection: select(box.from, {
      row: box.from.row + height - 1,
      column: box.from.column + width - 1,
    }),
  };
}

export function fillFrom(
  book: Book,
  at: number,
  source: CellBox,
  target: CellBox,
): Book {
  const sheet = book[at];
  const down =
    target.to.row > source.to.row || target.from.row < source.from.row;
  const tall = source.to.row - source.from.row + 1;
  const wide = source.to.column - source.from.column + 1;
  const writes: Write[] = [];
  let next = book;
  const series = (line: readonly string[]) => {
    const read = line.map((value) => readCell(value));
    const numbers = read.map(({ value }) =>
      typeof value === "number" ? value : null,
    );
    const date = read.every(({ hint }) => hint === "date");
    if (numbers.some((value) => value === null) || (line.length < 2 && !date))
      return null;
    const step = line.length < 2 ? 1 : (numbers[1] ?? 0) - (numbers[0] ?? 0);
    const even = numbers.every(
      (value, index) =>
        Math.abs((value ?? 0) - (numbers[0] ?? 0) - step * index) < 1e-9,
    );
    return even
      ? (index: number) => {
          const value = Number(
            ((numbers[0] ?? 0) + step * index).toPrecision(12),
          );
          return date
            ? serialDate(value).toISOString().slice(0, 10)
            : String(value);
        }
      : null;
  };
  const lines = new Map<number, ReturnType<typeof series>>();
  const lineOf = (row: number, column: number) => {
    const key = down ? column : row;
    if (!lines.has(key))
      lines.set(
        key,
        series(
          Array.from({ length: down ? tall : wide }, (_, index) =>
            down
              ? rawOf(sheet, source.from.row + index, key)
              : rawOf(sheet, key, source.from.column + index),
          ),
        ),
      );
    return lines.get(key);
  };
  const wrap = (value: number, size: number) => ((value % size) + size) % size;
  eachCell(target, (row, column) => {
    if (inBox(source, row, column)) return;
    const y = row - source.from.row;
    const x = column - source.from.column;
    const from = {
      row: source.from.row + wrap(y, tall),
      column: source.from.column + wrap(x, wide),
    };
    const next = lineOf(row, column);
    writes.push({
      row,
      column,
      value: next
        ? next(down ? y : x)
        : shiftFormula(
            rawOf(sheet, from.row, from.column),
            row - from.row,
            column - from.column,
          ),
    });
  });
  next = writeCells(next, at, writes);
  eachCell(target, (row, column) => {
    if (inBox(source, row, column)) return;
    const style = sheet.styles.get(
      cellName(
        source.from.row + wrap(row - source.from.row, tall),
        source.from.column + wrap(column - source.from.column, wide),
      ),
    );
    if (style)
      next = styleBox(
        next,
        at,
        { from: { row, column }, to: { row, column } },
        style,
      );
  });
  return next;
}

const commaDecimal = (locale: string) =>
  (1.5).toLocaleString(locale).includes(",");
const signs: readonly (readonly [RegExp, CellFormat])[] = [
  [/₴|\s*грн\.?$/i, "uah"],
  [/\$/, "usd"],
  [/€/, "eur"],
  [/£/, "gbp"],
];

export function readTyped(
  text: string,
  locale: string,
): Readonly<{ value: string; format?: CellFormat }> {
  if (text.startsWith("=") || text.startsWith("'") || text.includes("\n"))
    return { value: text };
  let rest = text.trim();
  if (!/\d/.test(rest)) return { value: text };
  const sign = signs.find(([pattern]) => pattern.test(rest));
  if (sign) rest = rest.replace(sign[0], "").trim();
  const percent = rest.endsWith("%") ? "%" : "";
  rest = rest.replace(/\s?%$/, "");
  const date = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(rest);
  if (date && !sign) {
    const [first, second, year] = date.slice(1).map(Number);
    const [day, month] =
      locale === "en-US" && rest.includes("/")
        ? [second, first]
        : [first, second];
    const back = serialDate(dateSerial(year, month, day));
    if (back.getUTCDate() === day && back.getUTCMonth() === month - 1)
      return { value: back.toISOString().slice(0, 10) };
  }
  const comma = commaDecimal(locale);
  const plain = comma
    ? /^[-+−]?\d{1,3}(?:[ .\u00a0\u202f]\d{3})+(?:,\d+)?$|^[-+−]?\d+,\d+$/
    : /^[-+−]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
  if (plain.test(rest))
    rest = comma
      ? rest.replace(/[ .\u00a0\u202f]/g, "").replace(",", ".")
      : rest.replaceAll(",", "");
  rest = rest.replace("−", "-");
  const number =
    typeof readCell(rest).value === "number" && !/-\d\d-/.test(rest);
  if (!number) return { value: text };
  return sign
    ? { value: rest, format: sign[1] }
    : { value: `${rest}${percent}` };
}

export function editText(raw: string, locale: string): string {
  return /^-?\d+\.\d+%?$/.test(raw) && commaDecimal(locale)
    ? raw.replace(".", ",")
    : raw;
}

export const freeName = (book: Book, wanted: string, own = -1) => {
  const base =
    wanted
      .replace(/[[\]:*?/\\\n]/g, " ")
      .trim()
      .slice(0, 31) || "Sheet";
  const used = new Set(
    book.flatMap((sheet, index) =>
      index === own ? [] : [sheet.name.toLowerCase()],
    ),
  );
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base} ${n}`;
  return name;
};

export function renameSheet(book: Book, at: number, wanted: string): Book {
  const old = book[at].name;
  const name = freeName(book, wanted, at);
  return name === old
    ? book
    : book.map((sheet, index) => ({
        ...sheet,
        name: index === at ? name : sheet.name,
        rows: sheet.rows.map((row) =>
          row.map((value) => renameInFormula(value, old, name)),
        ),
      }));
}

export function moveSheet(book: Book, from: number, to: number): Book {
  const next = [...book];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function summary(
  book: Book,
  at: number,
  picked: CellBox,
  visible: (row: number) => boolean = () => true,
) {
  const box = clampBox(book[at], picked);
  const calc = new SheetCalc(book);
  const numbers: number[] = [];
  let count = 0;
  eachCell(box, (row, column) => {
    if (!visible(row)) return;
    const { value } = calc.cell(at, row, column);
    if (value !== null) count += 1;
    if (typeof value === "number") numbers.push(value);
  });
  const sum = numbers.reduce((total, value) => total + value, 0);
  return { count, numbers: numbers.length, sum };
}

export function jump(
  sheet: Sheet,
  { row, column }: CellSpot,
  dy: number,
  dx: number,
): CellSpot {
  const height = Math.max(sheet.rows.length, 1);
  const width = Math.max(widthOf(sheet), 1);
  const filled = (y: number, x: number) => Boolean(rawOf(sheet, y, x));
  const inside = (y: number, x: number) =>
    y >= 0 && x >= 0 && y < height && x < width;
  let [y, x] = [row + dy, column + dx];
  if (!inside(y, x))
    return { row: Math.max(0, Math.min(row, height - 1)), column };
  const run = filled(row, column) && filled(y, x);
  while (
    inside(y + dy, x + dx) &&
    (run ? filled(y + dy, x + dx) : !filled(y, x))
  )
    [y, x] = [y + dy, x + dx];
  return { row: y, column: x };
}
