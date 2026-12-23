import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { readVersion } from './contract';
import { isAction, type Action } from './history';

// Fixed command and event identifiers. No generic IPC, arbitrary paths, URLs or arguments.
export async function getDesktopVersion() {
  if (!isTauri()) throw new Error('Desktop runtime unavailable');
  return readVersion(await invoke<unknown>('desktop_version'));
}

export async function onNavigation(handle: (action: Action) => void) {
  if (!isTauri()) return () => {};
  return listen<unknown>('desktop:navigate', ({ payload }) => {
    if (isAction(payload)) handle(payload);
  });
}
