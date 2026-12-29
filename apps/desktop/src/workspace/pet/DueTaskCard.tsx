import { usePreferences } from "../preferences-context";
import { Button, IconButton } from "../ui";
import type { Flags } from "./PetHands";
import type { SavedTask } from "./saved-tasks";

export function DueTaskCard({
  task,
  late,
  soon,
  flags,
  onStart,
  onSnooze,
  onSkip,
}: {
  task: SavedTask;
  late: boolean;
  soon: boolean;
  flags: Flags;
  onStart: () => void;
  onSnooze: () => void;
  onSkip: () => void;
}) {
  const { t, locale } = usePreferences();
  const at = new Date(task.next ?? 0).toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <section
      className="gx-pet-card is-nudge"
      data-zone=""
      role="status"
      {...flags}
    >
      <header>
        <strong title={task.name}>{task.name}</strong>
        <IconButton
          icon="close"
          label={t("Skip this time", "Пропустить в этот раз")}
          onClick={onSkip}
        />
      </header>
      <p>
        {late
          ? t(
              `Was due at ${at}, but the computer was busy or off.`,
              `Было на ${at}, но компьютер был занят или выключен.`,
            )
          : soon
            ? t(
                `I start at ${at} and take the mouse.`,
                `Начну в ${at} и возьму мышь.`,
              )
            : t(
                "I start as soon as you let go of the mouse and keys.",
                "Начну, как только вы отпустите мышь и клавиши.",
              )}
      </p>
      <footer>
        <Button onClick={onSnooze}>
          {t("In 10 minutes", "Через 10 минут")}
        </Button>
        <Button tone="primary" onClick={onStart}>
          {t("Start now", "Начать сейчас")}
        </Button>
      </footer>
    </section>
  );
}
