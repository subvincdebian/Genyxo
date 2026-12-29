import { useState } from "react";
import type { Repeat } from "../contracts";
import { nextRun, type When } from "../pet/task-schedule";
import { usePreferences } from "../preferences-context";
import { today, useRepeatNames } from "../schedule-words";
import { Button, Choice, Dialog } from "../ui";

const repeats: readonly Repeat[] = [
  "once",
  "daily",
  "weekdays",
  "weekly",
  "monthly",
];

export function PetSchedule({
  name,
  value,
  onSave,
  onClose,
}: {
  name: string;
  value: When | null;
  onSave: (when: When | null) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const names = useRepeatNames();
  const [when, setWhen] = useState<When>(
    value ?? { repeat: "daily", time: "09:00", date: today() },
  );
  const [past, setPast] = useState(false);
  const change = (patch: Partial<When>) => {
    setPast(false);
    setWhen({ ...when, ...patch });
  };
  const dated = when.repeat !== "daily" && when.repeat !== "weekdays";
  return (
    <Dialog
      title={t("When to run", "Когда запускать")}
      className="is-small"
      onClose={onClose}
    >
      {(close) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const chosen = dated ? when : { ...when, date: today() };
            if (!nextRun(chosen, Date.now())) {
              setPast(true);
              return;
            }
            onSave(chosen);
            close();
          }}
        >
          <p className="gx-dialog-text">{name}</p>
          <div className="gx-options">
            <div>
              <span>{t("Repeat", "Повтор")}</span>
              <Choice
                label={t("Repeat", "Повтор")}
                value={when.repeat}
                options={repeats.map((id) => ({ id, label: names[id] }))}
                onChange={(repeat) => change({ repeat })}
              />
            </div>
            {dated && (
              <label>
                <span>
                  {when.repeat === "once"
                    ? t("Date", "Дата")
                    : t("From", "Начиная с")}
                </span>
                <input
                  className="gx-input"
                  type="date"
                  required
                  value={when.date}
                  onChange={(event) => change({ date: event.target.value })}
                />
              </label>
            )}
            <label>
              <span>{t("Time", "Время")}</span>
              <input
                className="gx-input"
                type="time"
                required
                value={when.time}
                onChange={(event) => change({ time: event.target.value })}
              />
            </label>
          </div>
          {past && (
            <p className="gx-field-error" role="alert">
              {t("This time has already passed.", "Это время уже прошло.")}
            </p>
          )}
          <footer className="gx-dialog-actions">
            {value && (
              <Button
                onClick={() => {
                  onSave(null);
                  close();
                }}
              >
                {t("Turn off", "Выключить")}
              </Button>
            )}
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button tone="primary" type="submit">
              {t("Save", "Сохранить")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}
