import { useSyncExternalStore } from "react";
import {
  DEFAULT_INTERACTIONS,
  mergeInteractions,
  type InteractionSettings,
} from "@/shared/lib/interaction-settings";
import type { SendKey } from "../p02/preferences";
import { api } from "./api";
import { readFailure } from "./contracts";
import { bindKeys } from "./shortcuts";
import { isRow } from "./values";

export type { InteractionSettings };
export type SyncState = "ready" | "saving" | "outdated" | "failed";
type Snapshot = Readonly<{ settings: InteractionSettings; sync: SyncState }>;

const storageKey = "genyxo.desktop.interactions.v1";
const sendBindings: Readonly<Record<Exclude<SendKey, "off">, string>> = {
  enter: "Enter",
  "ctrl-enter": "Ctrl+Enter",
  "shift-enter": "Shift+Enter",
  "alt-enter": "Alt+Enter",
};
const listeners = new Set<() => void>();
let owner: string | null = null;
let waiting: Partial<InteractionSettings> = {};
let sending: Promise<void> | null = null;

function first(): InteractionSettings {
  let voice: string | null = null;
  let send: SendKey = "enter";
  try {
    voice = localStorage.getItem("genyxo.desktop.voice.v1");
    send = JSON.parse(
      localStorage.getItem("genyxo.desktop.appearance.v1") ?? "{}",
    ).sendKey;
  } catch {
    send = "enter";
  }
  const { shortcuts } = DEFAULT_INTERACTIONS;
  const chosen =
    send === "off"
      ? { ...shortcuts.send, enabled: false }
      : { binding: sendBindings[send] ?? "Enter", enabled: true };
  const taken = chosen.binding === shortcuts.backgroundSend.binding;
  return mergeInteractions({
    ...(voice ? { voice } : {}),
    shortcuts: {
      send: chosen,
      ...(taken
        ? { backgroundSend: { binding: "Ctrl+Shift+Enter", enabled: true } }
        : {}),
    },
  });
}
function read(): InteractionSettings {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(storageKey) ?? "null",
    );
    return isRow(saved) ? mergeInteractions(saved) : first();
  } catch {
    return first();
  }
}

let snapshot: Snapshot = { settings: read(), sync: "ready" };
bindKeys(snapshot.settings.shortcuts);

function set(next: Partial<Snapshot>, keep = true) {
  snapshot = { ...snapshot, ...next };
  if (next.settings) {
    bindKeys(next.settings.shortcuts);
    if (keep)
      try {
        localStorage.setItem(storageKey, JSON.stringify(next.settings));
      } catch {
        snapshot = { ...snapshot };
      }
  }
  for (const listener of listeners) listener();
}

export const interactions = () => snapshot.settings;
export function onInteractions(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const useInteractions = () =>
  useSyncExternalStore(onInteractions, () => snapshot);

const together = (
  base: Partial<InteractionSettings>,
  patch: Partial<InteractionSettings>,
): Partial<InteractionSettings> => ({
  ...base,
  ...patch,
  ...(base.shortcuts || patch.shortcuts
    ? { shortcuts: { ...base.shortcuts, ...patch.shortcuts } }
    : {}),
});
const trouble = (error: unknown): SyncState =>
  readFailure(error).code === "outdated" ? "outdated" : "failed";

async function flush() {
  while (Object.keys(waiting).length) {
    const patch = waiting;
    waiting = {};
    set({ sync: "saving" });
    try {
      await api.saveInteractions(patch);
      set({ sync: "ready" });
    } catch (error) {
      waiting = together(patch, waiting);
      set({ sync: trouble(error) });
      return;
    }
  }
}
export function syncInteractions() {
  sending ??= flush().finally(() => {
    sending = null;
  });
  return sending;
}
export function updateInteractions(patch: Partial<InteractionSettings>) {
  waiting = together(waiting, patch);
  set({ settings: mergeInteractions(together(snapshot.settings, patch)) });
  void syncInteractions();
}

export async function loadInteractions(account: string) {
  if (owner !== account) waiting = {};
  owner = account;
  try {
    const remote = await api.interactions();
    if (owner !== account) return;
    const known = Object.fromEntries(
      Object.entries(remote).filter(([, value]) => value !== null),
    );
    set({
      settings: mergeInteractions(
        together(together(snapshot.settings, known), waiting),
      ),
      sync: "ready",
    });
    void syncInteractions();
  } catch (error) {
    if (owner === account) set({ sync: trouble(error) });
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey) set({ settings: read() }, false);
  });
  window.addEventListener("online", () => void syncInteractions());
}
