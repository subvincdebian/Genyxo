"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useLanguage } from "@/shared/i18n";
import { personalSettings, withinSpans } from "@/shared/lib/personal-settings";
import { addTime } from "@/shared/lib/time-log";
import styles from "./BreakReminder.module.css";

const STEP = 5;
const WORK =
  /^\/(chat|c|library|plugins|scheduled|maps|projects|profile)(\/|$)/;

const BALANCE_EVERY = 600_000;
const SEEN = "genyxo.credits.seen.v1";

async function lowBalance(mark: number): Promise<number | null> {
  try {
    const token = localStorage.getItem("authToken");
    if (!token) return null;
    const response = await fetch("/api/profile", {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { credits?: unknown };
    const credits = Number(data.credits);
    if (!Number.isFinite(credits)) return null;
    const before = Number(localStorage.getItem(SEEN) ?? 0);
    localStorage.setItem(SEEN, String(credits));
    return before >= mark && credits < mark ? credits : null;
  } catch {
    return null;
  }
}

export function BreakReminder() {
  const { t } = useLanguage();
  const path = usePathname();
  const [shown, setShown] = useState(false);
  const [credits, setCredits] = useState<number | null>(null);
  const working = WORK.test(path ?? "");
  useEffect(() => {
    if (!working) return;
    let elapsed = 0;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const slept = now - last > STEP * 3_000;
      last = now;
      if (document.visibilityState !== "visible" || !document.hasFocus()) {
        elapsed = 0;
        return;
      }
      const date = new Date(now);
      addTime(date, STEP);
      const { breakMinutes, quietBreaks, spans } = personalSettings();
      if (!breakMinutes || slept || (quietBreaks && withinSpans(spans, date))) {
        elapsed = 0;
        return;
      }
      elapsed += STEP;
      if (elapsed < breakMinutes * 60) return;
      elapsed = 0;
      addTime(date, 0, 1);
      setShown(true);
    }, STEP * 1_000);
    return () => clearInterval(timer);
  }, [working]);
  useEffect(() => {
    if (!working) return;
    let stopped = false;
    const check = () => {
      if (
        document.visibilityState !== "visible" ||
        !personalSettings().lowCredits
      )
        return;
      void lowBalance(personalSettings().lowCredits).then((value) => {
        if (!stopped && value !== null) setCredits(value);
      });
    };
    check();
    const timer = setInterval(check, BALANCE_EVERY);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [working]);
  if (credits !== null && working && !shown)
    return (
      <aside className={styles.card} role="status">
        <p>
          <strong>{t("account.low_title", "Credits are running low")}</strong>
          {t("account.low_body", "Left: {count}").replace(
            "{count}",
            String(Math.floor(credits)),
          )}
        </p>
        <a href="/#products">{t("account.buy_credits", "Buy credits")}</a>
        <button type="button" onClick={() => setCredits(null)}>
          {t("account.break_ok", "Got it")}
        </button>
      </aside>
    );
  if (!shown || !working) return null;
  return (
    <aside
      className={styles.card}
      role="status"
      aria-label={t("account.break_reminder", "Break reminder")}
    >
      <p>
        <strong>{t("account.break_title", "Time for a break")}</strong>
        {t("account.break_body", "Look away from the screen for a minute.")}
      </p>
      <button type="button" onClick={() => setShown(false)}>
        {t("account.break_ok", "Got it")}
      </button>
    </aside>
  );
}
