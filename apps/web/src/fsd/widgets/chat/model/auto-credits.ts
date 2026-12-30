"use client";
import { useEffect, useSyncExternalStore } from "react";
import { workspaceRequest } from "@/features/workspace";

type AutoCredits = Readonly<{ on: boolean; ready: boolean }>;
type Answer = { autoCredits?: boolean; autoCreditsReady?: boolean };

const OFF: AutoCredits = { on: false, ready: false };
const listeners = new Set<() => void>();
let state = OFF;
let saving = 0;

const set = (next: AutoCredits) => {
  if (next.on === state.on && next.ready === state.ready) return;
  state = next;
  listeners.forEach((listener) => listener());
  document.dispatchEvent(new CustomEvent("genyxo:auto-preference"));
};
const take = (answer: Answer) => set({ on: answer.autoCredits === true, ready: answer.autoCreditsReady === true });
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const spendsCredits = () => state.on && state.ready;

async function load() {
  if (saving) return;
  try {
    const answer = await workspaceRequest<Answer>("preferences");
    if (!saving) take(answer);
  } catch {
    if (!saving) set(OFF);
  }
}

export async function saveAutoCredits(on: boolean) {
  const before = state;
  set({ ...state, on });
  saving += 1;
  try {
    const answer = await workspaceRequest<Answer>("preferences", { method: "PATCH", body: JSON.stringify({ autoCredits: on }) });
    if (saving === 1) take(answer);
  } catch {
    if (saving === 1) set(before);
  } finally {
    saving -= 1;
  }
}

export function useAutoCredits(open: boolean): AutoCredits {
  useEffect(() => {
    void load();
  }, [open]);
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => OFF,
  );
}
