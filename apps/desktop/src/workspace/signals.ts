import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

export type Signal =
  | "attach"
  | "ask"
  | "quote"
  | "activity"
  | "changes"
  | "tasks"
  | "dictate"
  | "talk"
  | "model"
  | "focus"
  | "again"
  | "fill"
  | "folder"
  | "terminal"
  | "project"
  | "schedule"
  | "meeting"
  | "trusted"
  | "page-search"
  | "file-search"
  | "file-tree"
  | "file-open"
  | "file-view"
  | "artifact"
  | "artifact-open"
  | "browser-tab"
  | "browser-url"
  | "browser-small"
  | "browser-marks"
  | "files";
type Handler = (value: string) => void;

const handlers = new Map<Signal, Handler[]>();
const waiting = new Map<Signal, string>();

export const hasSignal = (name: Signal) =>
  (handlers.get(name)?.length ?? 0) > 0;

export function signal(name: Signal, value = "") {
  const handler = handlers.get(name)?.at(-1);
  if (handler) handler(value);
  else waiting.set(name, value);
}

export function useSignal(name: Signal, handler: Handler): () => void {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  const stable = useCallback<Handler>((value) => latest.current(value), []);
  const claim = useCallback(() => {
    const others = handlers.get(name)?.filter((item) => item !== stable) ?? [];
    handlers.set(name, [...others, stable]);
  }, [name, stable]);
  useEffect(() => {
    claim();
    const value = waiting.get(name);
    if (value !== undefined) {
      waiting.delete(name);
      stable(value);
    }
    return () => {
      handlers.set(
        name,
        handlers.get(name)?.filter((item) => item !== stable) ?? [],
      );
    };
  }, [claim, name, stable]);
  return claim;
}
