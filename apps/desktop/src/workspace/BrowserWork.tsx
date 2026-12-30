import { useEffect } from "react";
import { browserApi } from "./browser-api";
import { browserAgent, browserStore, hasBrowser } from "./browser-instance";
import { inChrome } from "./browser-task";
import { BrowserSteps as Steps, BrowserStrip as Strip } from "./BrowserSteps";
import type { Message } from "./chat-state";
import { usePreferences } from "./preferences-context";
import { signal } from "./signals";
import { calm } from "./theme";
import { useFeedback } from "./ui";

export function BrowserHost() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  useEffect(() => {
    browserAgent.words = {
      working: t("Genyxo is working", "Genyxo работает"),
      deciding: t("Your decision is needed", "Нужно ваше решение"),
      yours: t("You are in control", "Вы управляете"),
      done: t("Done", "Готово"),
      thinking: t("Thinking", "Думаю"),
      stop: t("Stop", "Остановить"),
      take: t("Take control", "Взять управление"),
      go: t("Continue", "Продолжить"),
    };
    browserAgent.calm = calm;
  }, [t]);
  useEffect(() => {
    if (!hasBrowser) return;
    browserStore.onRefused = (name) =>
      notify(
        t(
          `Genyxo does not download programs: ${name}`,
          `Genyxo не скачивает программы: ${name}`,
        ),
        { tone: "error" },
      );
    browserStore.onDownload = (file) => {
      if (file.state === "running") return;
      notify(
        file.state === "done"
          ? t(`Downloaded: ${file.name}`, `Скачано: ${file.name}`)
          : t(`Not downloaded: ${file.name}`, `Не скачалось: ${file.name}`),
        file.state === "done"
          ? {
              action: {
                label: t("Show", "Показать"),
                run: () => void browserApi.folder(file.id).catch(() => {}),
              },
            }
          : { tone: "error" },
      );
    };
  }, [notify, t]);
  return null;
}

const show = (tab: string) =>
  inChrome(tab)
    ? void browserApi.go(tab, { step: "focus" }).catch(() => {})
    : signal("browser-tab", tab);

export const BrowserStrip = ({ chatKey }: { chatKey: string }) => (
  <Strip agent={browserAgent} chatKey={chatKey} onShow={show} />
);
export const BrowserSteps = ({ message }: { message: Message }) => (
  <Steps agent={browserAgent} message={message} />
);
