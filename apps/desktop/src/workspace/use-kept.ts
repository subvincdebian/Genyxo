import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const values = new Map<string, unknown>();
const places = new Map<string, number>();

export function forgetKept() {
  values.clear();
  places.clear();
}

export function useKept<T>(key: string, initial: T, asked?: T) {
  const [value, setValue] = useState<T>(
    () => asked ?? (values.has(key) ? (values.get(key) as T) : initial),
  );
  useEffect(() => {
    values.set(key, value);
  }, [key, value]);
  return [value, setValue] as const;
}

export function useKeptScroll(key: string | undefined, ready: boolean) {
  const element = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (!key || !ready || restored.current || !element.current) return;
    restored.current = true;
    element.current.scrollTop = places.get(key) ?? 0;
  }, [key, ready]);
  const onScroll = useCallback(() => {
    if (key && restored.current && element.current)
      places.set(key, element.current.scrollTop);
  }, [key]);
  return { ref: element, onScroll };
}
