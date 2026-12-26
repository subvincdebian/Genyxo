import { useCallback, useEffect, useRef, useState } from "react";

export type FeedPage<T> = Readonly<{
  items: readonly T[];
  next: string | null;
}>;

export function useFeed<T>(load: (cursor: string) => Promise<FeedPage<T>>) {
  const [state, setState] = useState<{
    items: readonly T[];
    next: string | null;
    loading: boolean;
    error: Error | null;
  }>({ items: [], next: "", loading: true, error: null });
  const turn = useRef(0);
  const read = useCallback(
    (cursor: string) => {
      const mine = ++turn.current;
      void load(cursor).then(
        (page) => {
          if (mine !== turn.current) return;
          setState((now) => ({
            items: cursor ? [...now.items, ...page.items] : page.items,
            next: page.next,
            loading: false,
            error: null,
          }));
        },
        (error: Error) => {
          if (mine === turn.current)
            setState((now) => ({ ...now, loading: false, error }));
        },
      );
    },
    [load],
  );
  useEffect(() => {
    read("");
    return () => {
      turn.current += 1;
    };
  }, [read]);
  const start = (cursor: string) => {
    setState((now) => ({ ...now, loading: true, error: null }));
    read(cursor);
  };
  return {
    ...state,
    more: () => start(state.next ?? ""),
    refresh: () => start(""),
    reload: () => read(""),
    change: (next: (items: readonly T[]) => readonly T[]) =>
      setState((now) => ({ ...now, items: next(now.items) })),
  };
}
