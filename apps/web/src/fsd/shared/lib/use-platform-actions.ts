"use client";

import { useCallback, type SyntheticEvent } from "react";
import { usePlatformStore } from "@/shared/model/platform-store";

export type ActionDispatcher = (
  name: string,
  event: SyntheticEvent<Element>,
) => void;

export function usePlatformActions(): {
  dispatch: ActionDispatcher;
  ready: boolean;
} {
  const pushToast = usePlatformStore((s) => s.pushToast);

  const dispatch = useCallback<ActionDispatcher>(
    (name, event) => {
      switch (name) {
        case "copyEmail":
        case "copyLink": {
          const text =
            (event.currentTarget as HTMLElement | null)?.dataset?.copy ||
            window.location.href;
          void navigator.clipboard?.writeText(text).then(() => {
            pushToast("Copied to clipboard", "success");
          });
          break;
        }
        default:
          break;
      }
    },
    [pushToast],
  );

  return { dispatch, ready: true };
}
