import { useEffect, useRef, useState } from "react";
import type { Text } from "../p02/preferences";
import {
  FOCUS_KEY,
  decodeFocus,
  encodeFocus,
  intervals,
  newClock,
  quietAt,
  tickFocus,
} from "./wellbeing";
import type { FocusSettings } from "./wellbeing";

const changed = "genyxo:wellbeing-changed";
function read() {
  try {
    return decodeFocus(localStorage.getItem(FOCUS_KEY));
  } catch {
    return decodeFocus(null);
  }
}
function listen(fn: () => void) {
  function storage(e: StorageEvent) {
    if (e.key === null || e.key === FOCUS_KEY) fn();
  }
  window.addEventListener(changed, fn);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(changed, fn);
    window.removeEventListener("storage", storage);
  };
}

const weekdays: ReadonlyArray<readonly [number, string, string]> = [
  [1, "Mon", "Пн"],
  [2, "Tue", "Вт"],
  [3, "Wed", "Ср"],
  [4, "Thu", "Чт"],
  [5, "Fri", "Пт"],
  [6, "Sat", "Сб"],
  [0, "Sun", "Вс"],
];
export function WellbeingSettings({ t }: { t: Text }) {
  const [p, set] = useState(read);
  const [error, setError] = useState(false);
  useEffect(() => listen(() => set(read())), []);
  function patch(
    change:
      | Partial<FocusSettings>
      | ((previous: FocusSettings) => Partial<FocusSettings>),
  ) {
    const prev = read();
    const next = {
      ...prev,
      ...(typeof change === "function" ? change(prev) : change),
    };
    const raw = encodeFocus(next);
    if (encodeFocus(decodeFocus(raw)) !== raw) {
      setError(true);
      return;
    }
    try {
      localStorage.setItem(FOCUS_KEY, raw);
      window.dispatchEvent(new Event(changed));
      setError(false);
    } catch {
      setError(true);
    }
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <section className="native-preferences-section">
      <h3>{t("Time and focus", "Время и концентрация")}</h3>
      <label className="native-setting">
        {t("Break reminders", "Напоминания о перерыве")}
        <select
          value={p.minutes}
          onChange={(e) => patch({ minutes: Number(e.currentTarget.value) })}
        >
          {intervals.map((n) => (
            <option key={n} value={n}>
              {n ? n + t(" min", " мин") : t("Off", "Выключены")}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">
        {t(
          "A reminder appears here after continuous time in the active main window. Leaving the window restarts the timer. No system notifications or activity history.",
          "Напоминание появится в главном окне после непрерывной работы. При уходе из окна отсчёт начинается заново. Системных уведомлений и истории активности нет.",
        )}
      </p>
      <label className="native-setting">
        {t("Quiet hours", "Тихие часы")}
        <input
          type="checkbox"
          checked={p.quiet}
          onChange={(e) => patch({ quiet: e.currentTarget.checked })}
        />
      </label>
      {p.quiet && (
        <fieldset className="prototype-quiet-hours">
          <legend>{t("Quiet hours schedule", "Расписание тишины")}</legend>
          <label className="native-setting">
            {t("Start time", "Время начала")}
            <input
              type="time"
              required
              value={p.start}
              onChange={(e) => patch({ start: e.currentTarget.value })}
            />
          </label>
          <label className="native-setting">
            {t("End time", "Время окончания")}
            <input
              type="time"
              required
              value={p.end}
              onChange={(e) => patch({ end: e.currentTarget.value })}
            />
          </label>
          <fieldset className="prototype-weekdays">
            <legend>{t("Start days", "Дни начала")}</legend>
            {weekdays.map(([d, en, ru]) => (
              <label key={d}>
                <input
                  type="checkbox"
                  checked={Boolean(p.days & (1 << d))}
                  onChange={() =>
                    patch((old) => ({ days: old.days ^ (1 << d) }))
                  }
                />
                {t(en, ru)}
              </label>
            ))}
          </fieldset>
          <p className="muted">
            {t("Device time zone: ", "Часовой пояс устройства: ")}
            {zone || t("Local", "Местный")}.{" "}
            {p.days === 0
              ? t(
                  "Select a day to silence reminders.",
                  "Выберите дни для тихих часов.",
                )
              : p.start === p.end
                ? t(
                    "Equal times silence the entire selected day.",
                    "При одинаковом времени тишина действует весь выбранный день.",
                  )
                : p.start > p.end
                  ? t(
                      "Ends the following day.",
                      "Заканчивается на следующий день.",
                    )
                  : ""}
          </p>
        </fieldset>
      )}
      {error && (
        <p role="alert">
          {t(
            "Couldn’t save this setting. The previous value is still in effect.",
            "Не удалось сохранить настройку. Действует прежнее значение.",
          )}
        </p>
      )}
    </section>
  );
}
export function WorkspaceBreakReminder({ t }: { t: Text }) {
  const [p, set] = useState(read);
  const [shown, show] = useState(false);
  const pending = useRef(false);
  useEffect(() => listen(() => set(read())), []);
  useEffect(() => {
    const clock = newClock();
    function hide() {
      pending.current = false;
      show(false);
    }
    function reset() {
      clock.elapsed = 0;
      clock.last = null;
      hide();
    }
    function tick() {
      const visible =
        document.visibilityState === "visible" && document.hasFocus();
      const now = Date.now();
      if (!visible || quietAt(p, new Date(now))) {
        reset();
        return;
      }
      // Never stack reminders. Closing one starts a full new interval.
      if (pending.current) {
        clock.elapsed = 0;
        clock.last = null;
        return;
      }
      if (tickFocus(clock, p, now, visible)) {
        pending.current = true;
        show(true);
      }
    }
    hide();
    if (!p.minutes) return;
    tick();
    const id = window.setInterval(tick, 5000);
    window.addEventListener("blur", reset);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("blur", reset);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [p]);
  return shown ? (
    <aside
      className="prototype-break-toast"
      aria-label={t("Break reminder", "Напоминание о перерыве")}
    >
      <span role="status">
        {t("Time for a break.", "Время сделать перерыв.")}
      </span>
      <button
        type="button"
        className="native-secondary"
        onClick={() => {
          pending.current = false;
          show(false);
        }}
      >
        {t("Dismiss", "Закрыть")}
      </button>
    </aside>
  ) : null;
}
