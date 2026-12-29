import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePreferences } from "../preferences-context";
import { calm } from "../theme";
import { IconButton } from "../ui";
import type { VoiceCall, VoicePhase } from "../voice-call";
import type { Flags } from "./PetHands";
import { PetModeSelect, type PetMode } from "./PetModeSelect";

const RINGS = 3;

export function Waves({
  meter,
  phase,
}: {
  meter: () => number;
  phase: VoicePhase;
}) {
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let level = 0;
    let before = performance.now();
    const draw = (time: number) => {
      const seconds = Math.min(0.05, (time - before) / 1_000);
      before = time;
      level += (meter() - level) * (1 - Math.exp(-seconds * 12));
      const still = calm();
      [...(root.current?.children ?? [])].forEach((ring, index) => {
        if (!(ring instanceof HTMLElement)) return;
        const drift = still ? 0 : Math.sin(time / 420 - index * 0.9) * 0.02;
        const size = still ? 1 : 1 + level * (0.16 + index * 0.17) + drift;
        ring.style.transform = `scale(${size.toFixed(3)})`;
        ring.style.opacity = String(
          Math.min(0.9, 0.16 + level * 0.9 - index * 0.05),
        );
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [meter]);
  return (
    <span
      ref={root}
      className="gx-pet-waves"
      data-phase={phase}
      aria-hidden="true"
    >
      {Array.from({ length: RINGS }, (_, index) => (
        <i key={index} />
      ))}
    </span>
  );
}

export function PetCall({
  call,
  problem,
  mode,
  flags,
  onMode,
  onEnd,
}: {
  call: VoiceCall;
  problem: string | null;
  mode: PetMode;
  flags: Flags;
  onMode: (mode: PetMode) => void;
  onEnd: () => void;
}) {
  const { t } = usePreferences();
  const state = useSyncExternalStore(call.subscribe, call.snapshot);
  const { phase, muted, caption, mine, deaf } = state;
  const titles: Readonly<Record<VoicePhase, string>> = {
    starting: t("Connecting", "Подключаюсь"),
    listening: muted
      ? t("Microphone is off", "Микрофон выключен")
      : t("Listening", "Слушаю"),
    hearing: t("I hear you", "Слышу вас"),
    thinking: t("Thinking", "Думаю"),
    speaking: t("Speaking", "Говорю"),
    waiting: t("Waiting for you", "Жду вас"),
  };
  const hint =
    deaf && !muted
      ? t(
          "I can't hear you yet. Check the microphone.",
          "Пока вас не слышу. Проверьте микрофон.",
        )
      : mode === "do"
        ? t(
            "Tell me what to do on the computer.",
            "Скажите, что сделать на компьютере.",
          )
        : mode === "show"
          ? t(
              "Tell me what to show you on the computer.",
              "Скажите, что показать на компьютере.",
            )
          : t(
              "Say anything. You can interrupt me.",
              "Говорите. Меня можно перебить.",
            );
  const line = problem ?? (caption || hint);
  return (
    <>
      <Waves meter={call.meter} phase={phase} />
      <section
        className="gx-pet-card is-call"
        data-zone=""
        role="dialog"
        aria-label={t("Voice chat", "Голосовой чат")}
        {...flags}
      >
        <small role="status">
          <span key={titles[phase]}>{titles[phase]}</span>
        </small>
        <p
          key={line}
          data-mine={(mine && !problem) || undefined}
          data-quiet={line === hint || undefined}
          data-bad={problem !== null || undefined}
        >
          {line}
        </p>
        <footer>
          <IconButton
            icon={muted ? "micOff" : "mic"}
            aria-pressed={muted}
            className={muted ? "is-off" : ""}
            label={
              muted
                ? t("Turn the microphone on", "Включить микрофон")
                : t("Turn the microphone off", "Выключить микрофон")
            }
            onClick={() => call.mute(!muted)}
          />
          <PetModeSelect mode={mode} onMode={onMode} />
          <IconButton
            icon="close"
            className="is-end"
            label={t("End", "Завершить")}
            onClick={onEnd}
          />
        </footer>
      </section>
    </>
  );
}
