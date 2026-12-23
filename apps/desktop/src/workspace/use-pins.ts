import { useCallback } from "react";
import { api } from "./api";
import type { PinKind } from "./contracts";
import { useFeedback } from "./ui";
import { useRemote } from "./use-remote";

export function usePins(kind: PinKind) {
  const { report } = useFeedback();
  const { data, change } = useRemote(api.pins);
  const pinned = new Set(data?.[kind]);
  const toggle = useCallback(
    (id: string | number, value: boolean) => {
      const key = String(id);
      const mark = (on: boolean) =>
        change((pins) => ({
          ...pins,
          [kind]: [
            ...pins[kind].filter((item) => item !== key),
            ...(on ? [key] : []),
          ],
        }));
      mark(value);
      void api.savePin(kind, key, value).catch((error: unknown) => {
        mark(!value);
        report(error);
      });
    },
    [change, kind, report],
  );
  const first = <T>(items: readonly T[], id: (item: T) => string | number) => [
    ...items.filter((item) => pinned.has(String(id(item)))),
    ...items.filter((item) => !pinned.has(String(id(item)))),
  ];
  return { has: (id: string | number) => pinned.has(String(id)), toggle, first };
}
