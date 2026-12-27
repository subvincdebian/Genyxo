import { useEffect, useState, type CSSProperties } from "react";
import { api } from "../api";
import { usePreferences } from "../preferences-context";
import { Button } from "../ui";
import { MAX_TAUGHT, planSteps } from "./control";
import type { Flags } from "./PetHands";
import { describeNote, taughtSteps, type Recorded } from "./recording";

const LOOK = 400;

export type Lesson = "intro" | "on" | Readonly<{ steps: readonly string[] }>;
export const lessonOf = (
  recorded: Recorded["notes"],
  t: (en: string, ru: string) => string,
): Lesson => ({ steps: taughtSteps(recorded, t) });

export function RecordIntro({
  name,
  flags,
  onStart,
  onClose,
}: {
  name: string;
  flags: Flags;
  onStart: () => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const title = t("Teach by showing", "Научить показом");
  return (
    <section
      className="gx-pet-card is-nudge is-intro"
      data-zone=""
      role="dialog"
      aria-label={title}
      {...flags}
    >
      <header>
        <strong>{title}</strong>
      </header>
      <p>
        {t(
          `Do the task once as usual. ${name} notes which programs you open, what you click and what you write in fields.`,
          `Сделайте задачу один раз как обычно. ${name} запишет, какие программы вы открыли, что нажали и что написали в полях.`,
        )}
      </p>
      <p>
        {t(
          "Passwords and card details are not recorded. The list stays on this computer until you ask to repeat the task.",
          "Пароли и данные карт не записываются. Список остаётся на компьютере, пока вы не попросите повторить задачу.",
        )}
      </p>
      <footer>
        <Button onClick={onClose}>{t("Cancel", "Отмена")}</Button>
        <Button tone="primary" onClick={onStart}>
          {t("Start recording", "Начать запись")}
        </Button>
      </footer>
    </section>
  );
}

export function RecordBar({
  accent,
  onDone,
  onLost,
}: {
  accent: string;
  onDone: () => void;
  onLost: () => void;
}) {
  const { t } = usePreferences();
  const [now, setNow] = useState<Recorded | null>(null);
  useEffect(() => {
    const timer = setInterval(
      () => void api.record.notes().then(setNow, onLost),
      LOOK,
    );
    return () => clearInterval(timer);
  }, [onLost]);
  const last = now?.notes.at(-1);
  return (
    <div className="gx-hands" style={{ "--by": accent } as CSSProperties}>
      <div className="gx-hands-bar is-recording" data-zone="" role="status">
        <i />
        <span>
          {now?.blind
            ? t("This window is not recorded", "Это окно не записывается")
            : now?.full
              ? t("That is enough steps", "Шагов уже достаточно")
              : now && last
                ? `${now.notes.length} · ${describeNote(last, t)}`
                : t("Recording. Do the task", "Запись. Делайте задачу")}
        </span>
        <Button onClick={onDone}>{t("Done", "Готово")}</Button>
      </div>
    </div>
  );
}

export function LessonCard({
  steps,
  flags,
  onAgain,
  onClose,
  onSave,
}: {
  steps: readonly string[];
  flags: Flags;
  onAgain: () => void;
  onClose: () => void;
  onSave: (name: string, steps: readonly string[], run: boolean) => void;
}) {
  const { t } = usePreferences();
  const [name, setName] = useState("");
  const [draft, setDraft] = useState(steps.join("\n"));
  const plan = planSteps(draft.split("\n"), MAX_TAUGHT);
  const title = steps.length
    ? t("What I noted", "Что я записал")
    : t("Nothing was recorded", "Ничего не записано");
  const ready = Boolean(name.trim() && plan.length);
  return (
    <section
      className="gx-pet-card is-nudge is-plan is-lesson"
      data-zone=""
      role="dialog"
      aria-label={title}
      {...flags}
    >
      <header>
        <strong>{title}</strong>
        {plan.length > 0 && (
          <small>{t(`Steps: ${plan.length}`, `Шаги: ${plan.length}`)}</small>
        )}
      </header>
      {steps.length ? (
        <>
          <input
            autoFocus
            value={name}
            maxLength={60}
            placeholder={t(
              "Name, for example “Weekly report”",
              "Название, например «Отчёт за неделю»",
            )}
            aria-label={t("Task name", "Название задачи")}
            onChange={({ target }) => setName(target.value)}
          />
          <textarea
            rows={Math.min(9, Math.max(3, steps.length))}
            value={draft}
            aria-label={t("Steps, one per line", "Шаги, по одному в строке")}
            onChange={({ target }) => setDraft(target.value)}
          />
        </>
      ) : (
        <p>
          {t(
            "I did not see any clicks or text. Password managers, terminals and programs you closed to me are skipped.",
            "Я не увидел нажатий и текста. Менеджеры паролей, терминалы и закрытые от меня программы пропускаются.",
          )}
        </p>
      )}
      <footer>
        <Button onClick={onClose}>
          {steps.length ? t("Discard", "Не сохранять") : t("Close", "Закрыть")}
        </Button>
        {steps.length ? (
          <>
            <Button
              disabled={!ready}
              title={t("Save and run now", "Сохранить и запустить сейчас")}
              onClick={() => onSave(name.trim(), plan, true)}
            >
              {t("Try", "Проверить")}
            </Button>
            <Button
              tone="primary"
              disabled={!ready}
              onClick={() => onSave(name.trim(), plan, false)}
            >
              {t("Save", "Сохранить")}
            </Button>
          </>
        ) : (
          <Button tone="primary" onClick={onAgain}>
            {t("Record again", "Записать снова")}
          </Button>
        )}
      </footer>
    </section>
  );
}
