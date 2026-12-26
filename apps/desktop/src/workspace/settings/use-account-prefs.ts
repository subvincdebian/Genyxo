import { useCallback, useRef } from "react";
import { api } from "../api";
import type { Preferences } from "../contracts";
import { useFeedback } from "../ui";
import { useRemote } from "../use-remote";

export function useAccountPrefs() {
  const { report } = useFeedback();
  const source = useRemote(api.preferences);
  const { change, data } = source;
  const latest = useRef(data);
  latest.current = data;
  const save = useCallback(
    async (patch: Partial<Omit<Preferences, "full">>): Promise<boolean> => {
      const before = latest.current;
      change((current) => ({ ...current, ...patch }));
      try {
        const saved = await api.savePreferences(patch);
        change(() => saved);
        return true;
      } catch (error) {
        if (before)
          change((current) => ({
            ...current,
            ...Object.fromEntries(
              Object.keys(patch).map((key) => [
                key,
                before[key as keyof Preferences],
              ]),
            ),
          }));
        report(error, () => void save(patch));
        return false;
      }
    },
    [change, report],
  );
  return { source, save };
}
