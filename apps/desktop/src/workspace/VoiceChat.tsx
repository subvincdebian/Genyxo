import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePreferences } from "./preferences-context";
import { Button, Dialog, IconButton, Icon, Popover, Spinner, useFeedback } from "./ui";
import {
  savedVoice,
  saveVoice,
  speeds,
  synthesize,
  voices,
  type VoiceCall,
  type VoiceName,
  type VoicePhase,
} from "./voice-call";

export function Orb({
  voice,
  phase,
  meter,
}: {
  voice: VoiceName;
  phase: VoicePhase;
  meter?: () => number;
}) {
  const body = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!meter) return;
    let frame = 0;
    let shown = 0;
    const draw = () => {
      shown += (meter() - shown) * 0.22;
      if (body.current)
        body.current.style.transform = `scale(${1 + shown * 0.32})`;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [meter]);
  return (
    <span
      className="gx-orb"
      data-voice={voice}
      data-phase={phase}
      aria-hidden="true"
    >
      <span ref={body}>
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}

export function VoicePicker({
  onPick,
  onClose,
}: {
  onPick: () => void;
  onClose: () => void;
}) {
  const { t, explain } = usePreferences();
  const { notify } = useFeedback();
  const [index, setIndex] = useState(() =>
    Math.max(0, voices.findIndex(([name]) => name === savedVoice())),
  );
  const [trying, setTrying] = useState<"loading" | "playing" | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const turn = useRef(0);
  const [name, en, ru] = voices[index];
  const quiet = () => {
    turn.current += 1;
    player.current?.pause();
    player.current = null;
    setTrying(null);
  };
  useEffect(
    () => () => {
      turn.current += 1;
      player.current?.pause();
    },
    [],
  );
  const go = (next: number) => {
    quiet();
    setIndex((next + voices.length) % voices.length);
  };
  async function listen() {
    if (trying) return quiet();
    const now = ++turn.current;
    setTrying("loading");
    try {
      const url = await synthesize(
        t(
          `Hi, I am ${name}. What shall we work on?`,
          `Привет, я ${name}. Над чем поработаем?`,
        ),
        name,
      );
      if (turn.current !== now) return URL.revokeObjectURL(url);
      const audio = new Audio(url);
      player.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        if (turn.current === now) setTrying(null);
      };
      setTrying("playing");
      await audio.play();
    } catch (error) {
      if (turn.current !== now) return;
      setTrying(null);
      notify(explain(error), { tone: "error" });
    }
  }
  return (
    <Dialog
      title={t("Choose a voice", "Выберите голос")}
      className="is-voice"
      onClose={onClose}
    >
      {(close) => (
        <div
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") go(index - 1);
            else if (event.key === "ArrowRight") go(index + 1);
          }}
        >
          <div className="gx-voices">
            <IconButton
              icon="right"
              className="is-flipped"
              label={t("Previous voice", "Предыдущий голос")}
              onClick={() => go(index - 1)}
            />
            <button
              type="button"
              className="gx-voice-try"
              aria-label={
                trying
                  ? t("Stop the sample", "Остановить пример")
                  : t(`Listen to ${name}`, `Послушать голос ${name}`)
              }
              onClick={() => void listen()}
            >
              <Orb
                voice={name}
                phase={trying === "playing" ? "speaking" : "listening"}
              />
              <span className="gx-voice-play" data-busy={trying !== null}>
                {trying === "loading" ? (
                  <Spinner />
                ) : (
                  <Icon name={trying ? "close" : "play"} />
                )}
              </span>
            </button>
            <IconButton
              icon="right"
              label={t("Next voice", "Следующий голос")}
              onClick={() => go(index + 1)}
            />
          </div>
          <div key={name} className="gx-voice-name" aria-live="polite">
            <strong>{name}</strong>
            <span>{t(en, ru)}</span>
          </div>
          <div
            className="gx-dots"
            role="radiogroup"
            aria-label={t("Voice", "Голос")}
          >
            {voices.map(([item], at) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={at === index}
                aria-label={item}
                onClick={() => go(at)}
              />
            ))}
          </div>
          <Button
            tone="primary"
            className="gx-voice-pick"
            data-autofocus
            onClick={() => {
              quiet();
              saveVoice(name);
              close();
              onPick();
            }}
          >
            {t(`Choose ${name}`, `Выбрать ${name}`)}
          </Button>
        </div>
      )}
    </Dialog>
  );
}

export function VoicePanel({
  call,
  onVoice,
  onEnd,
}: {
  call: VoiceCall;
  onVoice: () => void;
  onEnd: () => void;
}) {
  const { t } = usePreferences();
  const state = useSyncExternalStore(call.subscribe, call.snapshot);
  const [small, setSmall] = useState(false);
  const { phase, seconds, muted, silent, speed, caption, mine } = state;
  const titles: Readonly<Record<VoicePhase, string>> = {
    starting: t("Connecting", "Подключаюсь"),
    listening: t("Listening", "Слушаю"),
    hearing: t("I hear you", "Слышу вас"),
    thinking: t("Thinking", "Думаю"),
    speaking: t("Speaking", "Говорю"),
    waiting: t("Confirm the action above", "Подтвердите действие выше"),
  };
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <section
      className="gx-voice"
      data-small={small}
      aria-label={t("Voice chat", "Голосовой чат")}
    >
      <button
        type="button"
        className="gx-voice-orb"
        disabled={phase !== "speaking"}
        aria-label={t("Interrupt", "Перебить")}
        title={phase === "speaking" ? t("Interrupt", "Перебить") : undefined}
        onClick={() => call.interrupt()}
      >
        <Orb
          voice={savedVoice() ?? "Kore"}
          phase={muted && phase === "listening" ? "waiting" : phase}
          meter={call.meter}
        />
      </button>
      <div className="gx-voice-text">
        <p>
          <strong role="status">
            {muted && phase === "listening"
              ? t("Microphone is off", "Микрофон выключен")
              : titles[phase]}
          </strong>
          <time>{time}</time>
        </p>
        {!small && (
          <p className="gx-voice-caption" data-mine={mine} key={caption}>
            {caption ||
              t(
                "Say what you need. You can interrupt at any moment.",
                "Скажите, что нужно. Перебить можно в любой момент.",
              )}
          </p>
        )}
      </div>
      <div className="gx-voice-tools">
        <IconButton
          icon={muted ? "micOff" : "mic"}
          className={muted ? "is-off" : ""}
          aria-pressed={muted}
          label={
            muted
              ? t("Turn the microphone on", "Включить микрофон")
              : t("Turn the microphone off", "Выключить микрофон")
          }
          onClick={() => call.mute(!muted)}
        />
        <IconButton
          icon={silent ? "soundOff" : "sound"}
          className={silent ? "is-off" : ""}
          aria-pressed={silent}
          label={
            silent
              ? t("Turn the sound on", "Включить звук")
              : t("Turn the sound off", "Выключить звук")
          }
          onClick={() => call.silence(!silent)}
        />
        {!small && (
          <Popover
            className="gx-icon-button"
            popupClassName="gx-voice-settings"
            role="dialog"
            label={t("Voice and speed", "Голос и скорость")}
            trigger={<Icon name="speed" />}
          >
            {(close) => (
              <>
                <label>
                  <span>
                    {t("Speed", "Скорость")}
                    <output>{speed}×</output>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={speeds.length - 1}
                    step={1}
                    value={Math.max(
                      0,
                      speeds.findIndex((item) => item === speed),
                    )}
                    aria-valuetext={`${speed}×`}
                    onChange={(event) =>
                      call.pace(speeds[Number(event.target.value)])
                    }
                  />
                </label>
                <button
                  type="button"
                  className="gx-item"
                  onClick={() => {
                    close();
                    onVoice();
                  }}
                >
                  <Icon name="voice" />
                  <span className="gx-item-label">
                    {t("Change voice", "Сменить голос")}
                  </span>
                  <small>{savedVoice()}</small>
                </button>
              </>
            )}
          </Popover>
        )}
        <IconButton
          icon="down"
          className={small ? "is-turned" : ""}
          aria-pressed={small}
          label={
            small ? t("Expand", "Развернуть") : t("Minimize", "Свернуть")
          }
          onClick={() => setSmall(!small)}
        />
        <Button tone="danger" icon="close" onClick={onEnd}>
          {t("End", "Завершить")}
        </Button>
      </div>
    </section>
  );
}
