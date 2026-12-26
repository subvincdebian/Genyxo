export type Row = Readonly<Record<string, unknown>>;

export const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const text = (value: unknown, fallback = ""): string =>
  typeof value === "string" ? value : fallback;
export const maybe = (value: unknown): string | null =>
  typeof value === "string" && value ? value : null;
export const chatTitle = (value: unknown): string =>
  /^new chat$/i.test(text(value).trim()) ? "" : text(value);
export const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;
export const identity = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
export const strings = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
export function rows<T>(
  value: unknown,
  read: (row: Row) => T | null,
): readonly T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = isRow(item) ? read(item) : null;
    return parsed === null ? [] : [parsed];
  });
}
