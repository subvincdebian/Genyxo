import { useSyncExternalStore } from "react";
import { usePreferences } from "./preferences-context";

const listeners = new Set<() => void>();
let minute = Math.floor(Date.now() / 60_000);
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  timer ??= setInterval(() => {
    const now = Math.floor(Date.now() / 60_000);
    if (now === minute) return;
    minute = now;
    for (const notify of listeners) notify();
  }, 15_000);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    clearInterval(timer);
    timer = undefined;
  };
}

export function Moment({ at }: { at: string }) {
  const { t, locale } = usePreferences();
  useSyncExternalStore(subscribe, () => minute);
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const passed = Math.floor((now.getTime() - date.getTime()) / 60_000);
  const time = date.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const label =
    passed < 1
      ? t("Just now", "Только что")
      : passed < 60
        ? t(`${passed} min ago`, `${passed} мин назад`)
        : date.toDateString() === now.toDateString()
          ? time
          : `${date.toLocaleDateString(locale, {
              day: "numeric",
              month: "short",
              ...(date.getFullYear() === now.getFullYear()
                ? {}
                : { year: "numeric" }),
            })}, ${time}`;
  return (
    <time
      dateTime={date.toISOString()}
      title={date.toLocaleString(locale, {
        dateStyle: "long",
        timeStyle: "short",
      })}
    >
      {label}
    </time>
  );
}
