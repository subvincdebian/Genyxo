import { useMemo, useState } from "react";
import { focusDefaults, intervals } from "../../native-workspace/wellbeing";
import {
  changeOwn,
  MAX_SPANS,
  nightSpan,
  ownDefaults,
  useOwn,
  type Span,
} from "../own-settings";
import { usePreferences } from "../preferences-context";
import { saveFile } from "../save-file";
import {
  clearTime,
  dayKey,
  dayOf,
  daysBetween,
  keepTime,
  useTimeLog,
} from "../time-log";
import { Button, IconButton, Segments, Switch, useFeedback } from "../ui";
import { useFocusSettings } from "../use-break-reminder";
import { Bars } from "./Bars";
import { DateRange } from "./Data";
import { ResetAll, Section, Select, Setting } from "./parts";

const DAY = 86_400_000;
const week = [1, 2, 3, 4, 5, 6, 0] as const;

export function QuietHours() {
  const { t, locale } = usePreferences();
  const { notify } = useFeedback();
  const { quietSpans } = useOwn();
  const set = (id: string, patch: Partial<Span>) =>
    changeOwn({
      quietSpans: quietSpans.map((span) =>
        span.id === id ? { ...span, ...patch } : span,
      ),
    });
  const dayName = (day: number, style: "short" | "long") =>
    new Date(2_024, 0, 7 + day).toLocaleDateString(locale, { weekday: style });
  return (
    <Section
      title={t("Quiet hours", "Тихие часы")}
      note={t(
        "Hours after midnight belong to the day when the span began.",
        "Часы после полуночи относятся к дню, когда промежуток начался.",
      )}
      action={
        <Button
          icon="plus"
          disabled={quietSpans.length >= MAX_SPANS}
          onClick={() =>
            changeOwn({
              quietSpans: [
                ...quietSpans,
                {
                  ...(quietSpans.length
                    ? { start: "13:00", end: "14:00", days: 62 }
                    : nightSpan),
                  id: crypto.randomUUID(),
                },
              ],
            })
          }
        >
          {t("Add", "Добавить")}
        </Button>
      }
    >
      <div data-setting="quiet-hours">
        {quietSpans.map((span) => (
          <div key={span.id} className="gx-span">
            <span className="gx-range">
              {(["start", "end"] as const).map((edge) => (
                <input
                  key={edge}
                  type="time"
                  className="gx-input"
                  required
                  value={span[edge]}
                  aria-label={edge === "start" ? t("From", "С") : t("To", "По")}
                  onChange={(event) => {
                    if (event.target.value)
                      set(span.id, { [edge]: event.target.value.slice(0, 5) });
                  }}
                />
              ))}
            </span>
            <span
              className="gx-days"
              role="group"
              aria-label={t("Days", "Дни")}
            >
              {week.map((day) => (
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
            <IconButton
              icon="trash"
              label={t("Remove the hours", "Убрать промежуток")}
              onClick={() => {
                changeOwn({
                  quietSpans: quietSpans.filter(({ id }) => id !== span.id),
                });
                notify(t("Removed", "Удалено"), {
                  action: {
                    label: t("Undo", "Отменить"),
                    run: () => void changeOwn({ quietSpans }),
                  },
                });
              }}
            />
          </div>
        ))}
        {!quietSpans.length && (
          <p className="gx-set-empty">
            {t("No quiet hours", "Тихих часов нет")}
          </p>
        )}
      </div>
    </Section>
  );
}

function Report() {
  const { t, locale } = usePreferences();
  const { confirm } = useFeedback();
  const log = useTimeLog();
  const [period, setPeriod] = useState<"7" | "30" | "own">("7");
  const today = dayKey(new Date());
  const [from, setFrom] = useState(() =>
    dayKey(new Date(Date.now() - 13 * DAY)),
  );
  const [to, setTo] = useState(today);
  const start =
    period === "own"
      ? from
      : dayKey(new Date(Date.now() - (Number(period) - 1) * DAY));
  const end = period === "own" ? to : today;
  const days = useMemo(() => daysBetween(start, end), [end, start]);
  const time = (seconds: number) => {
    const minutes = Math.round(seconds / 60);
    const hours = Math.floor(minutes / 60);
    return hours
      ? t(`${hours} h ${minutes % 60} min`, `${hours} ч ${minutes % 60} мин`)
      : t(`${minutes} min`, `${minutes} мин`);
  };
  const values = days.map((day) => ({
    day,
    ...(log.days[day] ?? { seconds: 0, breaks: 0 }),
  }));
  const total = values.reduce((sum, item) => sum + item.seconds, 0);
  const used = values.filter(({ seconds }) => seconds > 0).length;
  const breaks = values.reduce((sum, item) => sum + item.breaks, 0);
  const keep = t("Count time in Genyxo", "Считать время в Genyxo");
  const label = t("Period", "Период");
  return (
    <Section
      title={t("Your time", "Ваше время")}
      note={t(
        "Counted only on this computer while the window is active. It is not sent anywhere.",
        "Считается только на этом компьютере, пока окно активно. Никуда не отправляется.",
      )}
      action={
        <Segments
          label={label}
          value={period}
          onChange={setPeriod}
          options={[
            { id: "7", label: t("Week", "Неделя") },
            { id: "30", label: t("Month", "Месяц") },
            { id: "own", label: t("Dates", "Даты") },
          ]}
        />
      }
    >
      <div data-setting="time-report">
        {period === "own" && (
          <Setting label={t("From and to", "С какого по какое")}>
            <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
          </Setting>
        )}
        <dl className="gx-stats">
          <div>
            <dt>{t("In total", "Всего")}</dt>
            <dd>{time(total)}</dd>
          </div>
          <div>
            <dt>{t("On an active day", "В активный день")}</dt>
            <dd>{time(used ? total / used : 0)}</dd>
          </div>
          <div>
            <dt>{t("Break reminders", "Напоминаний о перерыве")}</dt>
            <dd>{breaks}</dd>
          </div>
        </dl>
        <Bars
          label={t("Time by day", "Время по дням")}
          items={values.map(({ day, seconds }) => ({
            id: day,
            value: Math.round(seconds / 60),
            name: dayOf(day).toLocaleDateString(locale, {
              day: "numeric",
              month: "short",
            }),
            text: time(seconds),
          }))}
        />
        <Setting label={keep}>
          <span className="gx-value">
            {Object.keys(log.days).length > 0 && (
              <>
                <IconButton
                  icon="download"
                  label={t("Save as CSV", "Сохранить в CSV")}
                  onClick={() =>
                    saveFile(
                      [
                        "date,minutes,breaks",
                        ...values.map(
                          ({ day, seconds, breaks: rest }) =>
                            `${day},${Math.round(seconds / 60)},${rest}`,
                        ),
                      ].join("\n"),
                      "genyxo-time.csv",
                    )
                  }
                />
                <Button
                  onClick={() =>
                    confirm({
                      title: t("Clear the time?", "Очистить время?"),
                      text: t(
                        "The report for all days will be deleted.",
                        "Отчёт за все дни удалится.",
                      ),
                      action: t("Clear", "Очистить"),
                      onConfirm: clearTime,
                    })
                  }
                >
                  {t("Clear", "Очистить")}
                </Button>
              </>
            )}
            <Switch label={keep} checked={log.on} onChange={keepTime} />
          </span>
        </Setting>
      </div>
    </Section>
  );
}

export function Wellbeing() {
  const { t } = usePreferences();
  const own = useOwn();
  const [focus, saveFocus] = useFocusSettings();
  const rest = t("Break reminder", "Напоминание о перерыве");
  const quietRest = t(
    "Do not remind in quiet hours",
    "Не напоминать в тихие часы",
  );
  const quietNotices = t(
    "Hold notifications in quiet hours",
    "Не показывать уведомления в тихие часы",
  );
  const changed =
    focus.minutes !== focusDefaults.minutes ||
    focus.quiet ||
    own.quietNotices ||
    JSON.stringify(own.quietSpans) !== JSON.stringify(ownDefaults.quietSpans);
  return (
    <>
      <Section>
        <Setting
          id="rest"
          label={rest}
          note={t(
            "Counts only time when you work in this window",
            "Считает только время, когда вы работаете в этом окне",
          )}
        >
          <Select
            label={rest}
            value={String(focus.minutes)}
            onChange={(value) =>
              saveFocus({ ...focus, minutes: Number(value) })
            }
            options={intervals.map((minutes) => ({
              id: String(minutes),
              label: minutes
                ? t(`Every ${minutes} min`, `Каждые ${minutes} мин`)
                : t("Off", "Выключено"),
            }))}
          />
        </Setting>
        {focus.minutes > 0 && (
          <Setting label={quietRest}>
            <Switch
              label={quietRest}
              checked={focus.quiet}
              onChange={(quiet) => saveFocus({ ...focus, quiet })}
            />
          </Setting>
        )}
        <Setting
          id="quiet-notices"
          label={quietNotices}
          note={t(
            "Exceptions are chosen in Notifications",
            "Исключения выбираются в разделе «Уведомления»",
          )}
        >
          <Switch
            label={quietNotices}
            checked={own.quietNotices}
            onChange={(value) => changeOwn({ quietNotices: value })}
          />
        </Setting>
      </Section>
      <QuietHours />
      <Report />
      {changed && (
        <ResetAll
          onReset={() => {
            saveFocus({ ...focusDefaults });
            changeOwn({
              quietNotices: ownDefaults.quietNotices,
              quietSpans: ownDefaults.quietSpans,
            });
          }}
        />
      )}
    </>
  );
}
