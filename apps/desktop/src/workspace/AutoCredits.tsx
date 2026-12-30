import { useEffect, useSyncExternalStore } from "react";
import { AUTO_CREDITS } from "@/entities/chat-model";
import { api } from "./api";
import { useRoute } from "./model-choice";
import { usePreferences } from "./preferences-context";
import { Switch, useFeedback } from "./ui";

type State = Readonly<{ on: boolean; ready: boolean }>;

const listeners = new Set<() => void>();
let state: State = { on: false, ready: false };
let saving = 0;

const set = (next: State) => {
  state = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function loadAutoCredits() {
  if (saving) return;
  api.preferences().then(
    ({ autoCredits, autoCreditsReady }) => {
      if (!saving) set({ on: autoCredits, ready: autoCreditsReady });
    },
    () => undefined,
  );
}

export function AutoCredits() {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const [route] = useRoute();
  const { on, ready } = useSyncExternalStore(subscribe, () => state);
  useEffect(loadAutoCredits, []);
  if (!ready) return null;
  const save = (value: boolean) => {
    const before = state;
    set({ ...state, on: value });
    saving += 1;
    api
      .savePreferences({ autoCredits: value })
      .catch((reason: unknown) => {
        if (saving === 1) set(before);
        report(reason, () => save(value));
      })
      .finally(() => {
        saving -= 1;
      });
  };
  const most = AUTO_CREDITS[route];
  return (
    <div className="gx-auto-credits">
      <span className="gx-item-label">
        {t("Use credits", "Тратить кредиты")}
        <small>
          {t(
            `Harder tasks only, up to ${most} credits`,
            `Только на сложные задачи, до ${most} кредитов`,
          )}
        </small>
      </span>
      <Switch
        label={t("Use credits", "Тратить кредиты")}
        checked={on}
        onChange={save}
      />
    </div>
  );
}
