import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { usePreferences } from "./preferences-context";
import { stillness } from "./sphere";
import { Button, IconButton, Icon, Popover } from "./ui";
import { Orb } from "./VoiceOrb";
import { WindowControls } from "./WindowControls";
import {
  savedVoice,
  speeds,
  type VoiceCall,
  type VoiceCallState,
  type VoicePhase,
} from "./voice-call";

function useTitle({ phase, muted }: VoiceCallState) {
  const { t } = usePreferences();
  const titles: Readonly<Record<VoicePhase, string>> = {
    starting: t("Connecting", "Подключаюсь"),
    listening: t("Listening", "Слушаю"),
    hearing: t("I hear you", "Слышу вас"),
    thinking: t("Thinking", "Думаю"),
    speaking: t("Speaking", "Говорю"),
    waiting: t("Confirm the action above", "Подтвердите действие выше"),
  };
  return muted && phase === "listening"
    ? t("Microphone is off", "Микрофон выключен")
    : titles[phase];
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function Caption({ call, state }: { call: VoiceCall; state: VoiceCallState }) {
  const { t } = usePreferences();
  const { caption, mine, deaf, muted } = state;
  const line = useRef<HTMLParagraphElement>(null);
  const words = useMemo(() => {
    const list = caption.split(/\s+/).filter(Boolean);
    const total = list.reduce((sum, word) => sum + word.length + 1, 0);
    let passed = 0;
    return list.map((word) => {
      const at = passed / total;
      passed += word.length + 1;
      return { word, at };
    });
  }, [caption]);
  useEffect(() => {
    if (mine || !words.length) return;
    let frame = 0;
    const follow = () => {
      const done = call.progress();
      const spans = line.current?.children ?? [];
      words.forEach(({ at }, index) => {
        const span = spans[index];
        if (span instanceof HTMLElement) span.dataset.said = String(at <= done);
      });
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [call, mine, words]);
  return (
    <p
      key={caption}
      ref={line}
      className="gx-talk-caption"
      data-mine={mine}
      data-long={caption.length > 130}
      data-hint={!caption}
    >
      {caption
        ? words.map(({ word }, index) => (
            <span key={index} data-said={mine}>
              {word}{" "}
            </span>
          ))
        : deaf && !muted
          ? t(
              "I can't hear you yet. Check the microphone or choose another one in the voice settings.",
              "Пока вас не слышу. Проверьте микрофон или выберите другой в настройках голоса.",
            )
          : t(
              "Say what you need. You can interrupt at any moment.",
              "Скажите, что нужно. Перебить можно в любой момент.",
            )}
    </p>
  );
}

function Tools({
  call,
  state,
  onVoice,
}: {
  call: VoiceCall;
  state: VoiceCallState;
  onVoice: () => void;
}) {
  const { t } = usePreferences();
  const { muted, silent, speed, devices } = state;
  return (
    <>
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
      <Popover
        className="gx-icon-button"
        popupClassName="gx-voice-settings"
        role="dialog"
        label={t("Voice settings", "Настройки голоса")}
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
            {devices.length > 1 && (
              <div
                className="gx-voice-microphones"
                role="radiogroup"
                aria-label={t("Microphone", "Микрофон")}
              >
                {devices.map((device) => (
                  <button
                    key={device.id}
                    type="button"
                    role="radio"
                    aria-checked={device.active}
                    className="gx-item"
                    title={device.label}
                    onClick={() => void call.choose(device.id)}
                  >
                    <Icon name="mic" />
                    <span className="gx-item-label">{device.label}</span>
                    {device.active && <Icon name="check" />}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </Popover>
    </>
  );
}

function Stage({
  call,
  state,
  problem,
  leaving,
  source,
  dock,
  onDock,
  onVoice,
  onEnd,
  onGone,
}: {
  call: VoiceCall;
  state: VoiceCallState;
  problem: string | null;
  leaving: "dock" | "end" | null;
  source: RefObject<HTMLElement | null>;
  dock: RefObject<HTMLElement | null>;
  onDock: () => void;
  onVoice: () => void;
  onEnd: () => void;
  onGone: () => void;
}) {
  const { t } = usePreferences();
  const title = useTitle(state);
  const dialog = useRef<HTMLDialogElement>(null);
  const orb = useRef<HTMLButtonElement>(null);
  const gone = useRef(onGone);
  const { phase, seconds, muted } = state;
  useEffect(() => {
    gone.current = onGone;
  });

  const travel = (target: HTMLElement | null) => {
    const from = orb.current?.getBoundingClientRect();
    const to = target?.getBoundingClientRect();
    if (!from?.width || !to?.width || stillness()) return null;
    const x = to.left + to.width / 2 - from.left - from.width / 2;
    const y = to.top + to.height / 2 - from.top - from.height / 2;
    return `translate(${x}px, ${y}px) scale(${to.width / from.width})`;
  };
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    orb.current?.focus({ preventScroll: true });
    const start = travel(source.current);
    if (start)
      orb.current?.animate([{ transform: start }, { transform: "none" }], {
        duration: 460,
        easing: "cubic-bezier(0.32, 0.72, 0, 1)",
      });
    return () => element.close();
  }, [source]);
  useEffect(() => {
    if (!leaving) return;
    const end = travel(leaving === "dock" ? dock.current : source.current);
    const flight = orb.current?.animate(
      end
        ? [{ transform: "none" }, { transform: end }]
        : [{ opacity: 1 }, { opacity: 0 }],
      {
        duration: end ? 320 : 160,
        easing: "cubic-bezier(0.32, 0.72, 0, 1)",
        fill: "forwards",
      },
    );
    const timer = setTimeout(() => gone.current(), end ? 310 : 150);
    return () => {
      clearTimeout(timer);
      flight?.cancel();
    };
  }, [dock, leaving, source]);

  return (
    <dialog
      ref={dialog}
      className="gx-talk"
      data-voice={savedVoice() ?? "Kore"}
      data-leaving={leaving !== null}
      aria-label={t("Voice chat", "Голосовой чат")}
      onCancel={(event) => {
        event.preventDefault();
        onDock();
      }}
    >
      <div className="gx-talk-back" />
      <header className="gx-talk-head">
        <time>{clock(seconds)}</time>
        <IconButton
          icon="shrink"
          label={t("Minimize", "Свернуть")}
          onClick={onDock}
        />
      </header>
      <WindowControls />
      <button
        ref={orb}
        type="button"
        className="gx-talk-orb"
        aria-disabled={phase !== "speaking"}
        aria-label={t("Interrupt", "Перебить")}
        title={phase === "speaking" ? t("Interrupt", "Перебить") : undefined}
        onClick={() => phase === "speaking" && call.interrupt()}
      >
        <Orb
          voice={savedVoice() ?? "Kore"}
          phase={muted && phase === "listening" ? "waiting" : phase}
          meter={call.meter}
        />
      </button>
      <div className="gx-talk-text">
        <p className="gx-talk-state" role="status">
          <span key={title}>{title}</span>
        </p>
        <Caption call={call} state={state} />
        {problem && (
          <p className="gx-talk-problem" role="alert">
            {problem}
          </p>
        )}
      </div>
      <footer className="gx-talk-tools">
        <Tools call={call} state={state} onVoice={onVoice} />
        <IconButton
          icon="close"
          className="is-end"
          label={t("End", "Завершить")}
          onClick={onEnd}
        />
      </footer>
    </dialog>
  );
}

export function VoicePanel({
  call,
  problem,
  source,
  onVoice,
  onEnd,
}: {
  call: VoiceCall;
  problem: string | null;
  source: RefObject<HTMLElement | null>;
  onVoice: () => void;
  onEnd: () => void;
}) {
  const { t } = usePreferences();
  const state = useSyncExternalStore(call.subscribe, call.snapshot);
  const title = useTitle(state);
  const [staged, setStaged] = useState(true);
  const [request, setRequest] = useState<"dock" | "end" | null>(null);
  const dock = useRef<HTMLButtonElement>(null);
  const { phase, seconds, muted, caption, mine, deaf } = state;
  const leaving = request ?? (phase === "waiting" ? "dock" : null);
  return (
    <>
      <section
        className="gx-voice"
        data-staged={staged}
        aria-hidden={staged}
        aria-label={t("Voice chat", "Голосовой чат")}
      >
        <button
          ref={dock}
          type="button"
          className="gx-voice-orb"
          aria-label={t("Full screen", "На весь экран")}
          title={t("Full screen", "На весь экран")}
          onClick={() => {
            setRequest(null);
            setStaged(true);
          }}
        >
          {!staged && (
            <Orb
              voice={savedVoice() ?? "Kore"}
              phase={muted && phase === "listening" ? "waiting" : phase}
              meter={call.meter}
            />
          )}
        </button>
        {!staged && (
          <>
            <div className="gx-voice-text">
              <p>
                <strong role="status">{title}</strong>
                <time>{clock(seconds)}</time>
              </p>
              <p
                className="gx-voice-caption"
                data-mine={mine}
                data-bad={problem !== null}
                key={problem ?? caption}
              >
                {problem ||
                  caption ||
                  (deaf && !muted
                    ? t("I can't hear you yet.", "Пока вас не слышу.")
                    : t("Say what you need.", "Скажите, что нужно."))}
              </p>
            </div>
            <div className="gx-voice-tools">
              <Tools call={call} state={state} onVoice={onVoice} />
              <Button tone="danger" icon="close" onClick={onEnd}>
                {t("End", "Завершить")}
              </Button>
            </div>
          </>
        )}
      </section>
      {staged && (
        <Stage
          call={call}
          state={state}
          problem={problem}
          leaving={leaving}
          source={source}
          dock={dock}
          onDock={() => setRequest("dock")}
          onVoice={onVoice}
          onEnd={() => setRequest("end")}
          onGone={() => {
            if (request === "end") onEnd();
            else {
              setStaged(false);
              setRequest(null);
            }
          }}
        />
      )}
    </>
  );
}
