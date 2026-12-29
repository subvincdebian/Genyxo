import { useCallback } from "react";
import { api } from "./api";
import type { TrashKind } from "./contracts";
import { usePreferences } from "./preferences-context";
import { useFeedback } from "./ui";

export function useDeleted() {
  const { t } = usePreferences();
  const { notify, report } = useFeedback();
  return useCallback((
    kind: TrashKind,
    ids: readonly number[],
    text: string,
    restored: () => unknown,
  ) => {
    if (!ids.length) return;
    const restore = (left: readonly number[]) =>
      void Promise.allSettled(left.map((id) => api.restore(kind, id))).then(
        (results) => {
          const missed = left.filter(
            (_, index) => results[index].status === "rejected",
          );
          const failure = results.find((item) => item.status === "rejected");
          if (failure) report(failure.reason, () => restore(missed));
          restored();
        },
      );
    notify(text, {
      action: { label: t("Undo", "Отменить"), run: () => restore(ids) },
    });
  }, [notify, report, t]);
}
