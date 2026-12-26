import {
  DEFAULT_INTERACTIONS,
  SHORTCUTS,
  type Shortcut,
} from "@/shared/lib/interaction-settings";

export type Keymap = Record<string, Shortcut>;
export const MAX_KEYS = 4;
export const RECOMMENDED: readonly string[] = [
  "new",
  "search",
  "send",
  "stop",
  "dictate",
  "sidebar",
  "settings",
  "help",
];
const first = DEFAULT_INTERACTIONS.shortcuts;
const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const keysOf = (item: Shortcut): readonly string[] => [
  ...new Set([item.binding, ...(item.more ?? [])]),
];
export const isUsual = (id: string, now: Shortcut) =>
  now.enabled === first[id].enabled &&
  keysOf(now).join() === keysOf(first[id]).join();
export const toShortcut = (
  id: string,
  keys: readonly string[],
  enabled: boolean,
): Shortcut => {
  const [binding = first[id].binding, ...more] = [...new Set(keys)].slice(
    0,
    MAX_KEYS,
  );
  return { binding, enabled, more };
};
export const packKeys = (shortcuts: Readonly<Keymap>) =>
  JSON.stringify({ kind: "genyxo-keys", version: 1, shortcuts }, null, 2);
export function unpackKeys(source: string): Keymap {
  const row: unknown = JSON.parse(source);
  if (!isRow(row) || row.kind !== "genyxo-keys" || !isRow(row.shortcuts))
    throw new Error("unknown");
  const found = row.shortcuts;
  return Object.fromEntries(
    SHORTCUTS.flatMap(({ id }) => {
      const item = found[id];
      if (!isRow(item) || typeof item.binding !== "string") return [];
      const more = Array.isArray(item.more)
        ? item.more.filter((key): key is string => typeof key === "string")
        : [];
      return [
        [id, toShortcut(id, [item.binding, ...more], item.enabled !== false)],
      ];
    }),
  );
}
