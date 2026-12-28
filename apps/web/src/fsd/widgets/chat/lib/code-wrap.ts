import { useSyncExternalStore } from "react";

const KEY = "genyxo:code-wrap";
const listeners = new Set<() => void>();
let wrapped: boolean | undefined;

const read = () => {
  if (wrapped === undefined)
    try {
      wrapped = localStorage.getItem(KEY) === "1";
    } catch {
      wrapped = false;
    }
  return wrapped;
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useCodeWrap = () => useSyncExternalStore(subscribe, read, () => false);

export function setCodeWrap(next: boolean) {
  wrapped = next;
  try {
    localStorage.setItem(KEY, next ? "1" : "0");
  } catch {
    listeners.forEach((listener) => listener());
    return;
  }
  listeners.forEach((listener) => listener());
}
