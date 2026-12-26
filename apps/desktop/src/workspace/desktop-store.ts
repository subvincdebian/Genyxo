import { useSyncExternalStore } from "react";
import { api } from "./api";
import type { DesktopPrefs, DesktopState } from "./desktop-state";

type Snapshot = Readonly<{ state: DesktopState | null; error: unknown }>;
let snapshot: Snapshot = { state: null, error: null };
let loading: Promise<void> | null = null;
let queue: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

function set(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}
export function loadDesktop() {
  loading ??= api.desktop().then(
    (state) => set({ state, error: null }),
    (error: unknown) => {
      loading = null;
      set({ state: snapshot.state, error });
    },
  );
  return loading;
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  void loadDesktop();
  return () => {
    listeners.delete(listener);
  };
};
export const useDesktop = () => useSyncExternalStore(subscribe, () => snapshot);
export async function desktopState() {
  await loadDesktop();
  return snapshot.state;
}

export function saveDesktop(
  patch: Partial<DesktopPrefs>,
  autostart?: boolean,
): Promise<void> {
  const before = snapshot.state;
  if (!before) return Promise.resolve();
  set({
    error: null,
    state: {
      ...before,
      autostart: autostart ?? before.autostart,
      prefs: { ...before.prefs, ...patch },
    },
  });
  const run = queue.then(async () => {
    const now = snapshot.state;
    if (!now) return;
    try {
      const state = await api.saveDesktop(now.prefs, now.autostart);
      set({ state, error: null });
    } catch (error) {
      const state = await api.desktop().catch(() => before);
      set({ state, error: null });
      throw error;
    }
  });
  queue = run.catch(() => {});
  return run;
}
export async function chooseDownloads(usual: boolean) {
  set({ state: await api.desktopFolder(usual), error: null });
}
