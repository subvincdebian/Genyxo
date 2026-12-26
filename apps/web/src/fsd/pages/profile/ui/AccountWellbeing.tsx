"use client";
import { useEffect, useState } from "react";
import { NOTIFICATION_CATEGORIES } from "@/shared/lib/notification-settings";
import {
  BREAK_MINUTES,
  changePersonal,
  MAX_SPANS,
  NIGHT,
  PERSONAL_DEFAULTS,
  usePersonal,
  type Span,
} from "@/shared/lib/personal-settings";
import {
  clearTime,
  daysBetween,
  keepTime,
  localDay,
  useTimeLog,
} from "@/shared/lib/time-log";
import { MultiSelect } from "@/shared/ui/MultiSelect";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Select } from "@/shared/ui/Select";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { fill, saveFile } from "../model/files";
import { useFeedback } from "./AccountFeedback";
import { Action, Row, Section, useAccountText } from "./account-ui";
import { Bars, DateRange, Toggle } from "./list-parts";
import page from "./ProfilePage.module.css";
import styles from "./RecordList.module.css";

const DAY = 86_400_000;
const dayBefore = (day: string, count: number) => {
  const date = new Date(`${day}T00:00:00`);
  date.setDate(date.getDate() - count);
  return localDay(date);
};
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
const WORKDAY: Span = { id: "", start: "13:00", end: "14:00", days: 62 };

export function QuietHours() {
  const { text, lang } = useAccountText();
  const { notify } = useFeedback();
  const { spans, quietNotices, loud } = usePersonal();
  const set = (id: string, patch: Partial<Span>) =>
    changePersonal({
      spans: spans.map((span) =>
        span.id === id ? { ...span, ...patch } : span,
      ),
    });
  const dayName = (day: number, weekday: "short" | "long") =>
    new Date(2024, 0, 7 + day).toLocaleDateString(lang, { weekday });
  const hold = text("quiet_notices", "Hold notifications in quiet hours");
  const except = text("quiet_except", "Except");
  return (
    <Section
      title={text("quiet_hours", "Quiet hours")}
      description={text(
        "quiet_hours_help",
        "Hours after midnight belong to the day when they began.",
      )}
      action={
        <Action
          disabled={spans.length >= MAX_SPANS}
          onClick={() =>
            changePersonal({
              spans: [
                ...spans,
                {
                  ...(spans.length ? WORKDAY : NIGHT),
                  id: crypto.randomUUID(),
                },
              ],
            })
          }
        >
          <WorkspaceIcon name="plus" size={16} />
          {text("add", "Add")}
        </Action>
      }
    >
      <div className={page.group}>
        <Row title={hold}>
          <Toggle
            label={hold}
            checked={quietNotices}
            onChange={(value) => changePersonal({ quietNotices: value })}
          />
        </Row>
        {quietNotices && (
          <Row
            title={except}
            description={text(
              "quiet_except_help",
              "These still arrive in quiet hours.",
            )}
          >
            <MultiSelect
              label={except}
              emptyLabel={text("nothing", "Nothing")}
              options={NOTIFICATION_CATEGORIES.map((item) => ({
                value: item.id,
                label: text(`notify_${item.id}`, item.title),
              }))}
              values={[...loud]}
              onToggle={(id, on) =>
                changePersonal({
                  loud: NOTIFICATION_CATEGORIES.map((item) => item.id).filter(
                    (item) => (item === id ? on : loud.includes(item)),
                  ),
                })
              }
            />
          </Row>
        )}
        {spans.map((span) => (
          <div
            key={span.id}
            className={`${page.row} ${styles.spanRow}`}
            role="group"
            aria-label={`${span.start} – ${span.end}`}
          >
            <span className={styles.buttons}>
              {(["start", "end"] as const).map((edge) => (
                <input
                  key={edge}
                  type="time"
                  className={styles.date}
                  required
                  value={span[edge]}
                  aria-label={
                    edge === "start"
                      ? text("date_from", "From")
                      : text("date_to", "To")
                  }
                  onChange={(event) => {
                    if (event.target.value)
                      set(span.id, { [edge]: event.target.value.slice(0, 5) });
                  }}
                />
              ))}
            </span>
            <span
              className={styles.days}
              role="group"
              aria-label={text("days", "Days")}
            >
              {WEEK.map((day) => (
                <button
                  key={day}
                  type="button"
                  aria-label={dayName(day, "long")}
                  aria-pressed={Boolean(span.days & (1 << day))}
                  onClick={() => set(span.id, { days: span.days ^ (1 << day) })}
                >
                  {dayName(day, "short")}
                </button>
              ))}
            </span>
            <button
              type="button"
              className={`${styles.tool} ${styles.last}`}
              aria-label={text("quiet_remove", "Remove these hours")}
              onClick={() => {
                changePersonal({
                  spans: spans.filter(({ id }) => id !== span.id),
                });
                notify(text("removed", "Removed"), {
                  label: text("undo", "Undo"),
                  run: () => changePersonal({ spans }),
                });
              }}
            >
              <WorkspaceIcon name="trash" size={17} />
            </button>
          </div>
        ))}
      </div>
    </Section>
  );
}

function TimeReport() {
  const { text, lang } = useAccountText();
  const { confirm } = useFeedback();
  const log = useTimeLog();
  const [period, setPeriod] = useState("7");
  const [today, setToday] = useState(() => localDay(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setToday(localDay(new Date())), 60_000);
    return () => clearInterval(timer);
  }, []);
  const [own, setOwn] = useState(() => ({
    from: localDay(new Date(Date.now() - 13 * DAY)),
    to: localDay(new Date()),
  }));
  const from =
    period === "own" ? own.from : dayBefore(today, Number(period) - 1);
  const values = daysBetween(from, period === "own" ? own.to : today).map(
    (day) => ({ day, ...(log.days[day] ?? { seconds: 0, breaks: 0 }) }),
  );
  const time = (seconds: number) => {
    const minutes = Math.round(seconds / 60);
    return minutes >= 60
      ? fill(text("time_hours", "{hours} h {minutes} min"), {
          hours: Math.floor(minutes / 60),
          minutes: minutes % 60,
        })
      : fill(text("time_minutes", "{minutes} min"), { minutes });
  };
  const total = values.reduce((sum, item) => sum + item.seconds, 0);
  const used = values.filter(({ seconds }) => seconds > 0).length;
  const keep = text("time_keep", "Count time in Genyxo");
  const label = text("period", "Period");
  return (
    <Section
      title={text("your_time", "Your time")}
      description={text(
        "your_time_help",
        "Counted only in this browser while the page is active. It is not sent anywhere.",
      )}
      action={
        <SegmentedControl
          label={label}
          value={period}
          onChange={setPeriod}
          options={[
            { value: "7", label: text("period_week", "Week") },
            { value: "30", label: text("period_month", "Month") },
            { value: "own", label: text("period_dates", "Dates") },
          ]}
        />
      }
    >
      {period === "own" && (
        <DateRange
          from={own.from}
          to={own.to}
          onChange={(start, end) => setOwn({ from: start, to: end })}
        />
      )}
      <div className={page.usageStats}>
        <div>
          <span>{text("files_total", "In total")}</span>
          <strong>{time(total)}</strong>
        </div>
        <div>
          <span>{text("time_average", "On an active day")}</span>
          <strong>{time(used ? total / used : 0)}</strong>
        </div>
        <div>
          <span>{text("break_reminders", "Break reminders")}</span>
          <strong>{values.reduce((sum, item) => sum + item.breaks, 0)}</strong>
        </div>
      </div>
      <div className={page.group}>
        <Bars
          label={text("time_by_day", "Time by day")}
          items={values.map(({ day, seconds }) => ({
            id: day,
            value: Math.round(seconds / 60),
            name: `${new Date(`${day}T00:00:00`).toLocaleDateString(lang, { day: "numeric", month: "short" })}, ${time(seconds)}`,
            short: new Date(`${day}T00:00:00`).toLocaleDateString(lang, {
              day: "numeric",
              month: "short",
            }),
          }))}
        />
        <Row title={keep}>
          <span className={styles.buttons}>
            {Object.keys(log.days).length > 0 && (
              <>
                <Action
                  onClick={() =>
                    saveFile(
                      [
                        "date,minutes,breaks",
                        ...values.map(
                          (item) =>
                            `${item.day},${Math.round(item.seconds / 60)},${item.breaks}`,
                        ),
                      ].join("\r\n"),
                      "genyxo-time.csv",
                      "text/csv;charset=utf-8",
                    )
                  }
                >
                  {text("export_csv", "Export CSV")}
                </Action>
                <Action
                  onClick={() =>
                    confirm({
                      title: text("time_clear_question", "Clear the time?"),
                      body: text(
                        "time_clear_help",
                        "The report for all days will be deleted.",
                      ),
                      action: text("clear", "Clear"),
                      onConfirm: clearTime,
                    })
                  }
                >
                  {text("clear", "Clear")}
                </Action>
              </>
            )}
            <Toggle label={keep} checked={log.on} onChange={keepTime} />
          </span>
        </Row>
      </div>
    </Section>
  );
}

export function AccountWellbeing() {
  const { text } = useAccountText();
  const settings = usePersonal();
  const { breakMinutes, quietBreaks, quietNotices, spans } = settings;
  const rest = text("break_reminder", "Break reminder");
  const quiet = text("quiet_breaks", "Do not remind in quiet hours");
  const first = PERSONAL_DEFAULTS;
  const changed =
    breakMinutes !== first.breakMinutes ||
    quietBreaks ||
    quietNotices ||
    JSON.stringify(spans) !== JSON.stringify(first.spans);
  return (
    <>
      <Section title={text("breaks", "Breaks")}>
        <div className={page.group}>
          <Row
            title={rest}
            description={text(
              "break_reminder_help",
              "Counts only time when you work in this window.",
            )}
          >
            <Select
              aria-label={rest}
              value={String(breakMinutes)}
              onChange={(event) =>
                changePersonal({ breakMinutes: Number(event.target.value) })
              }
            >
              {BREAK_MINUTES.map((minutes) => (
                <option key={minutes} value={String(minutes)}>
                  {minutes
                    ? fill(text("break_every", "Every {minutes} min"), {
                        minutes,
                      })
                    : text("channel_off", "Off")}
                </option>
              ))}
            </Select>
          </Row>
          {breakMinutes > 0 && (
            <Row title={quiet}>
              <Toggle
                label={quiet}
                checked={quietBreaks}
                onChange={(value) => changePersonal({ quietBreaks: value })}
              />
            </Row>
          )}
        </div>
      </Section>
      <QuietHours />
      <TimeReport />
      {changed && (
        <Action
          onClick={() =>
            changePersonal({
              breakMinutes: first.breakMinutes,
              quietBreaks: first.quietBreaks,
              quietNotices: first.quietNotices,
              loud: first.loud,
              spans: first.spans,
            })
          }
        >
          {text("restore_defaults", "Restore default settings")}
        </Action>
      )}
    </>
  );
}
