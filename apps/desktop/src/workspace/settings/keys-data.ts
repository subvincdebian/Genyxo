import {
  DEFAULT_INTERACTIONS,
  SHORTCUTS,
  type Shortcut,
} from "@/shared/lib/interaction-settings";
import { bindingsHere, bindingToSave } from "../shortcuts";
import { isRow, strings, text } from "../values";

export const MAX_KEYS = 4;
export type Keymap = Record<string, Shortcut>;
const first = DEFAULT_INTERACTIONS.shortcuts;
const listOf = (item: Shortcut) => [item.binding, ...(item.more ?? [])].join();

export const isUsual = (id: string, now: Shortcut) =>
  now.enabled === first[id].enabled && listOf(now) === listOf(first[id]);
export const toShortcut = (
  id: string,
  keys: readonly string[],
  enabled: boolean,
): Shortcut => {
  const [binding, ...more] = [...new Set(keys)]
    .slice(0, MAX_KEYS)
    .map((key) => bindingToSave(id, key));
  return binding
    ? { binding, enabled, more }
    : { binding: first[id].binding, enabled: false, more: [] };
};
export const conflictWith = (
  shortcuts: Readonly<Keymap>,
  id: string,
  binding: string,
) =>
  SHORTCUTS.find(
    (item) =>
      item.id !== id &&
      shortcuts[item.id].enabled &&
      bindingsHere(item.id, shortcuts[item.id]).includes(binding),
  )?.id ?? null;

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
      return isRow(item) && text(item.binding)
        ? [
            [
              id,
              {
                binding: text(item.binding),
                enabled: item.enabled !== false,
                more: strings(item.more).slice(0, MAX_KEYS - 1),
              },
            ],
          ]
        : [];
    }),
  );
}
