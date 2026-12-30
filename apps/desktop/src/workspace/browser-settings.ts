import { isRow, strings } from "./values.ts";

export type Keep = "always" | "quit" | "tab";
export type BrowserSettings = Readonly<{
  keep: Keep;
  inside: boolean;
  trusted: readonly string[];
}>;
type Store = Pick<globalThis.Storage, "getItem" | "setItem">;

const key = "genyxo.desktop.browser-settings.v1";
const keeps: readonly Keep[] = ["always", "quit", "tab"];

export function readSettings(storage: Store): BrowserSettings {
  let value: unknown;
  try {
    value = JSON.parse(storage.getItem(key) ?? "null");
  } catch {
    value = null;
  }
  const row = isRow(value) ? value : {};
  return {
    keep: keeps.find((keep) => keep === row.keep) ?? "always",
    inside: row.inside === true,
    trusted: strings(row.trusted).filter(Boolean).slice(0, 400),
  };
}

export class SettingsStore {
  private value: BrowserSettings;
  private readonly storage: Store;
  private readonly tell: (settings: BrowserSettings) => void;
  private readonly listeners = new Set<() => void>();

  constructor(storage: Store, tell: (settings: BrowserSettings) => void) {
    this.storage = storage;
    this.tell = tell;
    this.value = readSettings(storage);
  }

  readonly get = () => this.value;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(patch: Partial<BrowserSettings>) {
    this.value = { ...this.value, ...patch };
    this.storage.setItem(key, JSON.stringify(this.value));
    this.tell(this.value);
    for (const listener of this.listeners) listener();
  }

  trust(host: string, on: boolean) {
    const rest = this.value.trusted.filter((item) => item !== host);
    this.set({ trusted: on ? [...rest, host] : rest });
  }
}
