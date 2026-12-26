import { useSyncExternalStore } from "react";
import { usePreferences } from "./preferences-context";
import { timeAgo } from "./time-ago";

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

export function useTimeAgo() {
  const { t, locale } = usePreferences();
  useSyncExternalStore(subscribe, () => minute);
  return (value: string) =>
    timeAgo(new Date(value), new Date(), locale, t("Just now", "Только что"));
}

export function Moment({ at }: { at: string }) {
  const { locale } = usePreferences();
  const ago = useTimeAgo();
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  return (
    <time
      dateTime={date.toISOString()}
      title={date.toLocaleString(locale, {
        dateStyle: "long",
        timeStyle: "short",
      })}
    >
      {ago(at)}
    </time>
  );
}
