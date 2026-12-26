import {
  mergeInteractions,
  type InteractionSettings,
} from "@/shared/lib/interaction-settings";
import {
  decodeFocus,
  encodeFocus,
  FOCUS_KEY,
} from "../../native-workspace/wellbeing";
import { readLang, validateAppearance, type Lang } from "../../p02/preferences";
import { readDesktop } from "../desktop-state";
import { readOwn, type OwnSettings } from "../own-settings";
import { readThemeValue, type Theme } from "../theme";
import { isRow, text } from "../values";

const MARK = "genyxo-settings";
const lists = /^genyxo\.desktop\.list\.[\w-]+\.v1$/;
const petKeys = [
  "genyxo.desktop.pet-model.v1",
  "genyxo.desktop.pet-screen.v1",
] as const;
export type Moved = Readonly<{
  appearance: ReturnType<typeof validateAppearance>;
  lang: Lang;
  theme: Theme;
  own: OwnSettings;
  interactions: InteractionSettings;
  focus: string;
  desktop: ReturnType<typeof readDesktop>;
  kept: Readonly<Record<string, string>>;
}>;

export function packSettings(
  input: Readonly<{
    appearance: unknown;
    lang: string;
    theme: Theme;
    own: OwnSettings;
    interactions: InteractionSettings;
    desktop: Readonly<{ prefs: object; autostart: boolean }> | null;
  }>,
  storage: Storage,
): string {
  const kept: Record<string, string> = {};
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index) ?? "";
    if (lists.test(key) || petKeys.some((name) => name === key))
      kept[key] = storage.getItem(key) ?? "";
  }
  const { desktop, ...rest } = input;
  return JSON.stringify(
    {
      kind: MARK,
      version: 1,
      ...rest,
      focus: JSON.parse(encodeFocus(decodeFocus(storage.getItem(FOCUS_KEY)))),
      desktop: desktop && {
        ...desktop.prefs,
        downloads: null,
        words: [],
        autostart: desktop.autostart,
      },
      kept,
    },
    null,
    2,
  );
}

export function unpackSettings(source: string): Moved {
  if (source.length > 2_000_000) throw new Error("large");
  const row: unknown = JSON.parse(source);
  if (!isRow(row) || row.kind !== MARK || row.version !== 1)
    throw new Error("unknown");
  const kept = isRow(row.kept) ? row.kept : {};
  return {
    appearance: validateAppearance(row.appearance),
    lang: readLang(row.lang),
    theme: readThemeValue(row.theme),
    own: readOwn(row.own),
    interactions: mergeInteractions(
      isRow(row.interactions) ? row.interactions : {},
    ),
    focus: encodeFocus(decodeFocus(JSON.stringify(row.focus ?? null))),
    desktop: readDesktop(row.desktop),
    kept: Object.fromEntries(
      Object.entries(kept)
        .filter(
          ([key, value]) =>
            typeof value === "string" &&
            value.length <= 20_000 &&
            (lists.test(key) || petKeys.some((name) => name === key)),
        )
        .map(([key, value]) => [key, text(value)]),
    ),
  };
}
