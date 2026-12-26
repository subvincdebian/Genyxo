import type { Align } from "./markdown-parser";

export type Direction = "ascending" | "descending";

const scales: Readonly<Record<string, number>> = {
  k: 1e3,
  m: 1e6,
  b: 1e9,
  bn: 1e9,
  mn: 1e6,
  тыс: 1e3,
  млн: 1e6,
  млрд: 1e9,
};
const empty = /^(?:|—|–|-|n\/?a)$/i;

export function readNumber(raw: string): number {
  const compact = raw
    .trim()
    .replace(/(\d)[\s\u00a0\u202f'](?=\d{3}(?:\D|$))/g, "$1")
    .replace(/[\u2212\u2013]/g, "-");
  const match =
    /^([+-]?)\s*(?:\p{Sc}|[A-Z]{3}\s|[~≈])?\s*([+-]?)(\d[\d.,]*)\s*(%|\p{Sc}|[\p{L}°/²³]{1,5}\.?)?$/u.exec(
      compact,
    );
  if (!match) return NaN;
  let digits = match[3];
  const comma = digits.lastIndexOf(",");
  const dot = digits.lastIndexOf(".");
  if (comma >= 0 && dot >= 0)
    digits =
      comma > dot
        ? digits.replaceAll(".", "").replace(",", ".")
        : digits.replaceAll(",", "");
  else if (comma >= 0)
    digits = /^\d{1,3}(,\d{3})+$/.test(digits)
      ? digits.replaceAll(",", "")
      : digits.replace(",", ".");
  const value = Number(digits.replace(/\.$/, ""));
  const scale = scales[(match[4] ?? "").toLowerCase().replace(/\.$/, "")] ?? 1;
  return (match[1] === "-" || match[2] === "-" ? -1 : 1) * value * scale;
}

export function isNumeric(cells: readonly string[]) {
  const filled = cells.filter((cell) => !empty.test(cell.trim()));
  return (
    filled.length > 0 &&
    filled.filter((cell) => Number.isFinite(readNumber(cell))).length /
      filled.length >=
      0.8
  );
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function sortOrder(
  cells: readonly string[],
  direction: Direction,
): readonly number[] {
  const numeric = isNumeric(cells);
  const sign = direction === "ascending" ? 1 : -1;
  const keys = cells.map((cell) =>
    empty.test(cell.trim()) ? null : numeric ? readNumber(cell) : cell.trim(),
  );
  return keys
    .map((_, index) => index)
    .sort((left, right) => {
      const a = keys[left];
      const b = keys[right];
      const lost = (key: typeof a) => key === null || Number.isNaN(key);
      if (lost(a) || lost(b))
        return Number(lost(a)) - Number(lost(b)) || left - right;
      const order =
        typeof a === "number" && typeof b === "number"
          ? a - b
          : collator.compare(String(a), String(b));
      return order * sign || left - right;
    });
}

export function toCsv(rows: readonly (readonly string[])[]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value =
            /^[=+\-@\t]/.test(cell) && !Number.isFinite(readNumber(cell))
              ? `'${cell}`
              : cell;
          return /[",\n]|^\s|\s$/.test(value)
            ? `"${value.replaceAll('"', '""')}"`
            : value;
        })
        .join(","),
    )
    .join("\r\n");
}

export const toTsv = (rows: readonly (readonly string[])[]) =>
  rows
    .map((row) => row.map((cell) => cell.replace(/[\t\n]+/g, " ")).join("\t"))
    .join("\n");

export function readCsv(
  source: string,
  separator?: string,
): readonly (readonly string[])[] | null {
  const first = source.split("\n", 1)[0];
  const mark =
    separator ??
    [",", ";", "\t"].sort(
      (left, right) => first.split(right).length - first.split(left).length,
    )[0];
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const body = source.replace(/\r\n?/g, "\n").trim();
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (quoted) {
      if (character !== '"') cell += character;
      else if (body[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else quoted = false;
    } else if (character === '"' && !cell) quoted = true;
    else if (character === mark || character === "\n") {
      rows.at(-1)!.push(cell.trim());
      cell = "";
      if (character === "\n") rows.push([]);
    } else cell += character;
  }
  rows.at(-1)!.push(cell.trim());
  const width = rows[0].length;
  return rows.length > 1 &&
    width > 1 &&
    rows.every((row) => row.length === width)
    ? rows
    : null;
}

export const sideOf = (align: Align | undefined, numeric: boolean) =>
  align ?? (numeric ? "right" : "left");
