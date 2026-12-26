export const sheetColors = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "gray",
] as const;
export type SheetColor = (typeof sheetColors)[number];
export const cellFormats = [
  "number",
  "percent",
  "uah",
  "usd",
  "eur",
  "gbp",
  "date",
  "text",
] as const;
export type CellFormat = (typeof cellFormats)[number];
export type CellAlign = "left" | "center" | "right";
export type CellStyle = Readonly<{
  bold?: boolean;
  italic?: boolean;
  align?: CellAlign;
  fill?: SheetColor;
  color?: SheetColor;
  format?: CellFormat;
  digits?: number;
}>;
export type Sheet = Readonly<{
  name: string;
  rows: readonly (readonly string[])[];
  widths: ReadonlyMap<number, number>;
  styles: ReadonlyMap<string, CellStyle>;
  freeze: number;
}>;
export type Book = readonly Sheet[];
export type CellSpot = Readonly<{ row: number; column: number }>;
export type CellBox = Readonly<{ from: CellSpot; to: CellSpot }>;

export const MAX_ROWS = 5_000;
export const MAX_COLUMNS = 200;
export const DEFAULT_WIDTH = 112;

export function columnName(column: number): string {
  let name = "";
  for (let left = column + 1; left > 0; left = Math.floor((left - 1) / 26))
    name = String.fromCharCode(65 + ((left - 1) % 26)) + name;
  return name;
}
export const columnIndex = (name: string) =>
  [...name.toUpperCase()].reduce(
    (sum, letter) => sum * 26 + letter.charCodeAt(0) - 64,
    0,
  ) - 1;
export const cellName = (row: number, column: number) =>
  `${columnName(column)}${row + 1}`;
export function cellSpot(name: string): CellSpot | null {
  const match = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/i.exec(name.trim());
  if (!match || match[2] === "0") return null;
  return { row: Number(match[2]) - 1, column: columnIndex(match[1]) };
}
export function cellBox(name: string): CellBox | null {
  const [first, last = first] = name.split(":");
  const from = cellSpot(first);
  const to = cellSpot(last);
  if (!from || !to) return null;
  return {
    from: {
      row: Math.min(from.row, to.row),
      column: Math.min(from.column, to.column),
    },
    to: {
      row: Math.max(from.row, to.row),
      column: Math.max(from.column, to.column),
    },
  };
}

export const blankSheet = (name: string): Sheet => ({
  name,
  rows: [],
  widths: new Map(),
  styles: new Map(),
  freeze: 0,
});

function readField(source: string, start: number, mark: string) {
  let at = start;
  while (source[at] === " ") at += 1;
  if (source[at] === '"') {
    let value = "";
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
    while (at < source.length && source[at] !== mark && source[at] !== "\n")
      at += 1;
    return { value, at };
  }
  const formula = source[at] === "=";
  const from = at;
  let depth = 0;
  let quoted = "";
  while (at < source.length && source[at] !== "\n") {
    const char = source[at];
    if (formula && quoted) {
      if (char === quoted) quoted = "";
    } else if (formula && (char === '"' || char === "'")) quoted = char;
    else if (formula && char === "(") depth += 1;
    else if (formula && char === ")") depth -= 1;
    else if (char === mark && depth <= 0) break;
    at += 1;
  }
  if (formula && (quoted || depth > 0)) {
    at = from;
    while (at < source.length && source[at] !== "\n" && source[at] !== mark)
      at += 1;
  }
  return { value: source.slice(from, at).trim(), at };
}

function markOf(line: string): string {
  const bare = line.replace(/"(?:[^"]|"")*"/g, "");
  if (bare.includes("\t")) return "\t";
  return !bare.includes(",") && bare.includes(";") && !bare.startsWith("=")
    ? ";"
    : ",";
}

const pick = <T extends string>(list: readonly T[], value: string) =>
  list.find((item) => item === value);

function readStyle(words: readonly string[]): CellStyle {
  let style: CellStyle = {};
  for (const word of words) {
    const [name, value = ""] = word.toLowerCase().split("=");
    if (name === "bold") style = { ...style, bold: true };
    else if (name === "italic") style = { ...style, italic: true };
    else if (name === "align") {
      const align = pick(["left", "center", "right"], value);
      if (align) style = { ...style, align };
    } else if (name === "fill") {
      const fill = pick(sheetColors, value);
      if (fill) style = { ...style, fill };
    } else if (name === "color") {
      const color = pick(sheetColors, value);
      if (color) style = { ...style, color };
    } else if (name === "format") {
      const [kind, digits] = value.split(":");
      const format = pick(cellFormats, kind);
      if (format) style = { ...style, format };
      if (format && /^\d$/.test(digits ?? ""))
        style = { ...style, digits: Number(digits) };
    }
  }
  return style;
}

const styleText = (style: CellStyle) =>
  [
    style.bold && "bold",
    style.italic && "italic",
    style.align && `align=${style.align}`,
    style.fill && `fill=${style.fill}`,
    style.color && `color=${style.color}`,
    style.format &&
      `format=${style.format}${style.digits === undefined ? "" : `:${style.digits}`}`,
  ]
    .filter(Boolean)
    .join(" ");

export function parseBook(source: string, fallback = "Sheet 1"): Book {
  const text = source.replace(/\r\n?/g, "\n");
  const sheets: {
    name: string;
    rows: string[][];
    widths: Map<number, number>;
    styles: Map<string, CellStyle>;
    freeze: number;
    mark: string;
  }[] = [];
  const open = (name: string) => {
    const used = new Set(sheets.map((sheet) => sheet.name.toLowerCase()));
    let unique = name;
    for (let n = 2; used.has(unique.toLowerCase()); n += 1)
      unique = `${name} ${n}`;
    sheets.push({
      name: unique,
      rows: [],
      widths: new Map(),
      styles: new Map(),
      freeze: 0,
      mark: "",
    });
  };
  let at = 0;
  while (at < text.length) {
    const next = text.indexOf("\n", at);
    const end = next < 0 ? text.length : next;
    const line = text.slice(at, end);
    const title = /^#{1,3}\s+(.+?)\s*$/.exec(line);
    if (title) {
      open(title[1].slice(0, 60));
      at = end + 1;
      continue;
    }
    if (/^(?:```|~~~)/.test(line)) {
      at = end + 1;
      continue;
    }
    if (!line.trim() && !sheets.at(-1)?.rows.length) {
      at = end + 1;
      continue;
    }
    if (!sheets.length) open(fallback);
    const sheet = sheets[sheets.length - 1];
    if (line.startsWith("%%")) {
      const [name, ...words] = line.slice(2).trim().split(/\s+/);
      if (name === "freeze")
        sheet.freeze =
          Math.min(20, Math.max(0, Math.trunc(Number(words[0])))) || 0;
      else if (name === "width")
        for (const word of words) {
          const [column, size] = word.split("=");
          if (/^[A-Z]{1,3}$/i.test(column) && Number(size) >= 24)
            sheet.widths.set(columnIndex(column), Math.min(900, Number(size)));
        }
      else if (name === "style") {
        const style = readStyle(words.slice(1));
        for (const part of (words[0] ?? "").split(",")) {
          const box = cellBox(part);
          if (!box) continue;
          const rows = Math.min(box.to.row, MAX_ROWS - 1);
          const columns = Math.min(box.to.column, MAX_COLUMNS - 1);
          for (let row = box.from.row; row <= rows; row += 1)
            for (let column = box.from.column; column <= columns; column += 1) {
              const key = cellName(row, column);
              sheet.styles.set(key, { ...sheet.styles.get(key), ...style });
            }
        }
      }
      at = end + 1;
      continue;
    }
    sheet.mark ||= markOf(line);
    const row: string[] = [];
    for (;;) {
      const field = readField(text, at, sheet.mark);
      if (row.length < MAX_COLUMNS) row.push(field.value);
      at = field.at + 1;
      if (text[field.at] !== sheet.mark) break;
    }
    while (row.length && !row[row.length - 1]) row.pop();
    if (sheet.rows.length < MAX_ROWS) sheet.rows.push(row);
  }
  if (!sheets.length) open(fallback);
  return sheets.map(({ mark: _mark, ...sheet }) => {
    while (sheet.rows.length && !sheet.rows[sheet.rows.length - 1].length)
      sheet.rows.pop();
    return sheet;
  });
}

function writeField(value: string, first: boolean): string {
  if (value.startsWith("=") && !value.includes("\n")) {
    const read = readField(value, 0, ",");
    if (read.at === value.length && read.value === value) return value;
  }
  return /[",\n\t;]|^\s|\s$/.test(value) ||
    (first && /^(?:#|%%|```|~~~)/.test(value))
    ? `"${value.replaceAll('"', '""')}"`
    : value;
}

function styleLines(styles: Sheet["styles"]): string[] {
  const runs: {
    row: number;
    to: number;
    a: number;
    b: number;
    text: string;
  }[] = [];
  const cells = [...styles]
    .map(([name, style]) => ({ ...cellSpot(name), text: styleText(style) }))
    .filter((cell) => cell.text && cell.row !== undefined)
    .map((cell) => ({
      row: cell.row ?? 0,
      column: cell.column ?? 0,
      text: cell.text,
    }))
    .sort((a, b) => a.row - b.row || a.column - b.column);
  for (const { row, column, text } of cells) {
    const last = runs.at(-1);
    if (last && last.row === row && last.b === column - 1 && last.text === text)
      last.b = column;
    else runs.push({ row, to: row, a: column, b: column, text });
  }
  const boxes: typeof runs = [];
  const open = new Map<string, (typeof runs)[number]>();
  for (const run of runs) {
    const key = `${run.a}:${run.b}:${run.text}`;
    const above = open.get(key);
    if (above && above.to === run.row - 1) above.to = run.row;
    else {
      open.set(key, run);
      boxes.push(run);
    }
  }
  return boxes.map(({ row, to, a, b, text }) => {
    const from = cellName(row, a);
    const end = cellName(to, b);
    return `%% style ${from === end ? from : `${from}:${end}`} ${text}`;
  });
}

export function writeBook(book: Book): string {
  return book
    .map((sheet) => {
      const lines = [`## ${sheet.name}`];
      if (sheet.widths.size)
        lines.push(
          `%% width ${[...sheet.widths]
            .sort(([a], [b]) => a - b)
            .map(
              ([column, size]) => `${columnName(column)}=${Math.round(size)}`,
            )
            .join(" ")}`,
        );
      if (sheet.freeze) lines.push(`%% freeze ${sheet.freeze}`);
      lines.push(...styleLines(sheet.styles));
      let started = false;
      const rows = sheet.rows.map((row) => {
        let last = row.length;
        while (last && !row[last - 1]) last -= 1;
        if (!last) return started ? "" : ",";
        started = true;
        return row
          .slice(0, last)
          .map((value, index) => writeField(value, index === 0))
          .join(",");
      });
      while (
        rows.length &&
        (rows[rows.length - 1] === "" || rows[rows.length - 1] === ",")
      )
        rows.pop();
      return [...lines, ...rows].join("\n");
    })
    .join("\n\n");
}

type RefSide = Readonly<{
  column: number;
  row: number | null;
  fixedColumn: boolean;
  fixedRow: boolean;
}>;
export type SheetRef = Readonly<{
  sheet: string | null;
  from: RefSide;
  to: RefSide | null;
}>;
type Token = Readonly<{
  kind: "number" | "text" | "call" | "ref" | "name" | "sign" | "space" | "bad";
  text: string;
  ref?: SheetRef;
}>;

const TOKEN =
  /(\s+)|("(?:[^"]|"")*")|([A-Za-z][A-Za-z\d.]*)(?=\s*\()|((?:(?:'(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(?:\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3})(?![\p{L}\p{N}_]))|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+)|(#[A-Z/\d]+[!?]?)|([\p{L}_][\p{L}\p{N}_.]*)|(<>|<=|>=|[-+*/^&=<>%(),;])|([\s\S])/gu;

function readSide(text: string): RefSide {
  const match = /^(\$?)([A-Za-z]{1,3})(\$?)(\d*)$/.exec(text);
  return {
    column: columnIndex(match?.[2] ?? "A"),
    row: match?.[4] ? Number(match[4]) - 1 : null,
    fixedColumn: match?.[1] === "$",
    fixedRow: match?.[3] === "$",
  };
}

function readRef(text: string): SheetRef {
  const cut = text.lastIndexOf("!");
  const name = cut < 0 ? null : text.slice(0, cut);
  const [from, to] = text.slice(cut + 1).split(":");
  return {
    sheet:
      name === null
        ? null
        : name.startsWith("'")
          ? name.slice(1, -1).replaceAll("''", "'")
          : name,
    from: readSide(from),
    to: to === undefined ? null : readSide(to),
  };
}

export function formulaTokens(formula: string): readonly Token[] {
  const out: Token[] = [];
  for (const match of formula.replace(/^=/, "").matchAll(TOKEN)) {
    const [text, space, quoted, call, ref, number, fault, name, sign] = match;
    if (space) out.push({ kind: "space", text });
    else if (quoted) out.push({ kind: "text", text });
    else if (call) out.push({ kind: "call", text: text.toUpperCase() });
    else if (ref) out.push({ kind: "ref", text, ref: readRef(text) });
    else if (number) out.push({ kind: "number", text });
    else if (fault) out.push({ kind: "bad", text });
    else if (name) out.push({ kind: "name", text });
    else if (sign) out.push({ kind: "sign", text: text === ";" ? "," : text });
    else out.push({ kind: "bad", text });
  }
  return out;
}

const sideText = (side: RefSide) =>
  `${side.fixedColumn ? "$" : ""}${columnName(side.column)}${
    side.row === null ? "" : `${side.fixedRow ? "$" : ""}${side.row + 1}`
  }`;
export const sheetPrefix = (name: string) =>
  /^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) && !cellSpot(name)
    ? `${name}!`
    : `'${name.replaceAll("'", "''")}'!`;
export const refText = (ref: SheetRef) =>
  `${ref.sheet === null ? "" : sheetPrefix(ref.sheet)}${sideText(ref.from)}${
    ref.to ? `:${sideText(ref.to)}` : ""
  }`;

export function mapFormula(
  value: string,
  change: (ref: SheetRef) => SheetRef | null,
): string {
  if (!value.startsWith("=")) return value;
  return `=${formulaTokens(value)
    .map((token) => {
      if (!token.ref) return token.text;
      const next = change(token.ref);
      return next ? refText(next) : "#REF!";
    })
    .join("")}`;
}

export function shiftFormula(value: string, rows: number, columns: number) {
  const move = (side: RefSide): RefSide | null => {
    const column = side.fixedColumn ? side.column : side.column + columns;
    const row = side.row === null || side.fixedRow ? side.row : side.row + rows;
    return column < 0 || (row !== null && row < 0)
      ? null
      : { ...side, column, row };
  };
  return mapFormula(value, (ref) => {
    const from = move(ref.from);
    const to = ref.to && move(ref.to);
    return from && (to || !ref.to) ? { ...ref, from, to } : null;
  });
}

export function resizeFormula(
  value: string,
  own: boolean,
  sheet: string,
  axis: "row" | "column",
  at: number,
  count: number,
): string {
  return mapFormula(value, (ref) => {
    const here =
      ref.sheet === null
        ? own
        : ref.sheet.toLowerCase() === sheet.toLowerCase();
    if (!here) return ref;
    const move = (side: RefSide, last: boolean): RefSide | null => {
      const spot = side[axis];
      if (spot === null || spot < at) return side;
      if (count > 0) return { ...side, [axis]: spot + count };
      const end = at - count;
      if (spot >= end) return { ...side, [axis]: spot + count };
      if (!ref.to) return null;
      return last
        ? at > 0
          ? { ...side, [axis]: at - 1 }
          : null
        : { ...side, [axis]: at };
    };
    const from = move(ref.from, false);
    const to = ref.to && move(ref.to, true);
    if (!from || (ref.to && !to)) return null;
    if (to && (to[axis] ?? 0) < (from[axis] ?? 0)) return null;
    return { ...ref, from, to };
  });
}

export const renameInFormula = (value: string, old: string, name: string) =>
  mapFormula(value, (ref) =>
    ref.sheet?.toLowerCase() === old.toLowerCase()
      ? { ...ref, sheet: name }
      : ref,
  );

export class SheetFault extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}
export type Scalar = number | string | boolean | null;
export type Hint = "date" | "percent" | null;
export type CellResult = Readonly<{
  value: Scalar | SheetFault;
  hint: Hint;
}>;
type Grid = Readonly<{ cells: readonly (readonly (Scalar | SheetFault)[])[] }>;
type Value = Scalar | Grid;
type Node =
  | Readonly<{ kind: "value"; value: Scalar }>
  | Readonly<{ kind: "ref"; ref: SheetRef }>
  | Readonly<{ kind: "minus" | "percent"; of: Node }>
  | Readonly<{ kind: "pair"; sign: string; left: Node; right: Node }>
  | Readonly<{ kind: "call"; name: string; args: readonly (Node | null)[] }>;

const fail = (code: string): never => {
  throw new SheetFault(code);
};
const isGrid = (value: Value | undefined): value is Grid =>
  typeof value === "object" && value !== null;

class Parser {
  private at = 0;
  private readonly tokens: readonly Token[];

  constructor(formula: string) {
    this.tokens = formulaTokens(formula).filter(({ kind }) => kind !== "space");
  }

  read(): Node {
    const node = this.level(0);
    if (this.at < this.tokens.length) fail("#ERROR!");
    return node;
  }

  private sign(...wanted: string[]): string | null {
    const token = this.tokens[this.at];
    if (token?.kind !== "sign" || !wanted.includes(token.text)) return null;
    this.at += 1;
    return token.text;
  }

  private level(depth: number): Node {
    const order = [
      ["=", "<>", "<", ">", "<=", ">="],
      ["&"],
      ["+", "-"],
      ["*", "/"],
      ["^"],
    ];
    if (depth === order.length) return this.single();
    let left = this.level(depth + 1);
    for (;;) {
      const sign = this.sign(...order[depth]);
      if (!sign) return left;
      left = { kind: "pair", sign, left, right: this.level(depth + 1) };
    }
  }

  private single(): Node {
    if (this.sign("-")) return { kind: "minus", of: this.single() };
    if (this.sign("+")) return this.single();
    let node = this.atom();
    while (this.sign("%")) node = { kind: "percent", of: node };
    return node;
  }

  private atom(): Node {
    const token = this.tokens[this.at];
    if (!token) return fail("#ERROR!");
    this.at += 1;
    if (token.kind === "number")
      return { kind: "value", value: Number(token.text) };
    if (token.kind === "text")
      return {
        kind: "value",
        value: token.text.slice(1, -1).replaceAll('""', '"'),
      };
    if (token.ref) return { kind: "ref", ref: token.ref };
    if (token.kind === "name" && /^(?:true|false)$/i.test(token.text))
      return { kind: "value", value: token.text.toLowerCase() === "true" };
    if (token.kind === "sign" && token.text === "(") {
      const node = this.level(0);
      return this.sign(")") ? node : fail("#ERROR!");
    }
    if (token.kind === "call") {
      if (!this.sign("(")) fail("#ERROR!");
      const args: (Node | null)[] = [];
      if (this.sign(")")) return { kind: "call", name: token.text, args };
      for (;;) {
        const next = this.tokens[this.at];
        args.push(
          next?.kind === "sign" && /^[,)]$/.test(next.text)
            ? null
            : this.level(0),
        );
        if (this.sign(")")) return { kind: "call", name: token.text, args };
        if (!this.sign(",")) fail("#ERROR!");
      }
    }
    return fail(token.text === "#REF!" ? "#REF!" : "#NAME?");
  }
}

const DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);
export const dateSerial = (year: number, month: number, day: number) =>
  Math.round((Date.UTC(year, month - 1, day) - EPOCH) / DAY);
export const serialDate = (serial: number) =>
  new Date(EPOCH + Math.round(serial * DAY));

export function readCell(raw: string, format?: CellFormat): CellResult {
  if (!raw) return { value: null, hint: null };
  if (format === "text") return { value: raw, hint: null };
  if (raw.startsWith("'")) return { value: raw.slice(1), hint: null };
  const trimmed = raw.trim();
  if (
    /^[-+]?(?:0|[1-9]\d{0,14})?(?:\.\d+)?(?:e[+-]?\d{1,3})?$/i.test(trimmed)
  ) {
    const number = Number(trimmed);
    if (/\d/.test(trimmed) && Number.isFinite(number))
      return { value: number, hint: null };
  }
  const percent = /^([-+]?\d{1,12}(?:\.\d+)?)\s?%$/.exec(trimmed);
  if (percent) return { value: Number(percent[1]) / 100, hint: "percent" };
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (date) {
    const [year, month, day] = date.slice(1).map(Number);
    const serial = dateSerial(year, month, day);
    const back = serialDate(serial);
    if (back.getUTCMonth() === month - 1 && back.getUTCDate() === day)
      return { value: serial, hint: "date" };
  }
  if (/^(?:true|false)$/i.test(trimmed))
    return { value: trimmed.toLowerCase() === "true", hint: null };
  return { value: raw, hint: null };
}

const numberOf = (value: Scalar): number => {
  if (typeof value === "number") return value;
  if (value === null) return 0;
  if (typeof value === "boolean") return Number(value);
  const read = readCell(value.trim()).value;
  return typeof read === "number" ? read : fail("#VALUE!");
};
const textOf = (value: Scalar): string =>
  value === null
    ? ""
    : typeof value === "boolean"
      ? value
        ? "TRUE"
        : "FALSE"
      : typeof value === "number"
        ? String(Number(value.toPrecision(12)))
        : value;
const truth = (value: Scalar): boolean =>
  typeof value === "string"
    ? /^true$/i.test(value) ||
      (/^false$/i.test(value) ? false : fail("#VALUE!"))
    : Boolean(value);
const finite = (value: number) =>
  Number.isFinite(value) ? value : fail("#NUM!");

function compare(a: Scalar, b: Scalar): number {
  const rank = (value: Scalar) =>
    typeof value === "boolean" ? 2 : typeof value === "string" ? 1 : 0;
  if (a === null && typeof b === "string") return b ? -1 : 0;
  if (b === null && typeof a === "string") return a ? 1 : 0;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === "string" && typeof b === "string") {
    const [left, right] = [a.toLowerCase(), b.toLowerCase()];
    return left < right ? -1 : left > right ? 1 : 0;
  }
  return Number(a) - Number(b);
}

function pairValue(sign: string, a: Scalar, b: Scalar): Scalar {
  switch (sign) {
    case "&":
      return textOf(a) + textOf(b);
    case "=":
      return compare(a, b) === 0;
    case "<>":
      return compare(a, b) !== 0;
    case "<":
      return compare(a, b) < 0;
    case ">":
      return compare(a, b) > 0;
    case "<=":
      return compare(a, b) <= 0;
    case ">=":
      return compare(a, b) >= 0;
  }
  const left = numberOf(a);
  const right = numberOf(b);
  if (sign === "+") return finite(left + right);
  if (sign === "-") return finite(left - right);
  if (sign === "*") return finite(left * right);
  if (sign === "/") return right ? finite(left / right) : fail("#DIV/0!");
  return finite(left ** right);
}

const clean = (value: Scalar | SheetFault | undefined): Scalar => {
  if (value instanceof SheetFault) throw value;
  return value ?? null;
};
const gridOf = (value: Value): Grid =>
  isGrid(value) ? value : { cells: [[value]] };
const flat = (value: Value): (Scalar | SheetFault)[] =>
  isGrid(value) ? value.cells.flat() : [value];
const single = (value: Value): Scalar =>
  isGrid(value) ? clean(value.cells[0]?.[0]) : value;

function numbers(args: readonly Value[]): number[] {
  return args.flatMap((arg) =>
    isGrid(arg)
      ? flat(arg)
          .map(clean)
          .filter((item): item is number => typeof item === "number")
      : [numberOf(arg)],
  );
}

function matcher(rule: Scalar): (value: Scalar | SheetFault) => boolean {
  const match =
    typeof rule === "string" ? /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(rule) : null;
  const sign = match?.[1] ?? "=";
  const wanted = match ? readCell(match[2]).value : rule;
  const target = wanted instanceof SheetFault ? null : wanted;
  if (typeof target === "string" && (sign === "=" || sign === "<>")) {
    const pattern = new RegExp(
      `^${target
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replaceAll("*", "[\\s\\S]*")
        .replaceAll("?", "[\\s\\S]")}$`,
      "iu",
    );
    return (value) =>
      !(value instanceof SheetFault) &&
      pattern.test(textOf(value)) === (sign === "=");
  }
  return (value) => {
    if (value instanceof SheetFault) return false;
    if (target === null)
      return sign === "<>" ? textOf(value) !== "" : textOf(value) === "";
    if (typeof value !== typeof target) return sign === "<>";
    return Boolean(pairValue(sign, value, target));
  };
}

const round = (value: number, digits: number, way = Math.round) => {
  const scale = 10 ** Math.trunc(digits);
  const near = Number((Math.abs(value) * scale).toPrecision(15));
  return finite((Math.sign(value) * way(near)) / scale);
};
const mean = (list: readonly number[]) =>
  list.length
    ? list.reduce((sum, item) => sum + item, 0) / list.length
    : fail("#DIV/0!");
const spread = (list: readonly number[], whole: boolean) => {
  const size = whole ? list.length : list.length - 1;
  if (size < 1) fail("#DIV/0!");
  const middle = mean(list);
  return list.reduce((sum, item) => sum + (item - middle) ** 2, 0) / size;
};
const portion = (list: readonly number[], share: number) => {
  const sorted = [...list].sort((a, b) => a - b);
  if (!sorted.length || share < 0 || share > 1) fail("#NUM!");
  const spot = (sorted.length - 1) * share;
  const low = Math.floor(spot);
  return (
    sorted[low] +
    ((sorted[low + 1] ?? sorted[low]) - sorted[low]) * (spot - low)
  );
};
const monthMove = (serial: number, months: number, last: boolean) => {
  const date = serialDate(Math.trunc(serial));
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + Math.trunc(months);
  const end = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return dateSerial(
    year,
    month + 1,
    last ? end : Math.min(end, date.getUTCDate()),
  );
};

function textFormat(value: Scalar, pattern: string): string {
  if (typeof value === "string") return value;
  const number = numberOf(value);
  if (/[ymdд]/i.test(pattern) && !/[0#]/.test(pattern)) {
    const date = serialDate(number);
    const two = (part: number) => String(part).padStart(2, "0");
    return pattern.replace(/y{2,4}|m{1,2}|d{1,2}/gi, (part) => {
      const letter = part[0].toLowerCase();
      if (letter === "y")
        return String(date.getUTCFullYear()).slice(part.length > 2 ? 0 : 2);
      const own = letter === "m" ? date.getUTCMonth() + 1 : date.getUTCDate();
      return part.length > 1 ? two(own) : String(own);
    });
  }
  const percent = pattern.includes("%");
  const digits = /[.,]([0#]+)(?!.*[.,][0#])/.exec(pattern.replace("#,##", ""));
  const places = digits && pattern.includes(".") ? digits[1].length : 0;
  let shown = round(percent ? number * 100 : number, places).toFixed(places);
  if (pattern.includes("#,#"))
    shown = shown.replace(/\B(?=(\d{3})+(?!\d))(?<!\.\d*)/g, ",");
  return pattern.replace(/[0#][0#.,]*/, shown);
}

type Work = (args: readonly Value[]) => Value;
const one = (args: readonly Value[], at: number, rest?: Scalar): Scalar => {
  const value = args[at];
  if (value === undefined) return rest === undefined ? fail("#N/A") : rest;
  return single(value);
};
const math =
  (work: (value: number) => number): Work =>
  (args) =>
    finite(work(numberOf(one(args, 0))));
const pairs = (args: readonly Value[]) => {
  const left = flat(args[0] ?? null);
  const right = flat(args[1] ?? null);
  if (left.length !== right.length) fail("#N/A");
  const kept: [number, number][] = [];
  left.forEach((item, index) => {
    const [a, b] = [clean(item), clean(right[index])];
    if (typeof a === "number" && typeof b === "number") kept.push([a, b]);
  });
  const x = mean(kept.map(([, b]) => b));
  const y = mean(kept.map(([a]) => a));
  const sum = (work: (a: number, b: number) => number) =>
    kept.reduce((total, [a, b]) => total + work(a - y, b - x), 0);
  return {
    x,
    y,
    xy: sum((a, b) => a * b),
    xx: sum((_, b) => b * b),
    yy: sum((a) => a * a),
  };
};
function picked(
  ranges: readonly Value[],
  start: number,
): (index: number) => boolean {
  const rules: [(Scalar | SheetFault)[], ReturnType<typeof matcher>][] = [];
  for (let at = start; at + 1 < ranges.length; at += 2)
    rules.push([flat(ranges[at]), matcher(single(ranges[at + 1]))]);
  return (index) => rules.every(([cells, rule]) => rule(cells[index] ?? null));
}
const chosen = (from: Value, keep: (index: number) => boolean) =>
  flat(from)
    .filter((_, index) => keep(index))
    .map(clean)
    .filter((item): item is number => typeof item === "number");
const sum = (list: readonly number[]) =>
  Number(list.reduce((total, item) => total + item, 0).toPrecision(15));
function position(
  wanted: Scalar,
  list: readonly (Scalar | SheetFault)[],
  way: number,
) {
  if (way === 0) {
    const rule =
      typeof wanted === "string" && /[*?]/.test(wanted)
        ? matcher(wanted)
        : null;
    return list.findIndex((item) =>
      item instanceof SheetFault || item === null
        ? false
        : rule
          ? rule(item)
          : compare(item, wanted) === 0,
    );
  }
  let found = -1;
  list.forEach((item, index) => {
    if (item instanceof SheetFault || item === null) return;
    if (typeof item !== typeof wanted) return;
    const order = compare(item, wanted);
    if (way > 0 ? order <= 0 : order >= 0) found = index;
  });
  return found;
}
const lookup =
  (across: boolean): Work =>
  (args) => {
    const { cells } = gridOf(args[1] ?? null);
    const table = across
      ? (cells[0] ?? []).map((_, at) => cells.map((row) => row[at]))
      : cells;
    const near = args[3] === undefined || truth(one(args, 3));
    const at = position(
      one(args, 0),
      table.map((row) => row[0]),
      near ? 1 : 0,
    );
    const column = Math.trunc(numberOf(one(args, 2))) - 1;
    if (at < 0) fail("#N/A");
    if (column < 0 || column >= table[at].length) fail("#REF!");
    return clean(table[at][column]);
  };
const words = (args: readonly Value[]) =>
  args.flatMap(flat).map((item) => textOf(clean(item)));

const functions: Readonly<Record<string, Work>> = {
  SUM: (args) => sum(numbers(args)),
  PRODUCT: (args) => finite(numbers(args).reduce((a, b) => a * b, 1)),
  AVERAGE: (args) => mean(numbers(args)),
  MIN: (args) => {
    const list = numbers(args);
    return list.length ? list.reduce((a, b) => Math.min(a, b)) : 0;
  },
  MAX: (args) => {
    const list = numbers(args);
    return list.length ? list.reduce((a, b) => Math.max(a, b)) : 0;
  },
  COUNT: (args) =>
    args.flatMap(flat).filter((item) => typeof item === "number").length,
  COUNTA: (args) => args.flatMap(flat).filter((item) => item !== null).length,
  COUNTBLANK: (args) =>
    args.flatMap(flat).filter((item) => item === null || item === "").length,
  COUNTIF: (args) => flat(args[0] ?? null).filter(matcher(one(args, 1))).length,
  COUNTIFS: (args) => {
    const keep = picked(args, 0);
    return flat(args[0] ?? null).filter((_, index) => keep(index)).length;
  },
  SUMIF: (args) =>
    sum(chosen(args[2] ?? args[0] ?? null, picked(args.slice(0, 2), 0))),
  SUMIFS: (args) => sum(chosen(args[0] ?? null, picked(args, 1))),
  AVERAGEIF: (args) =>
    mean(chosen(args[2] ?? args[0] ?? null, picked(args.slice(0, 2), 0))),
  AVERAGEIFS: (args) => mean(chosen(args[0] ?? null, picked(args, 1))),
  MAXIFS: (args) => Math.max(0, ...chosen(args[0] ?? null, picked(args, 1))),
  MINIFS: (args) => {
    const list = chosen(args[0] ?? null, picked(args, 1));
    return list.length ? Math.min(...list) : 0;
  },
  SUMPRODUCT: (args) => {
    const lists = args.map(flat);
    if (lists.some((list) => list.length !== lists[0].length)) fail("#VALUE!");
    return sum(
      (lists[0] ?? []).map((_, index) =>
        lists.reduce((total, list) => {
          const item = clean(list[index]);
          return total * (typeof item === "string" ? 0 : numberOf(item));
        }, 1),
      ),
    );
  },
  MEDIAN: (args) => portion(numbers(args), 0.5),
  MODE: (args) => {
    const counts = new Map<number, number>();
    for (const item of numbers(args))
      counts.set(item, (counts.get(item) ?? 0) + 1);
    const best = Math.max(0, ...counts.values());
    return best < 2
      ? fail("#N/A")
      : ([...counts].find(([, count]) => count === best)?.[0] ?? 0);
  },
  PERCENTILE: (args) =>
    portion(numbers(args.slice(0, 1)), numberOf(one(args, 1))),
  QUARTILE: (args) =>
    portion(numbers(args.slice(0, 1)), Math.trunc(numberOf(one(args, 1))) / 4),
  STDEV: (args) => Math.sqrt(spread(numbers(args), false)),
  STDEVP: (args) => Math.sqrt(spread(numbers(args), true)),
  VAR: (args) => spread(numbers(args), false),
  VARP: (args) => spread(numbers(args), true),
  LARGE: (args) =>
    numbers(args.slice(0, 1)).sort((a, b) => b - a)[
      Math.trunc(numberOf(one(args, 1))) - 1
    ] ?? fail("#NUM!"),
  SMALL: (args) =>
    numbers(args.slice(0, 1)).sort((a, b) => a - b)[
      Math.trunc(numberOf(one(args, 1))) - 1
    ] ?? fail("#NUM!"),
  RANK: (args) => {
    const value = numberOf(one(args, 0));
    const up = numberOf(one(args, 2, 0)) !== 0;
    const list = numbers(args.slice(1, 2));
    if (!list.includes(value)) fail("#N/A");
    return list.filter((item) => (up ? item < value : item > value)).length + 1;
  },
  CORREL: (args) => {
    const { xy, xx, yy } = pairs(args);
    return xx && yy ? xy / Math.sqrt(xx * yy) : fail("#DIV/0!");
  },
  SLOPE: (args) => {
    const { xy, xx } = pairs(args);
    return xx ? xy / xx : fail("#DIV/0!");
  },
  INTERCEPT: (args) => {
    const { x, y, xy, xx } = pairs(args);
    return xx ? y - (xy / xx) * x : fail("#DIV/0!");
  },
  ROUND: (args) => round(numberOf(one(args, 0)), numberOf(one(args, 1, 0))),
  ROUNDUP: (args) =>
    round(numberOf(one(args, 0)), numberOf(one(args, 1, 0)), Math.ceil),
  ROUNDDOWN: (args) =>
    round(numberOf(one(args, 0)), numberOf(one(args, 1, 0)), Math.floor),
  TRUNC: (args) =>
    round(numberOf(one(args, 0)), numberOf(one(args, 1, 0)), Math.floor),
  INT: math(Math.floor),
  ABS: math(Math.abs),
  SIGN: math(Math.sign),
  SQRT: math(Math.sqrt),
  EXP: math(Math.exp),
  LN: math(Math.log),
  LOG10: math(Math.log10),
  SIN: math(Math.sin),
  COS: math(Math.cos),
  TAN: math(Math.tan),
  ASIN: math(Math.asin),
  ACOS: math(Math.acos),
  ATAN: math(Math.atan),
  RADIANS: math((value) => (value * Math.PI) / 180),
  DEGREES: math((value) => (value * 180) / Math.PI),
  LOG: (args) => {
    const base = numberOf(one(args, 1, 10));
    return finite(Math.log(numberOf(one(args, 0))) / Math.log(base));
  },
  PI: () => Math.PI,
  POWER: (args) => pairValue("^", one(args, 0), one(args, 1)),
  MOD: (args) => {
    const [value, by] = [numberOf(one(args, 0)), numberOf(one(args, 1))];
    return by ? value - by * Math.floor(value / by) : fail("#DIV/0!");
  },
  CEILING: (args) => {
    const step = numberOf(one(args, 1, 1));
    return step
      ? round(Math.ceil(round(numberOf(one(args, 0)) / step, 10)) * step, 10)
      : 0;
  },
  FLOOR: (args) => {
    const step = numberOf(one(args, 1, 1));
    return step
      ? round(Math.floor(round(numberOf(one(args, 0)) / step, 10)) * step, 10)
      : fail("#DIV/0!");
  },
  AND: (args) =>
    args
      .flatMap(flat)
      .map(clean)
      .filter((item) => item !== null && typeof item !== "string")
      .every(truth),
  OR: (args) =>
    args
      .flatMap(flat)
      .map(clean)
      .filter((item) => item !== null && typeof item !== "string")
      .some(truth),
  NOT: (args) => !truth(one(args, 0)),
  VLOOKUP: lookup(false),
  HLOOKUP: lookup(true),
  XLOOKUP: (args) => {
    const at = position(one(args, 0), flat(args[1] ?? null), 0);
    if (at < 0) return args[3] === undefined ? fail("#N/A") : one(args, 3);
    return clean(flat(args[2] ?? null)[at]);
  },
  MATCH: (args) => {
    const at = position(
      one(args, 0),
      flat(args[1] ?? null),
      Math.sign(numberOf(one(args, 2, 1))),
    );
    return at < 0 ? fail("#N/A") : at + 1;
  },
  INDEX: (args) => {
    const { cells } = gridOf(args[0] ?? null);
    let row = Math.trunc(numberOf(one(args, 1, 1)));
    let column = Math.trunc(numberOf(one(args, 2, 0)));
    if (args[2] === undefined && cells.length === 1) [row, column] = [1, row];
    const line = cells[Math.max(1, row) - 1];
    if (!line || column > line.length) return fail("#REF!");
    return clean(line[Math.max(1, column) - 1]);
  },
  ROWS: (args) => gridOf(args[0] ?? null).cells.length,
  COLUMNS: (args) => gridOf(args[0] ?? null).cells[0]?.length ?? 0,
  CONCAT: (args) => words(args).join(""),
  CONCATENATE: (args) => words(args).join(""),
  TEXTJOIN: (args) => {
    const skip = truth(one(args, 1));
    return words(args.slice(2))
      .filter((word) => word || !skip)
      .join(textOf(one(args, 0)));
  },
  LEFT: (args) =>
    [...textOf(one(args, 0))]
      .slice(0, Math.max(0, numberOf(one(args, 1, 1))))
      .join(""),
  RIGHT: (args) => {
    const count = Math.max(0, Math.trunc(numberOf(one(args, 1, 1))));
    return count ? [...textOf(one(args, 0))].slice(-count).join("") : "";
  },
  MID: (args) => {
    const from = Math.max(1, Math.trunc(numberOf(one(args, 1)))) - 1;
    return [...textOf(one(args, 0))]
      .slice(from, from + Math.max(0, numberOf(one(args, 2))))
      .join("");
  },
  LEN: (args) => [...textOf(one(args, 0))].length,
  UPPER: (args) => textOf(one(args, 0)).toUpperCase(),
  LOWER: (args) => textOf(one(args, 0)).toLowerCase(),
  PROPER: (args) =>
    textOf(one(args, 0))
      .toLowerCase()
      .replace(/(?<![\p{L}'’])\p{L}/gu, (letter) => letter.toUpperCase()),
  TRIM: (args) => textOf(one(args, 0)).trim().replace(/ +/g, " "),
  SUBSTITUTE: (args) => {
    const [source, old, next] = [0, 1, 2].map((at) => textOf(one(args, at)));
    if (!old) return source;
    const only = args[3] === undefined ? 0 : numberOf(one(args, 3));
    let seen = 0;
    return source.split(old).reduce((out, part) => {
      seen += 1;
      return out + (!only || only === seen ? next : old) + part;
    });
  },
  REPLACE: (args) => {
    const source = [...textOf(one(args, 0))];
    source.splice(
      Math.max(1, numberOf(one(args, 1))) - 1,
      Math.max(0, numberOf(one(args, 2))),
      textOf(one(args, 3)),
    );
    return source.join("");
  },
  FIND: (args) => {
    const at = textOf(one(args, 1)).indexOf(
      textOf(one(args, 0)),
      numberOf(one(args, 2, 1)) - 1,
    );
    return at < 0 ? fail("#VALUE!") : at + 1;
  },
  SEARCH: (args) => {
    const at = textOf(one(args, 1))
      .toLowerCase()
      .indexOf(
        textOf(one(args, 0)).toLowerCase(),
        numberOf(one(args, 2, 1)) - 1,
      );
    return at < 0 ? fail("#VALUE!") : at + 1;
  },
  TEXT: (args) => textFormat(one(args, 0), textOf(one(args, 1))),
  VALUE: (args) => numberOf(one(args, 0)),
  REPT: (args) =>
    textOf(one(args, 0)).repeat(
      Math.min(1_000, Math.max(0, Math.trunc(numberOf(one(args, 1))))),
    ),
  DATE: (args) => {
    const [year, month, day] = [0, 1, 2].map((at) =>
      Math.trunc(numberOf(one(args, at))),
    );
    return finite(dateSerial(year, month, day));
  },
  YEAR: math((value) => serialDate(value).getUTCFullYear()),
  MONTH: math((value) => serialDate(value).getUTCMonth() + 1),
  DAY: math((value) => serialDate(value).getUTCDate()),
  WEEKDAY: (args) => {
    const day = serialDate(numberOf(one(args, 0))).getUTCDay();
    return numberOf(one(args, 1, 1)) === 2 ? ((day + 6) % 7) + 1 : day + 1;
  },
  DAYS: (args) =>
    Math.trunc(numberOf(one(args, 0))) - Math.trunc(numberOf(one(args, 1))),
  EDATE: (args) =>
    monthMove(numberOf(one(args, 0)), numberOf(one(args, 1)), false),
  EOMONTH: (args) =>
    monthMove(numberOf(one(args, 0)), numberOf(one(args, 1)), true),
  DATEDIF: (args) => {
    const [from, to] = [0, 1].map((at) => Math.trunc(numberOf(one(args, at))));
    if (to < from) fail("#NUM!");
    const unit = textOf(one(args, 2)).toLowerCase();
    if (unit === "d") return to - from;
    const [a, b] = [serialDate(from), serialDate(to)];
    const months =
      (b.getUTCFullYear() - a.getUTCFullYear()) * 12 +
      b.getUTCMonth() -
      a.getUTCMonth() -
      Number(b.getUTCDate() < a.getUTCDate());
    return unit === "m"
      ? months
      : unit === "y"
        ? Math.floor(months / 12)
        : fail("#NUM!");
  },
  ISBLANK: (args) => one(args, 0) === null,
  ISNUMBER: (args) => typeof one(args, 0) === "number",
  ISTEXT: (args) => typeof one(args, 0) === "string",
  PMT: (args) => {
    const [rate, count, now] = [0, 1, 2].map((at) => numberOf(one(args, at)));
    if (!count) fail("#NUM!");
    return finite(
      rate ? (-now * rate) / (1 - (1 + rate) ** -count) : -now / count,
    );
  },
};
const aliases: Readonly<Record<string, string>> = {
  "STDEV.S": "STDEV",
  "STDEV.P": "STDEVP",
  "VAR.S": "VAR",
  "VAR.P": "VARP",
  "MODE.SNGL": "MODE",
  "PERCENTILE.INC": "PERCENTILE",
  "QUARTILE.INC": "QUARTILE",
  "RANK.EQ": "RANK",
  "CEILING.MATH": "CEILING",
  "FLOOR.MATH": "FLOOR",
};
export const functionNames: readonly string[] = [
  ...Object.keys(functions),
  "IF",
  "IFS",
  "IFERROR",
  "ISERROR",
  "CHOOSE",
  "TODAY",
  "NOW",
  "ROW",
  "COLUMN",
].sort();
const newer = new Set([
  "XLOOKUP",
  "TEXTJOIN",
  "CONCAT",
  "IFS",
  "MAXIFS",
  "MINIFS",
]);
export const excelFormula = (value: string) =>
  formulaTokens(value)
    .map(({ kind, text }) =>
      kind === "call" && newer.has(text) ? `_xlfn.${text}` : text,
    )
    .join("");

export class SheetCalc {
  private readonly done = new Map<string, CellResult>();
  private readonly busy = new Set<string>();
  private readonly names: ReadonlyMap<string, number>;
  private readonly sizes: readonly number[];
  private warmed = false;

  private readonly book: Book;
  private readonly now: Date;

  constructor(book: Book, now: Date = new Date()) {
    this.book = book;
    this.now = now;
    this.names = new Map(
      book.map((sheet, index) => [sheet.name.toLowerCase(), index]),
    );
    this.sizes = book.map((sheet) =>
      sheet.rows.reduce((most, row) => Math.max(most, row.length), 0),
    );
  }

  cell(sheet: number, row: number, column: number): CellResult {
    const raw = this.book[sheet]?.rows[row]?.[column] ?? "";
    if (!raw) return { value: null, hint: null };
    const format = this.book[sheet].styles.get(cellName(row, column))?.format;
    if (!raw.startsWith("=") || format === "text") return readCell(raw, format);
    if (!this.warmed) {
      this.warmed = true;
      this.book.forEach((page, index) =>
        page.rows.forEach((line, y) =>
          line.forEach((value, x) => {
            if (value.startsWith("=")) this.formula(index, y, x, value);
          }),
        ),
      );
    }
    return this.formula(sheet, row, column, raw);
  }

  private formula(
    sheet: number,
    row: number,
    column: number,
    raw: string,
  ): CellResult {
    const key = `${sheet}:${row}:${column}`;
    const known = this.done.get(key);
    if (known) return known;
    if (this.busy.has(key))
      return { value: new SheetFault("#CYCLE!"), hint: null };
    this.busy.add(key);
    let result: CellResult;
    try {
      const node = new Parser(raw).read();
      const spot = { sheet, row, column };
      result = {
        value: single(this.run(node, spot)),
        hint: this.hint(node, spot),
      };
      if (result.value === null) result = { value: 0, hint: null };
    } catch (error) {
      result = {
        value: error instanceof SheetFault ? error : new SheetFault("#NUM!"),
        hint: null,
      };
    }
    this.busy.delete(key);
    this.done.set(key, result);
    return result;
  }

  private place(ref: SheetRef, own: number) {
    if (ref.sheet === null) return own;
    return this.names.get(ref.sheet.toLowerCase()) ?? fail("#REF!");
  }

  private hint(node: Node, spot: Readonly<{ sheet: number }>): Hint {
    if (node.kind === "ref") {
      const { from } = node.ref;
      return from.row === null
        ? null
        : this.cell(this.place(node.ref, spot.sheet), from.row, from.column)
            .hint;
    }
    if (node.kind === "percent") return "percent";
    if (node.kind === "pair" && /^[+-]$/.test(node.sign)) {
      const left = this.hint(node.left, spot);
      const right = this.hint(node.right, spot);
      return left === "date" && right === "date" ? null : (left ?? right);
    }
    if (node.kind !== "call") return null;
    if (/^(?:TODAY|NOW|DATE|EDATE|EOMONTH)$/.test(node.name)) return "date";
    const [first] = node.args;
    return first &&
      /^(?:SUM|MIN|MAX|AVERAGE|MEDIAN|ROUND|LARGE|SMALL)$/.test(node.name)
      ? this.hint(first, spot)
      : null;
  }

  private range(ref: SheetRef, own: number): Value {
    const sheet = this.place(ref, own);
    const { from, to } = ref;
    if (!to && from.row !== null)
      return clean(this.cell(sheet, from.row, from.column).value);
    const last = to ?? from;
    const rows = this.book[sheet].rows.length;
    const top = Math.min(from.row ?? 0, last.row ?? 0);
    const bottom = Math.min(
      Math.max(from.row ?? rows - 1, last.row ?? rows - 1),
      Math.max(rows - 1, top),
    );
    const left = Math.min(from.column, last.column);
    const right = Math.min(
      Math.max(from.column, last.column),
      Math.max(left, this.sizes[sheet] - 1),
    );
    const cells: (Scalar | SheetFault)[][] = [];
    for (let row = top; row <= bottom; row += 1) {
      const line: (Scalar | SheetFault)[] = [];
      for (let column = left; column <= right; column += 1)
        line.push(this.cell(sheet, row, column).value);
      cells.push(line);
    }
    return { cells };
  }

  private run(
    node: Node,
    spot: Readonly<{ sheet: number; row: number; column: number }>,
  ): Value {
    switch (node.kind) {
      case "value":
        return node.value;
      case "ref":
        return this.range(node.ref, spot.sheet);
      case "minus":
        return this.spread(this.run(node.of, spot), -1, (a, b) =>
          pairValue("*", a, b),
        );
      case "percent":
        return numberOf(single(this.run(node.of, spot))) / 100;
      case "pair":
        return this.spread(
          this.run(node.left, spot),
          this.run(node.right, spot),
          (a, b) => pairValue(node.sign, a, b),
        );
      case "call":
        return this.call(node.name, node.args, spot);
    }
  }

  private spread(
    left: Value,
    right: Value,
    work: (a: Scalar, b: Scalar) => Scalar,
  ): Value {
    if (!isGrid(left) && !isGrid(right)) return work(left, right);
    const [a, b] = [gridOf(left).cells, gridOf(right).cells];
    const rows = Math.max(a.length, b.length);
    const columns = Math.max(a[0]?.length ?? 0, b[0]?.length ?? 0);
    const at = (cells: Grid["cells"], row: number, column: number) => {
      const line = cells[cells.length === 1 ? 0 : row];
      return clean(line?.[line.length === 1 ? 0 : column]);
    };
    return {
      cells: Array.from({ length: rows }, (_, row) =>
        Array.from({ length: columns }, (__, column) => {
          try {
            return work(at(a, row, column), at(b, row, column));
          } catch (error) {
            if (error instanceof SheetFault) return error;
            throw error;
          }
        }),
      ),
    };
  }

  private call(
    name: string,
    args: readonly (Node | null)[],
    spot: Readonly<{ sheet: number; row: number; column: number }>,
  ): Value {
    const value = (at: number, rest?: Scalar): Value => {
      const node = args[at];
      if (node) return this.run(node, spot);
      if (node === null) return null;
      return rest === undefined ? fail("#N/A") : rest;
    };
    switch (name) {
      case "IF":
        return truth(single(value(0))) ? value(1, true) : value(2, false);
      case "IFS":
        for (let at = 0; at + 1 < args.length; at += 2)
          if (truth(single(value(at)))) return value(at + 1);
        return fail("#N/A");
      case "IFERROR":
        try {
          return single(value(0));
        } catch (error) {
          if (error instanceof SheetFault) return value(1, "");
          throw error;
        }
      case "ISERROR":
        try {
          single(value(0));
          return false;
        } catch (error) {
          if (error instanceof SheetFault) return true;
          throw error;
        }
      case "CHOOSE": {
        const at = Math.trunc(numberOf(single(value(0))));
        return at < 1 ? fail("#VALUE!") : value(at);
      }
      case "TODAY":
        return dateSerial(
          this.now.getFullYear(),
          this.now.getMonth() + 1,
          this.now.getDate(),
        );
      case "NOW":
        return (
          (this.now.getTime() - this.now.getTimezoneOffset() * 60_000 - EPOCH) /
          DAY
        );
      case "ROW":
      case "COLUMN": {
        const [node] = args;
        const from = node?.kind === "ref" ? node.ref.from : null;
        return (
          (name === "ROW"
            ? (from?.row ?? spot.row)
            : (from?.column ?? spot.column)) + 1
        );
      }
    }
    const own = aliases[name] ?? name;
    const work = Object.hasOwn(functions, own) ? functions[own] : undefined;
    if (!work) return fail("#NAME?");
    return work(args.map((node) => (node ? this.run(node, spot) : null)));
  }
}

const currencies: Readonly<Partial<Record<CellFormat, string>>> = {
  uah: "UAH",
  usd: "USD",
  eur: "EUR",
  gbp: "GBP",
};

export function showCell(
  { value, hint }: CellResult,
  style: CellStyle | undefined,
  locale: string,
): string {
  if (value === null) return "";
  if (value instanceof SheetFault) return value.code;
  if (typeof value !== "number") return textOf(value);
  const { digits } = style ?? {};
  const format =
    style?.format ??
    (hint === "date" ? "date" : hint === "percent" ? "percent" : undefined);
  const places = (least: number, most = least) => ({
    minimumFractionDigits: digits ?? least,
    maximumFractionDigits: digits ?? most,
  });
  if (format === "date" && value >= 0 && value < 2_958_466)
    return serialDate(value).toLocaleDateString(locale, {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  if (format === "percent")
    return new Intl.NumberFormat(locale, {
      style: "percent",
      ...places(0, 2),
    }).format(value);
  const currency = format && currencies[format];
  if (currency)
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      ...places(2),
    }).format(value);
  if (format === "number")
    return new Intl.NumberFormat(locale, places(0, 6)).format(value);
  const size = Math.abs(value);
  if (size && (size >= 1e15 || size < 1e-6))
    return value.toExponential(4).replace(/\.?0+e/, "e");
  return new Intl.NumberFormat(locale, {
    useGrouping: false,
    maximumFractionDigits: 8,
  }).format(Number(value.toPrecision(12)));
}
