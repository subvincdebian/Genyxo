export type FilterGroup = Readonly<{
  label: string;
  changed: boolean;
  options: readonly Readonly<{
    label: string;
    checked: boolean;
    onSelect: () => void;
  }>[];
}>;

export function filterGroup<T extends string>(
  label: string,
  value: T,
  options: readonly (readonly [T, string])[],
  onChange: (value: T) => void,
): FilterGroup {
  return {
    label,
    changed: value !== options[0][0],
    options: options.map(([id, name]) => ({
      label: name,
      checked: id === value,
      onSelect: () => onChange(id),
    })),
  };
}

export const includesText = (needle: string, ...values: readonly string[]) =>
  values.join(" ").toLowerCase().includes(needle.trim().toLowerCase());

export const byName =
  <T>(name: (item: T) => string) =>
  (first: T, second: T) =>
    name(first).localeCompare(name(second), undefined, {
      numeric: true,
      sensitivity: "base",
    });

export const byNextRun = (
  first: { nextRunAt: string | null },
  second: { nextRunAt: string | null },
) => {
  const at = (value: string | null) =>
    value ? Date.parse(value) || Infinity : Infinity;
  const [one, two] = [at(first.nextRunAt), at(second.nextRunAt)];
  return one === two ? 0 : one - two;
};
