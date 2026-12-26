import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";

let image: string | null = null;
let asked: Promise<void> | null = null;
let tries = 0;
const listeners = new Set<() => void>();
const load = () =>
  api.avatar().then(
    (next) => {
      image = next;
      tries = 0;
      for (const listener of listeners) listener();
    },
    () => {
      asked = null;
      if (tries++ < 3)
        setTimeout(() => {
          if (listeners.size) asked ??= load();
        }, 15_000);
    },
  );
export function forgetAvatar() {
  asked = load();
}
export function clearAvatar() {
  asked = null;
  tries = 0;
  image = null;
}
export function useAvatar() {
  useEffect(() => {
    asked ??= load();
  }, []);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => image,
  );
}
