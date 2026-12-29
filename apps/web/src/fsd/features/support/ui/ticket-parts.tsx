"use client";
import { useMemo } from "react";
import { useLanguage } from "@/shared/i18n";
import type { TicketPriority, TicketStatus } from "../model/support-api";
import styles from "./support-content.module.css";

export const STATUSES: readonly { value: TicketStatus; label: string }[] = [
  { value: "OPEN", label: "Waiting for our team" },
  { value: "IN_PROGRESS", label: "Answered" },
  { value: "CLOSED", label: "Closed" },
];

export const PRIORITIES: readonly { value: TicketPriority; label: string }[] = [
  { value: "LOW", label: "Low" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HIGH", label: "High" },
];

const statusTone: Record<TicketStatus, string> = {
  OPEN: styles.toneOpen,
  IN_PROGRESS: styles.toneProgress,
  CLOSED: styles.toneClosed,
};

export function TicketBadges({
  status,
  priority,
}: {
  status: TicketStatus;
  priority: TicketPriority;
}) {
  const { t } = useLanguage();
  const state = STATUSES.find(({ value }) => value === status);
  const urgency = PRIORITIES.find(({ value }) => value === priority);
  return (
    <div className={styles.badges}>
      <span
        className={`${styles.badge} ${priority === "HIGH" ? styles.toneHigh : styles.toneMuted}`}
      >
        {t(`support.priority_${priority.toLowerCase()}`, urgency?.label)}
      </span>
      <span className={`${styles.badge} ${statusTone[status]}`}>
        {t(`support.status_${status.toLowerCase()}`, state?.label)}
      </span>
    </div>
  );
}

export function When({ at }: { at: string }) {
  const { lang } = useLanguage();
  const format = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }),
    [lang],
  );
  return <time dateTime={at}>{format.format(new Date(at))}</time>;
}

export function notify(message: string) {
  document.dispatchEvent(
    new CustomEvent("genyxo:toast", { detail: { message, type: "success" } }),
  );
}
