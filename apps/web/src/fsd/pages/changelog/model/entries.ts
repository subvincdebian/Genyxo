export interface ChangelogEntry {
  readonly key: string;
  readonly date: string;
  readonly version?: string;
  readonly items: number;
}

export const CHANGELOG: readonly ChangelogEntry[] = [
  { key: "desktop_0_5_0", date: "2026-12-28", version: "0.5.0", items: 6 },
  { key: "site_keys", date: "2026-12-28", items: 3 },
  { key: "desktop_0_4_0", date: "2026-12-26", version: "0.4.0", items: 3 },
  { key: "desktop_0_3_0", date: "2026-12-26", version: "0.3.0", items: 4 },
  { key: "site_projects", date: "2026-12-23", items: 3 },
  { key: "desktop_0_2_0", date: "2026-12-23", version: "0.2.0", items: 3 },
];

export function entryItems(entry: ChangelogEntry): string[] {
  return Array.from(
    { length: entry.items },
    (_, index) => `pages.changelog.entries.${entry.key}.item_${index + 1}`,
  );
}

export const entryAnchor = (entry: ChangelogEntry) => entry.key.replaceAll("_", "-");
