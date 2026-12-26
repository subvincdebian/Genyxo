import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { CALL_LANGUAGES } from "@/shared/lib/interaction-settings";
import { VOICE_OPTIONS } from "@/shared/lib/voice-catalog";
import {
  audioSnapshot,
  chime,
  onAudio,
  setAudioSettings,
  speakers,
  tunePlayer,
} from "../audio";
import { updateInteractions, useInteractions } from "../interactions";
import { usePreferences } from "../preferences-context";
import { Button, Icon, Spinner, Switch, useFeedback } from "../ui";
import {
  microphones,
  openMicrophone,
  startFailure,
  type Microphone,
} from "../use-dictation";
import {
  savedSpeed,
  saveSpeed,
  saveVoice,
  speeds,
  synthesize,
} from "../voice-call";
import { Section, Select, Setting, Slider } from "./parts";
import { SyncNote } from "./SyncNote";

const tones: Readonly<Record<string, string>> = {
  Firm: "Уверенный",
  Breezy: "Лёгкий",
  Upbeat: "Бодрый",
  Informative: "Рассудительный",
  Youthful: "Молодой",
  Excitable: "Энергичный",
  Warm: "Тёплый",
  Friendly: "Дружелюбный",
  Bright: "Яркий",
  "Easy-going": "Непринуждённый",
  Breathy: "С придыханием",
  Clear: "Чёткий",
  Smooth: "Мягкий",
  Gravelly: "С хрипотцой",
  Soft: "Тихий",
  Even: "Ровный",
  Mature: "Взрослый",
  Forward: "Прямой",
  Casual: "Разговорный",
  Gentle: "Нежный",
  Lively: "Живой",
  Knowledgeable: "Знающий",
};
const BARS = 32;

function useTest(onError: (reason: unknown) => void) {
  const [on, setOn] = useState(false);
  const meter = useRef<HTMLSpanElement>(null);
  const failed = useRef(onError);
  useEffect(() => {
    failed.current = onError;
  });
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    let current = true;
    let stream: MediaStream | null = null;
    const context = new AudioContext();
    const bars = meter.current;
    const stop = setTimeout(() => setOn(false), 30_000);
    void openMicrophone().then(
      async (opened) => {
        stream = opened;
        if (!current)
          return opened.getTracks().forEach((track) => track.stop());
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        context.createMediaStreamSource(opened).connect(analyser);
        await context.resume();
        const wave = new Float32Array(analyser.fftSize);
        let level = 0;
        const draw = () => {
          analyser.getFloatTimeDomainData(wave);
          const peak = wave.reduce(
            (highest, value) => Math.max(highest, Math.abs(value)),
            0,
          );
          const now = Math.min(
            1,
            Math.sqrt(peak * audioSnapshot().microphone) * 1.2,
          );
          level = Math.max(now, level * 0.9);
          bars?.childNodes.forEach((bar, index) => {
            if (bar instanceof HTMLElement)
              bar.style.opacity = index / BARS < level ? "1" : "0.18";
          });
          frame = requestAnimationFrame(draw);
        };
        draw();
      },
      (reason: unknown) => {
        if (!current) return;
        setOn(false);
        failed.current(startFailure(reason));
      },
    );
    return () => {
      current = false;
      clearTimeout(stop);
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      void context.close().catch(() => {});
      bars?.childNodes.forEach((bar) => {
        if (bar instanceof HTMLElement) bar.style.opacity = "0.18";
      });
    };
  }, [on]);
  return { on, setOn, meter };
}

function Voices() {
  const { t, explain } = usePreferences();
  const { notify } = useFeedback();
  const { settings } = useInteractions();
  const [state, setState] = useState<{
    name: string;
    phase: "loading" | "playing";
  } | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const turn = useRef(0);
  const ready = useRef(new Map<string, Promise<string>>());
  const stop = useCallback(() => {
    turn.current += 1;
    player.current?.pause();
    setState(null);
  }, []);
  useEffect(() => {
    const known = ready.current;
    return () => {
      turn.current += 1;
      player.current?.pause();
      for (const url of known.values())
        void url.then(URL.revokeObjectURL, () => {});
    };
  }, []);
  async function play(name: string) {
    stop();
    const now = turn.current;
    setState({ name, phase: "loading" });
    try {
      const words = t(
        `Hi, I am ${name}. What shall we work on?`,
        `Привет, я ${name}. Над чем поработаем?`,
      );
      const key = `${name}:${words}`;
      const known = ready.current.get(key) ?? synthesize(words, name);
      ready.current.set(key, known);
      known.catch(() => ready.current.delete(key));
      const url = await known;
      if (turn.current !== now) return;
      const audio = (player.current ??= new Audio());
      audio.src = url;
      audio.playbackRate = savedSpeed();
      audio.onended = () => turn.current === now && setState(null);
      await tunePlayer(audio);
      await audio.play();
      if (turn.current === now) setState({ name, phase: "playing" });
    } catch (error) {
      if (turn.current !== now) return;
      setState(null);
      notify(explain(error), { tone: "error" });
    }
  }
  return (
    <div
      className="gx-voice-list"
      data-setting="voice-name"
      role="radiogroup"
      aria-label={t("Voice", "Голос")}
    >
      {VOICE_OPTIONS.map(({ name, tone }) => {
        const phase = state?.name === name ? state.phase : null;
        return (
          <span key={name} data-on={settings.voice === name || undefined}>
            <button
              type="button"
              role="radio"
              aria-checked={settings.voice === name}
              onClick={() => {
                saveVoice(name);
                void play(name);
              }}
            >
              {name}
              <small>{t(tone, tones[tone] ?? tone)}</small>
            </button>
            <button
              type="button"
              className="gx-icon-button"
              aria-label={
                phase
                  ? t("Stop", "Остановить")
                  : t(`Listen to ${name}`, `Послушать ${name}`)
              }
              onClick={() => (phase ? stop() : void play(name))}
            >
              {phase === "loading" ? (
                <Spinner />
              ) : (
                <Icon name={phase ? "stop" : "play"} />
              )}
            </button>
          </span>
        );
      })}
    </div>
  );
}

export function Voice() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const { settings } = useInteractions();
  const audio = useSyncExternalStore(onAudio, audioSnapshot);
  const [inputs, setInputs] = useState<readonly Microphone[]>([]);
  const [outputs, setOutputs] = useState<readonly Microphone[]>([]);
  const [speed, setSpeed] = useState(savedSpeed);
  const refresh = useCallback(() => {
    void microphones().then(setInputs, () => {});
    void speakers().then(setOutputs, () => {});
  }, []);
  useEffect(() => {
    refresh();
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () =>
      navigator.mediaDevices.removeEventListener("devicechange", refresh);
  }, [refresh]);
  const test = useTest((reason) =>
    notify(
      reason === "denied"
        ? t(
            "Microphone access is off. Allow it in Windows settings.",
            "Нет доступа к микрофону. Разрешите его в настройках Windows.",
          )
        : t("The microphone did not start.", "Микрофон не включился."),
      { tone: "error" },
    ),
  );
  const list = (devices: readonly Microphone[], current: string) => [
    { id: "default", label: t("As in Windows", "Как в Windows") },
    ...devices,
    ...(current !== "default" && !devices.some(({ id }) => id === current)
      ? [{ id: current, label: t("Not connected", "Не подключено") }]
      : []),
  ];
  const microphone = t("Microphone", "Микрофон");
  const speaker = t("Speaker", "Динамик");
  const microphoneVolume = t("Microphone volume", "Громкость микрофона");
  const speakerVolume = t("Voice volume", "Громкость голоса");
  const pace = t("Speech speed", "Скорость речи");
  const language = t("Voice chat language", "Язык голосового чата");
  const dictation = t("Dictation", "Диктовка");
  return (
    <>
      <Section title={microphone}>
        <Setting id="microphone" label={microphone}>
          <Select
            label={microphone}
            value={audio.input}
            options={list(inputs, audio.input)}
            onChange={(input) => {
              test.setOn(false);
              setAudioSettings({ input });
            }}
          />
        </Setting>
        <Setting id="microphone-volume" label={microphoneVolume}>
          <Slider
            label={microphoneVolume}
            value={Math.round(audio.microphone * 100)}
            unit="%"
            onChange={(value) => setAudioSettings({ microphone: value / 100 })}
          />
        </Setting>
        <Setting
          label={t("Check", "Проверка")}
          note={t(
            "Say something. The sound stays on this computer",
            "Скажите что-нибудь. Звук остаётся на компьютере",
          )}
        >
          <span className="gx-value">
            <span className="gx-level" ref={test.meter} aria-hidden="true">
              {Array.from({ length: BARS }, (_, index) => (
                <i key={index} />
              ))}
            </span>
            <Button
              icon={test.on ? "stop" : "mic"}
              onClick={() => {
                test.setOn(!test.on);
                setTimeout(refresh, 800);
              }}
            >
              {test.on ? t("Stop", "Остановить") : t("Check", "Проверить")}
            </Button>
          </span>
        </Setting>
        <Setting
          id="dictation"
          label={dictation}
          note={t(
            "The microphone button in the message field",
            "Кнопка микрофона в поле сообщения",
          )}
        >
          <Switch
            label={dictation}
            checked={settings.dictationEnabled}
            onChange={(value) =>
              updateInteractions({ dictationEnabled: value })
            }
          />
        </Setting>
      </Section>
      <Section title={t("Sound", "Звук")}>
        <Setting id="speaker" label={speaker}>
          <Select
            label={speaker}
            value={audio.output}
            options={list(outputs, audio.output)}
            onChange={(output) => setAudioSettings({ output })}
          />
        </Setting>
        <Setting id="speaker-volume" label={speakerVolume}>
          <span className="gx-value">
            <Slider
              label={speakerVolume}
              value={Math.round(audio.speaker * 100)}
              unit="%"
              onChange={(value) => setAudioSettings({ speaker: value / 100 })}
            />
            <Button icon="sound" onClick={() => void chime().catch(() => {})}>
              {t("Check", "Проверить")}
            </Button>
          </span>
        </Setting>
      </Section>
      <Section title={t("Voice chat", "Голосовой чат")}>
        <Setting id="voice-speed" label={pace}>
          <Select
            label={pace}
            value={String(speed)}
            options={speeds.map((value) => ({
              id: String(value),
              label: `${value}×`,
            }))}
            onChange={(value) => {
              saveSpeed(Number(value));
              setSpeed(Number(value));
            }}
          />
        </Setting>
        <Setting
          id="call-language"
          label={language}
          note={t(
            "The language you speak. Helps when recognition makes mistakes",
            "Язык, на котором вы говорите. Помогает, если речь распознаётся с ошибками",
          )}
        >
          <Select
            label={language}
            value={settings.callLanguage}
            options={CALL_LANGUAGES.map(([id, label]) => ({
              id: id as string,
              label:
                id === "auto"
                  ? t("Detect automatically", "Определять самому")
                  : label,
            }))}
            onChange={(value) => updateInteractions({ callLanguage: value })}
          />
        </Setting>
      </Section>
      <Section title={t("Voice", "Голос")}>
        <Voices />
      </Section>
      <SyncNote />
    </>
  );
}
