"use client";
import { useMemo, useRef } from "react";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { dayKey } from "../model/files";
import { Action, Row, useAccountText } from "./account-ui";
import type { RecordFilter } from "./RecordList";
import page from "./ProfilePage.module.css";
import styles from "./RecordList.module.css";

const DAY = 86_400_000;

export function useMoments() {
  const { lang } = useAccountText();
  return useMemo(() => {
    const full = new Intl.DateTimeFormat(lang, {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const words = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
    const read = (value: string) => Date.parse(value);
    return {
      moment: (value: string) =>
        Number.isFinite(read(value)) ? full.format(read(value)) : "",
      ago: (value: string) => {
        const minutes = Math.round((Date.now() - read(value)) / 60_000);
        if (!Number.isFinite(minutes)) return "";
        if (minutes < 60) return words.format(-Math.max(0, minutes), "minute");
        if (minutes < 1_440)
          return words.format(-Math.round(minutes / 60), "hour");
        return words.format(-Math.round(minutes / 1_440), "day");
      },
    };
  }, [lang]);
}

export function useAgeFilter<T>(dateOf: (item: T) => string): RecordFilter<T> {
  const { text } = useAccountText();
  return {
    id: "age",
    label: text("list_date", "Date"),
    options: [
      { days: 7, label: text("age_week", "Last week") },
      { days: 30, label: text("age_month", "Last month") },
      { days: 365, label: text("age_year", "Last year") },
    ].map(({ days, label }) => ({
      id: String(days),
      label,
      match: (item) => Date.now() - Date.parse(dateOf(item)) < days * DAY,
    })),
  };
}

export function Cell({
  icon,
  children,
  badge,
}: {
  icon: string;
  children: string;
  badge?: string;
}) {
  return (
    <span className={styles.cell}>
      <WorkspaceIcon name={icon} size={17} />
      <span title={children}>{children}</span>
      {badge && <small>{badge}</small>}
    </span>
  );
}

export function LinkRow({
  title,
  description,
  value,
  action,
  onClick,
}: {
  title: string;
  description?: string;
  value?: string | number;
  action?: string;
  onClick: () => void;
}) {
  const { text } = useAccountText();
  const label = action ?? text("manage", "Manage");
  return (
    <Row title={title} description={description}>
      <span className={styles.buttons}>
        {value}
        <button
          type="button"
          className={page.button}
          aria-label={`${title}: ${label}`}
          onClick={onClick}
        >
          {label}
        </button>
      </span>
    </Row>
  );
}

export function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      className={page.switch}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export function DateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const { text } = useAccountText();
  const today = dayKey(new Date());
  return (
    <span className={styles.buttons}>
      <input
        className={styles.date}
        type="date"
        max={to || today}
        value={from}
        aria-label={text("date_from", "From")}
        onChange={(event) =>
          event.target.value && onChange(event.target.value, to)
        }
      />
      <span aria-hidden="true">–</span>
      <input
        className={styles.date}
        type="date"
        min={from}
        max={today}
        value={to}
        aria-label={text("date_to", "To")}
        onChange={(event) =>
          event.target.value && onChange(from, event.target.value)
        }
      />
    </span>
  );
}

export function Bars({
  label,
  items,
}: {
  label: string;
  items: readonly Readonly<{
    id: string;
    name: string;
    short: string;
    value: number;
  }>[];
}) {
  const most = Math.max(...items.map(({ value }) => value), 0);
  return (
    <div role="img" aria-label={label}>
      <div className={styles.bars}>
        {items.map((item) => (
          <span
            key={item.id}
            title={item.name}
            data-empty={item.value ? undefined : ""}
            style={{ height: `${most ? (item.value / most) * 100 : 0}%` }}
          />
        ))}
      </div>
      <div className={styles.ends} aria-hidden="true">
        <span>{items[0]?.short}</span>
        <span>{items.length > 1 ? items.at(-1)?.short : ""}</span>
      </div>
    </div>
  );
}

export function FileButton({
  label,
  accept,
  disabled,
  onFile,
}: {
  label: string;
  accept: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Action disabled={disabled} onClick={() => input.current?.click()}>
        {label}
      </Action>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}
