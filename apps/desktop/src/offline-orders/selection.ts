import { analyzeOrders, type Analysis } from "../order-analysis/index.ts";

export const MAX_CSV_BYTES = 2_000_000;
const MAX_LABEL_CHARS = 128;

export type CsvInputCode = "type" | "empty" | "size" | "read" | "encoding" | "format" | "label";
export class CsvInputError extends Error {
  readonly code: CsvInputCode;
  readonly line?: number;

  constructor(code: CsvInputCode, line?: number) {
    super(code);
    this.code = code;
    this.line = line;
  }
}

type Selection = Pick<File, "name" | "size" | "arrayBuffer">;

/** Accept only a user-selected file object, never a path. Retain neither bytes nor its name. */
export async function readCsvSelection(file: Selection): Promise<Analysis> {
  if (!file.name.toLowerCase().endsWith(".csv")) throw new CsvInputError("type");
  const size = file.size;
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_CSV_BYTES) throw new CsvInputError("size");
  if (size === 0) throw new CsvInputError("empty");

  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    throw new CsvInputError("read");
  }
  if (bytes.byteLength !== size) throw new CsvInputError("read");

  let csv: string;
  try {
    csv = new TextDecoder("utf-8", { fatal:true }).decode(bytes);
  } catch {
    throw new CsvInputError("encoding");
  }

  let report: Analysis;
  try {
    report = analyzeOrders(csv);
  } catch (cause) {
    // Only structural line numbers cross into error UI, never the raw parser message.
    const line = cause instanceof Error ? /^CSV line (\d+)\b/u.exec(cause.message)?.[1] : undefined;
    throw new CsvInputError("format", line === undefined ? undefined : Number(line));
  }
  const check = (row: { id: string; status: string; firstLine: number }) => {
    if (row.id.length > MAX_LABEL_CHARS || row.status.length > MAX_LABEL_CHARS) {
      throw new CsvInputError("label", row.firstLine);
    }
  };
  for (const group of report.groups) group.rows.forEach(check);
  report.unpaid.forEach(check);
  return report;
}

/** Show invisible Unicode controls as literals; React still renders this as plain text. */
export function visibleCsvField(value: string): string {
  return value.replace(/[\p{Cc}\p{Cf}]/gu, char =>
    "\\u{" + char.codePointAt(0)?.toString(16).toUpperCase() + "}",
  );
}
