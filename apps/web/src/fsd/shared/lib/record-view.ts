export type RecordValue = string | number;
export type RecordColumn<T> = Readonly<{
  id: string;
  value: (item: T) => RecordValue;
}>;
export type RecordFilter<T> = Readonly<{
  id: string;
  options: readonly Readonly<{ id: string; match: (item: T) => boolean }>[];
}>;
export type RecordView = Readonly<{
  sort: string;
  down: boolean;
  filters: Readonly<Record<string, string>>;
  hidden: readonly string[];
  group: string;
}>;
export type RecordGroup<T> = Readonly<{ id: string; items: readonly T[] }>;

export const EMPTY_VIEW: RecordView = {
  sort: "",
  down: false,
  filters: {},
  hidden: [],
  group: "",
};

const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function readRecordView(raw: string | null, initial: RecordView) {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (!isRow(saved)) return initial;
    const filters = isRow(saved.filters)
      ? Object.fromEntries(
          Object.entries(saved.filters)
            .filter(
              (entry): entry is [string, string] =>
                typeof entry[1] === "string",
            )
            .slice(0, 12),
        )
      : initial.filters;
    return {
      sort: typeof saved.sort === "string" ? saved.sort : initial.sort,
      down: typeof saved.down === "boolean" ? saved.down : initial.down,
      filters,
      hidden: Array.isArray(saved.hidden)
        ? saved.hidden
            .filter((id): id is string => typeof id === "string")
            .slice(0, 24)
        : initial.hidden,
      group: typeof saved.group === "string" ? saved.group : initial.group,
    } satisfies RecordView;
  } catch {
    return initial;
  }
}

export function compareValues(left: RecordValue, right: RecordValue) {
  if (typeof left === "number" && typeof right === "number")
    return left - right;
  return String(left).localeCompare(String(right), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

const words = (text: string) =>
  text.toLowerCase().split(/\s+/).filter(Boolean);

function passes<T>(
  item: T,
  filters: readonly RecordFilter<T>[],
  chosen: RecordView["filters"],
  except?: string,
) {
  return filters.every((filter) => {
    if (filter.id === except) return true;
    const option = filter.options.find(({ id }) => id === chosen[filter.id]);
    return !option || option.match(item);
  });
}

export function shapeRecords<T>({
  items,
  query,
  text,
  columns,
  filters,
  view,
}: {
  items: readonly T[];
  query: string;
  text: (item: T) => string;
  columns: readonly RecordColumn<T>[];
  filters: readonly RecordFilter<T>[];
  view: RecordView;
}) {
  const asked = words(query);
  const found = asked.length
    ? items.filter((item) => {
        const source = text(item).toLowerCase();
        return asked.every((word) => source.includes(word));
      })
    : items;
  const counts = Object.fromEntries(
    filters.map((filter) => {
      const rest = found.filter((item) =>
        passes(item, filters, view.filters, filter.id),
      );
      return [
        filter.id,
        Object.fromEntries([
          ["", rest.length],
          ...filter.options.map((option) => [
            option.id,
            rest.filter(option.match).length,
          ]),
        ]) as Record<string, number>,
      ];
    }),
  );
  const shown = found.filter((item) => passes(item, filters, view.filters));
  const column = columns.find(({ id }) => id === view.sort);
  const sorted = column
    ? shown
        .map((item, index) => ({ item, index, value: column.value(item) }))
        .sort(
          (left, right) =>
            compareValues(left.value, right.value) * (view.down ? -1 : 1) ||
            left.index - right.index,
        )
        .map(({ item }) => item)
    : shown;
  const divide = filters.find(({ id }) => id === view.group);
  const groups: readonly RecordGroup<T>[] = divide
    ? [
        ...divide.options.map(({ id, match }) => ({
          id,
          items: sorted.filter(
            (item) =>
              match(item) &&
              divide.options.find((option) => option.match(item))?.id === id,
          ),
        })),
        {
          id: "",
          items: sorted.filter(
            (item) => !divide.options.some((option) => option.match(item)),
          ),
        },
      ].filter((group) => group.items.length)
    : [{ id: "", items: sorted }];
  return {
    items: groups.flatMap((group) => group.items),
    groups,
    counts,
  };
}

export function pickRecords(
  order: readonly string[],
  picked: ReadonlySet<string>,
  id: string,
  anchor: string | null,
  range: boolean,
): ReadonlySet<string> {
  const next = new Set(picked);
  const from = anchor === null ? -1 : order.indexOf(anchor);
  const to = order.indexOf(id);
  if (range && from >= 0 && to >= 0) {
    for (const item of order.slice(Math.min(from, to), Math.max(from, to) + 1))
      next.add(item);
    return next;
  }
  if (!next.delete(id)) next.add(id);
  return next;
}

const cell = (value: RecordValue) => {
  const text = String(value);
  const safe =
    typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
export const recordsToCsv = (rows: readonly (readonly RecordValue[])[]) =>
  `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;

const units = ["B", "KB", "MB", "GB", "TB"] as const;
export function sizeText(bytes: number, locale?: string) {
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString(locale, {
    maximumFractionDigits: unit === 0 || value >= 100 ? 0 : 1,
  })} ${units[unit]}`;
}
