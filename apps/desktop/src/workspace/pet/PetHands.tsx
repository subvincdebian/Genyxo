import { useEffect, useRef, type CSSProperties } from "react";
import { usePreferences } from "../preferences-context";
import { Button, Spinner } from "../ui";
import type { Pause, TaskState } from "./pet-task";

export type Flags = Readonly<{
  "data-above"?: boolean;
  "data-left"?: boolean;
}>;

export function HandsStage({
  state,
  offset,
  name,
  accent,
  onStop,
}: {
  state: TaskState;
  offset: readonly [number, number];
  name: string;
  accent: string;
  onStop: () => void;
}) {
  const { t } = usePreferences();
  const { phase, step, target, press } = state;
  const on = phase !== "off" && phase !== "paused";
  if (!on) return null;
  return (
    <div className="gx-hands" style={{ "--by": accent } as CSSProperties}>
      <i className="gx-hands-edge" data-busy={phase === "thinking"} />
      {target && (
        <i
          key={`${step}-${target.x}-${target.y}`}
          className="gx-hands-ring"
          data-press={press || undefined}
          style={{
            left: target.x - offset[0] - 4,
            top: target.y - offset[1] - 4,
            width: target.width + 8,
            height: target.height + 8,
          }}
        />
      )}
      <div className="gx-hands-bar" data-zone="" role="status">
        <i />
        <span>
          {phase === "asking"
            ? t(`${name} is waiting for you`, `${name} ждёт вас`)
            : t(
                `${name} is in control · step ${step}`,
                `${name} управляет · шаг ${step}`,
              )}
        </span>
        <Button onClick={onStop}>
          {t("Stop", "Остановить")} <kbd>Esc</kbd>
        </Button>
      </div>
    </div>
  );
}

function usePauseText() {
  const { t } = usePreferences();
  return (pause: Pause): readonly [string, string] => {
    switch (pause) {
      case "taken":
        return [
          t("I stopped", "Остановился"),
          t(
            "The computer is yours again. Should I go on?",
            "Компьютер снова у вас. Продолжить?",
          ),
        ];
      case "limit":
        return [
          t("That took 30 steps", "Прошло 30 шагов"),
          t(
            "The task is not finished yet. Should I go on?",
            "Задача ещё не закончена. Продолжить?",
          ),
        ];
      case "closed":
        return [
          t("I can't go there", "Сюда мне нельзя"),
          t(
            "A password manager, terminal or administrator window is open. Close it or do this part yourself.",
            "Открыт менеджер паролей, терминал или окно администратора. Закройте его или сделайте эту часть сами.",
          ),
        ];
      case "access":
        return [
          t("Access is needed", "Нужен доступ"),
          t(
            "Allow Genyxo in System Settings → Privacy & Security: Accessibility and Screen Recording. Then restart Genyxo.",
            "Разрешите Genyxo в «Настройки → Конфиденциальность и безопасность»: «Универсальный доступ» и «Запись экрана». Затем перезапустите Genyxo.",
          ),
        ];
      case "off":
        return [
          t("Control is off", "Управление выключено"),
          t(
            "Turn it on in the pet settings.",
            "Включите его в настройках питомца.",
          ),
        ];
      case "reply":
        return [
          t("The answer did not arrive", "Ответ не пришёл"),
          t("Try to go on?", "Попробовать продолжить?"),
        ];
      case "failed":
        return [
          t("That did not work", "Не получилось"),
          t("Try to go on?", "Попробовать продолжить?"),
        ];
    }
  };
}

export function HandsCard({
  state,
  result,
  flags,
  onReply,
  onResume,
  onSettings,
  onChat,
  onClose,
}: {
  state: TaskState;
  result: string;
  flags: Flags;
  onReply: (yes: boolean) => void;
  onResume: () => void;
  onSettings: () => void;
  onChat: () => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const pauseText = usePauseText();
  const { phase, pause, ask, note } = state;
  if (phase === "asking")
    return (
      <section
        key="ask"
        className="gx-pet-card is-nudge"
        data-zone=""
        role="alertdialog"
        aria-label={t("May I do this?", "Можно это сделать?")}
        {...flags}
      >
        <header>
          <strong>{t("May I do this?", "Можно это сделать?")}</strong>
        </header>
        <p>{ask}</p>
        <footer>
          <Button onClick={() => onReply(false)}>{t("No", "Нет")}</Button>
          <Button tone="primary" onClick={() => onReply(true)}>
            {t("Allow", "Разрешить")}
          </Button>
        </footer>
      </section>
    );
  if (phase === "paused" && pause) {
    const [title, text] = pauseText(pause);
    return (
      <section
        key={pause}
        className="gx-pet-card is-nudge"
        data-zone=""
        role="status"
        {...flags}
      >
        <header>
          <strong>{title}</strong>
        </header>
        <p>{text}</p>
        <footer>
          <Button onClick={onClose}>{t("Finish", "Закончить")}</Button>
          <Button
            tone="primary"
            onClick={pause === "off" ? onSettings : onResume}
          >
            {pause === "off"
              ? t("Pet settings", "Настройки питомца")
              : t("Go on", "Продолжить")}
          </Button>
        </footer>
      </section>
    );
  }
  if (phase === "off")
    return result ? (
      <section
        key="result"
        className="gx-pet-card is-nudge"
        data-zone=""
        role="status"
        {...flags}
      >
        <header>
          <strong>{t("Done", "Готово")}</strong>
        </header>
        <p>{result}</p>
        <footer>
          <Button onClick={onClose}>{t("Close", "Закрыть")}</Button>
          <Button tone="primary" onClick={onChat}>
            {t("Reply", "Ответить")}
          </Button>
        </footer>
      </section>
    ) : null;
  return (
    <p className="gx-pet-say" {...flags}>
      {phase === "acting" && note ? (
        <span key={note}>{note}</span>
      ) : (
        <>
          <Spinner />
          <span key={phase}>
            {phase === "looking"
              ? t("Looking at the screen", "Смотрю на экран")
              : t("Thinking", "Думаю")}
          </span>
        </>
      )}
    </p>
  );
}

export function usePaw(
  sprite: React.RefObject<HTMLElement | null>,
  press: boolean,
  still: () => boolean,
) {
  const quiet = useRef(still);
  useEffect(() => {
    quiet.current = still;
  });
  useEffect(() => {
    if (!press || quiet.current()) return;
    sprite.current?.animate(
      [
        { translate: "0 0" },
        { translate: "-10px 6px", offset: 0.45 },
        { translate: "0 0" },
      ],
      { duration: 280, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  }, [press, sprite]);
}
