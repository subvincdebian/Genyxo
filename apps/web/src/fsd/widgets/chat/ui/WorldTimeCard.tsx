"use client";
import { useEffect, useMemo, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import styles from "./LiveDataCards.module.css";

export type WorldTimeData = {
  places: { name: string; country?: string; timezone: string }[];
  userTimezone?: string;
  at?: string;
};

/** Ticks once a minute, on the minute. */
function useMinute() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        setNow(new Date());
        schedule();
      }, 60_000 - (Date.now() % 60_000) + 50);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);
  return now;
}

/** Minutes east of UTC for a zone at a moment. */
function offsetMinutes(timeZone: string, at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(at);
  const match = /([+-])(\d{2}):?(\d{2})?/.exec(parts.find((part) => part.type === "timeZoneName")?.value || "");
  return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] || 0)) : 0;
}

const dayKey = (timeZone: string, at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/**
 * Clocks for places, like the iOS World Clock: each place's live time, day
 * or night there, and how far it is from the viewer's own time and day.
 */
export function WorldTimeCard({ data }: { data: WorldTimeData }) {
  const { t, lang } = useLanguage();
  const now = useMinute();
  const here = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const time = useMemo(() => (timeZone: string) => new Intl.DateTimeFormat(lang, { timeZone, hour: "numeric", minute: "2-digit" }).format(now), [lang, now]);
  return (
    <section className={`${styles.card} ${styles.clock}`} aria-label={t("time.title", "World clock")}>
      <ol>
        {data.places.map((place) => {
          const difference = (offsetMinutes(place.timezone, now) - offsetMinutes(here, now)) / 60;
          const theirDay = dayKey(place.timezone, now);
          const ourDay = dayKey(here, now);
          const relative =
            theirDay === ourDay ? t("time.today", "Today") : theirDay > ourDay ? t("time.tomorrow", "Tomorrow") : t("time.yesterday", "Yesterday");
          const hours =
            difference === 0
              ? t("time.same", "same time")
              : `${difference > 0 ? "+" : "−"}${new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(Math.abs(difference))} ${t("time.hours", "h")}`;
          const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: place.timezone, hour: "2-digit", hourCycle: "h23" }).format(now));
          const day = hour >= 6 && hour < 18;
          return (
            <li key={place.timezone + place.name}>
              <span className={styles.place}>
                <small>
                  {relative}, {hours}
                </small>
                <strong>{place.name}</strong>
              </span>
              <span className={styles.daynight} title={day ? t("time.day", "Day") : t("time.night", "Night")} aria-hidden="true">
                {day ? "☀︎" : "☾"}
              </span>
              <time className={styles.time} dateTime={now.toISOString()}>
                {time(place.timezone)}
              </time>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
