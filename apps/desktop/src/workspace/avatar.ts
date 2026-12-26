import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";

let image: string | null = null;
let asked: Promise<void> | null = null;
const listeners = new Set<() => void>();
const load = () =>
  api.avatar().then(
    (next) => {
      image = next;
      for (const listener of listeners) listener();
    },
    () => {
      asked = null;
    },
  );
export function forgetAvatar() {
  asked = load();
}
export function clearAvatar() {
  asked = null;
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
