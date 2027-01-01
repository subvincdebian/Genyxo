"use client";
import { useSyncExternalStore } from "react";

export type AutoPreference = "economy" | "balanced" | "quality";
export const AUTO_PREFERENCES: readonly AutoPreference[] = ["economy", "balanced", "quality"];

const PREFERENCE = "genyxo:auto-preference";
const CHOSEN = "genyxo:chat-model";
const CHANGED = "genyxo:model-choice";

const read = (key: string) => {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};
const memory = new Map<string, string>();
const current = (key: string) => memory.get(key) ?? read(key);
const write = (key: string, value: string) => {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {}
  document.dispatchEvent(new CustomEvent(CHANGED));
};

function subscribe(listener: () => void) {
  const outside = (event: StorageEvent) => {
    if (event.key) memory.delete(event.key);
    listener();
  };
  document.addEventListener(CHANGED, listener);
  window.addEventListener("storage", outside);
  return () => {
    document.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", outside);
  };
}

export function autoPreference(): AutoPreference {
  const value = current(PREFERENCE);
  return AUTO_PREFERENCES.find((item) => item === value) ?? "balanced";
}

export function useAutoPreference(): [AutoPreference, (value: AutoPreference) => void] {
  const preference = useSyncExternalStore(subscribe, autoPreference, () => "balanced" as const);
  return [
    preference,
    (value) => {
      write(PREFERENCE, value);
      document.dispatchEvent(new CustomEvent("genyxo:auto-preference", { detail: value }));
    },
  ];
}

export const rememberedModel = () => current(CHOSEN);
export const rememberModel = (id: string) => write(CHOSEN, id);
