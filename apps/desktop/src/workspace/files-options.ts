export const places = ["auto", "right", "top"] as const;
export const tabSizes = [2, 4, 8] as const;
export type FilesOptions = Readonly<{
  tree: boolean;
  place: (typeof places)[number];
  wrap: boolean;
  tab: (typeof tabSizes)[number];
}>;

export function readFilesOptions(source: string | null): FilesOptions {
  let value: unknown = null;
  try {
    value = JSON.parse(source ?? "null");
  } catch {
    value = null;
  }
  const row: Partial<Record<keyof FilesOptions, unknown>> =
    typeof value === "object" && value !== null ? value : {};
  return {
    tree: row.tree !== false,
    place: places.find((item) => item === row.place) ?? "auto",
    wrap: row.wrap === true,
    tab: tabSizes.find((item) => item === row.tab) ?? 4,
  };
}
