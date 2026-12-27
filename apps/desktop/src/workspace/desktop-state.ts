import {
  count,
  isRow,
  maybe,
  rows,
  strings,
  text,
  type Row,
} from "./values.ts";
import { isMac } from "./platform.ts";

export const awakeModes = ["off", "working", "always"] as const;
export type Awake = (typeof awakeModes)[number];
export const cacheLimits = [0, 256, 512, 1_024, 2_048] as const;
export type DesktopPrefs = Readonly<{
  tray: boolean;
  closeToTray: boolean;
  startHidden: boolean;
  awake: Awake;
  quick: boolean;
  quickKey: string;
  dictate: boolean;
  dictateKey: string;
  talk: boolean;
  talkKey: string;
  select: boolean;
  selectKey: string;
  downloads: string | null;
  askWhere: boolean;
  cacheLimit: number;
  words: readonly string[];
}>;
export type DesktopState = Readonly<{
  prefs: DesktopPrefs;
  autostart: boolean;
  folder: string | null;
  refused: readonly string[];
}>;
export const desktopDefaults: DesktopPrefs = {
  tray: false,
  closeToTray: false,
  startHidden: false,
  awake: "off",
  quick: false,
  quickKey: isMac ? "Alt+Space" : "Ctrl+Alt+Space",
  dictate: false,
  dictateKey: isMac ? "Alt+Shift+KeyD" : "Ctrl+Alt+KeyD",
  talk: false,
  talkKey: isMac ? "Alt+Shift+KeyG" : "Ctrl+Alt+KeyG",
  select: false,
  selectKey: isMac ? "Alt+Shift+KeyW" : "Ctrl+Alt+KeyW",
  downloads: null,
  askWhere: false,
  cacheLimit: 0,
  words: [],
};

export function readDesktop(value: unknown): DesktopState {
  const row = isRow(value) ? value : {};
  return {
    prefs: {
      tray: row.tray === true,
      closeToTray: row.closeToTray === true,
      startHidden: row.startHidden === true,
      awake: awakeModes.find((mode) => mode === row.awake) ?? "off",
      quick: row.quick === true,
      quickKey: text(row.quickKey, desktopDefaults.quickKey),
      dictate: row.dictate === true,
      dictateKey: text(row.dictateKey, desktopDefaults.dictateKey),
      talk: row.talk === true,
      talkKey: text(row.talkKey, desktopDefaults.talkKey),
      select: row.select === true,
      selectKey: text(row.selectKey, desktopDefaults.selectKey),
      downloads: maybe(row.downloads),
      askWhere: row.askWhere === true,
      cacheLimit: cacheLimits.find((size) => size === row.cacheLimit) ?? 0,
      words: strings(row.words),
    },
    autostart: row.autostart === true,
    folder: maybe(row.downloadsFolder),
    refused: strings(row.refused),
  };
}

export type StoragePart = Readonly<{
  id: string;
  bytes: number;
  files: number;
}>;
export function readStorage(value: unknown) {
  const row = isRow(value) ? value : {};
  return {
    parts: rows(row.parts, (part: Row): StoragePart | null => {
      const id = text(part.id);
      return id
        ? { id, bytes: count(part.bytes), files: count(part.files) }
        : null;
    }),
    clearing: row.clearing === true,
  };
}

const alone = /^(?:Shift\+)?(?:F(?:[1-9]|1\d|2[0-4])|Insert|Pause|ScrollLock)$/;
const held =
  /^(?=.*(?:Ctrl|Alt)\+)(?:(?:Ctrl|Alt|Shift)\+){1,3}(?:Key[A-Z]|Digit\d|F(?:[1-9]|1\d|2[0-4])|Space|Backquote|Insert|Pause|ScrollLock)$/;
export const globalBinding = (binding: string) =>
  alone.test(binding) || held.test(binding);
