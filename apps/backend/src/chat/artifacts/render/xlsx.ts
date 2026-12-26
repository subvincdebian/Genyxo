import {
  cellName,
  columnIndex,
  columnName,
  excelFormula,
  formulaTokens,
  renameInFormula,
  serialDate,
  SheetCalc,
  SheetFault,
  showCell,
  type Book,
  type CellResult,
  type CellStyle,
  type Sheet,
  type SheetColor,
} from "@genyxo/contracts";
import { escapeXml } from "./docx-math";
import { zip } from "./zip";

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELATION =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const fills: Readonly<Record<SheetColor, string>> = {
  red: "FFFADBD8",
  orange: "FFFCE5CD",
  yellow: "FFFFF2CC",
  green: "FFD5EFE3",
  blue: "FFD6E6FA",
  purple: "FFE6DDF7",
  gray: "FFE9ECEB",
};
const inks: Readonly<Record<SheetColor, string>> = {
  red: "FFB3261E",
  orange: "FFB45309",
  yellow: "FF8A6A00",
  green: "FF0B6B4F",
  blue: "FF1D5FB8",
  purple: "FF6D3FC0",
  gray: "FF5F6E68",
};

function numberFormat(style: CellStyle, result: CellResult): string {
  const format = style.format ?? result.hint ?? "";
  const value = typeof result.value === "number" ? result.value : 0;
  const own = (most: number) =>
    Math.min(
      most,
      (/\.(\d+)$/.exec(String(Number(value.toPrecision(12))))?.[1] ?? "")
        .length,
    );
  const places = (count: number) => (count ? `.${"0".repeat(count)}` : "");
  switch (format) {
    case "text":
      return "@";
    case "date":
      return "dd.mm.yyyy";
    case "percent":
      return `0${places(style.digits ?? Math.max(0, own(4) - 2))}%`;
    case "number":
      return `#,##0${places(style.digits ?? own(6))}`;
    case "usd":
      return `"$"#,##0${places(style.digits ?? 2)}`;
    case "gbp":
      return `"£"#,##0${places(style.digits ?? 2)}`;
    case "eur":
      return `#,##0${places(style.digits ?? 2)}\\ "€"`;
    case "uah":
      return `#,##0${places(style.digits ?? 2)}\\ "₴"`;
    default:
      return style.digits === undefined ? "" : `0${places(style.digits)}`;
  }
}

class Styles {
  private readonly fonts = [
    '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>',
  ];
  private readonly fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
  ];
  private readonly formats: string[] = [];
  private readonly cells = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  ];

  private at(list: string[], item: string) {
    const known = list.indexOf(item);
    return known < 0 ? list.push(item) - 1 : known;
  }

  id(style: CellStyle, result: CellResult, wrap: boolean): number {
    const font = this.at(
      this.fonts,
      `<font>${style.bold ? "<b/>" : ""}${style.italic ? "<i/>" : ""}<sz val="11"/>${
        style.color ? `<color rgb="${inks[style.color]}"/>` : ""
      }<name val="Calibri"/><family val="2"/></font>`,
    );
    const fill = style.fill
      ? this.at(
          this.fills,
          `<fill><patternFill patternType="solid"><fgColor rgb="${fills[style.fill]}"/><bgColor indexed="64"/></patternFill></fill>`,
        )
      : 0;
    const code = numberFormat(style, result);
    const format = code ? this.at(this.formats, code) + 164 : 0;
    const align =
      style.align || wrap
        ? `<alignment${style.align ? ` horizontal="${style.align}"` : ""}${wrap ? ' vertical="top" wrapText="1"' : ""}/>`
        : "";
    return this.at(
      this.cells,
      `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0"${format ? ' applyNumberFormat="1"' : ""}${font ? ' applyFont="1"' : ""}${fill ? ' applyFill="1"' : ""}${align ? ` applyAlignment="1">${align}</xf>` : "/>"}`,
    );
  }

  xml() {
    const list = (name: string, items: readonly string[]) =>
      `<${name} count="${items.length}">${items.join("")}</${name}>`;
    return `${HEAD}<styleSheet xmlns="${MAIN}">${
      this.formats.length
        ? list(
            "numFmts",
            this.formats.map(
              (code, index) =>
                `<numFmt numFmtId="${index + 164}" formatCode="${escapeXml(code)}"/>`,
            ),
          )
        : ""
    }${list("fonts", this.fonts)}${list("fills", this.fills)}<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${list("cellXfs", this.cells)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

function sheetNames(book: Book): readonly string[] {
  const used = new Set<string>();
  return book.map(({ name }) => {
    const base =
      name
        .replace(/[[\]:*?/\\]/g, " ")
        .replace(/^'+|'+$/g, "")
        .trim()
        .slice(0, 31) || "Sheet";
    let own = base;
    for (let n = 2; used.has(own.toLowerCase()); n += 1)
      own = `${base.slice(0, 31 - String(n).length - 1)} ${n}`;
    used.add(own.toLowerCase());
    return own;
  });
}

function sheetXml(
  book: Book,
  index: number,
  calc: SheetCalc,
  styles: Styles,
  names: readonly string[],
): string {
  const sheet = book[index];
  const text = (value: string, id: number, spot: string) =>
    `<c r="${spot}" s="${id}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  const cell = (row: number, column: number): string => {
    const spot = cellName(row, column);
    const raw = sheet.rows[row]?.[column] ?? "";
    const style = sheet.styles.get(spot);
    if (!raw && !style) return "";
    const result = calc.cell(index, row, column);
    const { value } = result;
    const id = styles.id(style ?? {}, result, raw.includes("\n"));
    if (raw.startsWith("=") && style?.format !== "text") {
      const broken =
        formulaTokens(raw).some(({ kind }) => kind === "bad") ||
        (value instanceof SheetFault && value.code === "#ERROR!");
      if (broken) return text(raw, id, spot);
      const formula = book.reduce(
        (own, page, at) =>
          page.name === names[at]
            ? own
            : renameInFormula(own, page.name, names[at]),
        raw,
      );
      const body = `<f>${escapeXml(excelFormula(formula))}</f>`;
      if (value instanceof SheetFault)
        return value.code === "#CYCLE!"
          ? `<c r="${spot}" s="${id}">${body}</c>`
          : `<c r="${spot}" s="${id}" t="e">${body}<v>${value.code}</v></c>`;
      if (typeof value === "string")
        return `<c r="${spot}" s="${id}" t="str">${body}<v>${escapeXml(value)}</v></c>`;
      if (typeof value === "boolean")
        return `<c r="${spot}" s="${id}" t="b">${body}<v>${Number(value)}</v></c>`;
      return `<c r="${spot}" s="${id}">${body}<v>${value ?? 0}</v></c>`;
    }
    if (value === null || value instanceof SheetFault)
      return `<c r="${spot}" s="${id}"/>`;
    if (typeof value === "number")
      return `<c r="${spot}" s="${id}"><v>${value}</v></c>`;
    if (typeof value === "boolean")
      return `<c r="${spot}" s="${id}" t="b"><v>${Number(value)}</v></c>`;
    return text(value, id, spot);
  };
  const height = [...sheet.styles.keys()].reduce(
    (most, name) => Math.max(most, Number(/\d+/.exec(name)?.[0] ?? 0)),
    sheet.rows.length,
  );
  const width = widest(sheet);
  const rows: string[] = [];
  for (let row = 0; row < height; row += 1) {
    let cells = "";
    for (let column = 0; column < width; column += 1)
      cells += cell(row, column);
    if (cells) rows.push(`<row r="${row + 1}">${cells}</row>`);
  }
  const columns = Array.from({ length: width }, (_, column) => {
    const size = sheet.widths.get(column);
    const chars = size
      ? size / 7.2
      : sheet.rows.slice(0, 200).reduce(
          (most, _row, row) =>
            Math.max(
              most,
              ...showCell(
                calc.cell(index, row, column),
                sheet.styles.get(cellName(row, column)),
                "en",
              )
                .split("\n")
                .map((line) => line.length + 2),
            ),
          9,
        );
    return `<col min="${column + 1}" max="${column + 1}" width="${Math.min(70, chars).toFixed(2)}" customWidth="1"/>`;
  });
  const pane = sheet.freeze
    ? `<pane ySplit="${sheet.freeze}" topLeftCell="A${sheet.freeze + 1}" activePane="bottomLeft" state="frozen"/>`
    : "";
  const filter =
    sheet.freeze === 1 && sheet.rows.length > 1 && width
      ? `<autoFilter ref="A1:${columnName(width - 1)}${sheet.rows.length}"/>`
      : "";
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"${index ? "" : ' tabSelected="1"'}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${columns.length ? `<cols>${columns.join("")}</cols>` : ""}<sheetData>${rows.join("")}</sheetData>${filter}</worksheet>`;
}

const widest = (sheet: Sheet) =>
  [...sheet.styles.keys()].reduce(
    (most, name) => Math.max(most, columnIndex(name.replace(/\d+/, "")) + 1),
    sheet.rows.reduce((most, row) => Math.max(most, row.length), 0),
  );

export function renderXlsx(title: string, book: Book): Buffer {
  const calc = new SheetCalc(book);
  const styles = new Styles();
  const names = sheetNames(book);
  const sheets = book.map((_, index) =>
    sheetXml(book, index, calc, styles, names),
  );
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const relations = (items: readonly (readonly [string, string, string])[]) =>
    `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
      .map(
        ([id, kind, target]) =>
          `<Relationship Id="${id}" Type="${kind}" Target="${target}"/>`,
      )
      .join("")}</Relationships>`;
  return zip([
    {
      name: "[Content_Types].xml",
      data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets
        .map(
          (_, index) =>
            `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="${type}.worksheet+xml"/>`,
        )
        .join(
          "",
        )}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    },
    {
      name: "_rels/.rels",
      data: relations([
        ["rBook", `${RELATION}/officeDocument`, "xl/workbook.xml"],
        [
          "rCore",
          "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
          "docProps/core.xml",
        ],
      ]),
    },
    {
      name: "docProps/core.xml",
      data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title></cp:coreProperties>`,
    },
    {
      name: "xl/workbook.xml",
      data: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${RELATION}"><sheets>${names
        .map(
          (name, index) =>
            `<sheet name="${escapeXml(name)}" sheetId="${index + 1}" r:id="rSheet${index + 1}"/>`,
        )
        .join("")}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: relations([
        ["rStyles", `${RELATION}/styles`, "styles.xml"],
        ...sheets.map(
          (_, index) =>
            [
              `rSheet${index + 1}`,
              `${RELATION}/worksheet`,
              `worksheets/sheet${index + 1}.xml`,
            ] as const,
        ),
      ]),
    },
    { name: "xl/styles.xml", data: styles.xml() },
    ...sheets.map((data, index) => ({
      name: `xl/worksheets/sheet${index + 1}.xml`,
      data,
    })),
  ]);
}

export function renderCsv(book: Book): Buffer {
  const calc = new SheetCalc(book);
  const [sheet] = book;
  const field = (row: number, column: number) => {
    const style = sheet.styles.get(cellName(row, column));
    const { value, hint } = calc.cell(0, row, column);
    const shown =
      typeof value === "number" && (style?.format ?? hint) === "date"
        ? serialDate(value).toISOString().slice(0, 10)
        : value instanceof SheetFault
          ? value.code
          : typeof value === "number"
            ? String(Number(value.toPrecision(15)))
            : typeof value === "boolean"
              ? String(value).toUpperCase()
              : (value ?? "");
    return /[",\n;]|^\s|\s$/.test(shown)
      ? `"${shown.replaceAll('"', '""')}"`
      : shown;
  };
  const text = sheet.rows
    .map((line, row) => line.map((_, column) => field(row, column)).join(","))
    .join("\r\n");
  return Buffer.from(`\ufeff${text}\r\n`, "utf8");
}
