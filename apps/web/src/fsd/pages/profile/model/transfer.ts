import { parseAppearance } from "@/shared/lib/appearance";
import {
  mergeInteractions,
  type InteractionSettings,
} from "@/shared/lib/interaction-settings";
import {
  readPersonal,
  type PersonalSettings,
} from "@/shared/lib/personal-settings";
import type { Theme } from "@/shared/lib/theme";

const KIND = "genyxo-site-settings";
const LIST = /^genyxo\.settings\.list\.[\w-]+\.v1$/;
const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export type MovedSettings = Readonly<{
  appearance: ReturnType<typeof parseAppearance>;
  mode: Theme;
  personal: PersonalSettings;
  interactions: InteractionSettings;
  lists: Readonly<Record<string, string>>;
}>;

export function readLists(storage: Storage): Record<string, string> {
  return Object.fromEntries(
    Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key): key is string => key !== null && LIST.test(key))
      .map((key) => [key, storage.getItem(key) ?? ""]),
  );
}
export const packSettings = (settings: MovedSettings) =>
  JSON.stringify({ kind: KIND, version: 1, ...settings }, null, 2);
export function unpackSettings(source: string): MovedSettings {
  if (source.length > 2_000_000) throw new Error("large");
  const row: unknown = JSON.parse(source);
  if (!isRow(row) || row.kind !== KIND || row.version !== 1)
    throw new Error("unknown");
  return {
    appearance: parseAppearance(row.appearance),
    mode: row.mode === "light" || row.mode === "dark" ? row.mode : "system",
    personal: readPersonal(row.personal),
    interactions: mergeInteractions(
      isRow(row.interactions) ? row.interactions : {},
    ),
    lists: Object.fromEntries(
      Object.entries(isRow(row.lists) ? row.lists : {}).filter(
        (entry): entry is [string, string] =>
          LIST.test(entry[0]) &&
          typeof entry[1] === "string" &&
          entry[1].length <= 20_000,
      ),
    ),
  };
}
