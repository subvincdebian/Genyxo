import type { Repeat } from "./contracts";
import { usePreferences } from "./preferences-context";

export const today = (now = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

export function useRepeatNames(): Readonly<Record<Repeat, string>> {
  const { t } = usePreferences();
  return {
    once: t("Once", "Один раз"),
    daily: t("Every day", "Каждый день"),
    weekdays: t("Weekdays", "По будням"),
    weekly: t("Every week", "Каждую неделю"),
    monthly: t("Every month", "Каждый месяц"),
  };
}

export function useScheduleSummary() {
  const { t, locale } = usePreferences();
  return (task: Readonly<{ repeat: Repeat; time: string; date: string }>) => {
    const date = task.date ? new Date(`${task.date}T00:00:00`) : null;
    const at = t(`at ${task.time}`, `в ${task.time}`);
    switch (task.repeat) {
      case "daily":
        return t(`Every day ${at}`, `Каждый день ${at}`);
      case "weekdays":
        return t(`On weekdays ${at}`, `По будням ${at}`);
      case "weekly":
        return `${date?.toLocaleDateString(locale, { weekday: "long" }) ?? ""} · ${t("weekly", "каждую неделю")} ${at}`;
      case "monthly":
        return t(
          `Monthly on day ${date?.getDate() ?? 1} ${at}`,
          `Каждый месяц ${date?.getDate() ?? 1}-го числа ${at}`,
        );
      default:
        return `${date?.toLocaleDateString(locale, { day: "numeric", month: "long" }) ?? ""} ${at}`;
    }
  };
}
