import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { distance, landing, settle, wrap, type Motion } from "./carousel";
import { usePreferences } from "./preferences-context";
import { stillness } from "./sphere";
import { Button, Dialog, Icon, IconButton, Spinner } from "./ui";
import { Orb } from "./VoiceOrb";
import {
  savedVoice,
  saveVoice,
  synthesize,
  voices,
  type VoiceName,
} from "./voice-call";

const COUNT = voices.length;
const samples = new Map<string, Promise<string>>();

function sample(name: VoiceName, words: string) {
  const key = `${name}:${words}`;
  const known = samples.get(key);
  if (known) return known;
  const made = synthesize(words, name);
  samples.set(key, made);
  made.catch(() => samples.delete(key));
  return made;
}

function useSample() {
  const { t, explain } = usePreferences();
  const [state, setState] = useState<"loading" | "playing" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const tools = useRef<{
    audio: HTMLAudioElement;
    context: AudioContext;
    analyser: AnalyserNode;
  } | null>(null);
  const turn = useRef(0);
  const stop = useCallback(() => {
    turn.current += 1;
    tools.current?.audio.pause();
    setState(null);
  }, []);
  useEffect(
    () => () => {
      turn.current += 1;
      tools.current?.audio.pause();
      void tools.current?.context.close();
      tools.current = null;
    },
    [],
  );
  const play = useCallback(
    async (name: VoiceName) => {
      stop();
      const now = turn.current;
      setProblem(null);
      setState("loading");
      try {
        const url = await sample(
          name,
          t(
            `Hi, I am ${name}. What shall we work on?`,
            `Привет, я ${name}. Над чем поработаем?`,
          ),
        );
        if (turn.current !== now) return;
        if (!tools.current) {
          const audio = new Audio();
          const context = new AudioContext();
          const analyser = context.createAnalyser();
          analyser.fftSize = 512;
          context.createMediaElementSource(audio).connect(analyser);
          analyser.connect(context.destination);
          tools.current = { audio, context, analyser };
        }
        const { audio, context } = tools.current;
        await context.resume();
        if (turn.current !== now) return;
        audio.src = url;
        audio.onended = () => turn.current === now && setState(null);
        await audio.play();
        if (turn.current === now) setState("playing");
      } catch (error) {
        if (turn.current !== now) return;
        setState(null);
        setProblem(
          error instanceof DOMException
            ? t(
                "The sound could not be played.",
                "Не удалось воспроизвести звук.",
              )
            : explain(error),
        );
      }
    },
    [explain, stop, t],
  );
  const [meter] = useState(() => {
    const wave = new Float32Array(512);
    return () => {
      const known = tools.current;
      if (!known || known.audio.paused) return 0;
      known.analyser.getFloatTimeDomainData(wave);
      return Math.min(
        1,
        Math.sqrt(
          wave.reduce((sum, value) => sum + value * value, 0) / wave.length,
        ) * 6,
      );
    };
  });
  return { state, problem, play, stop, meter };
}

export function VoicePicker({
  onPick,
  onClose,
}: {
  onPick: () => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      voices.findIndex(([name]) => name === savedVoice()),
    ),
  );
  const { state, problem, play, stop, meter } = useSample();
  const slides = useRef<(HTMLButtonElement | null)[]>([]);
  const motion = useRef<Motion>({ position: index, velocity: 0 });
  const frame = useRef(0);
  const aim = useRef(index);
  const drag = useRef<{
    id: number;
    x: number;
    from: number;
    moved: boolean;
    trail: { x: number; at: number }[];
  } | null>(null);
  const skipClick = useRef(false);
  const [name, en, ru] = voices[index];

  const place = useCallback((position: number) => {
    slides.current.forEach((slide, at) => {
      if (!slide) return;
      const gap = distance(at, position, COUNT);
      const far = Math.min(Math.abs(gap), 3);
      const shift = Math.sign(gap) * (far * 80 - Math.max(0, far - 1) * 26);
      slide.style.transform = `translateX(${shift}%) scale(${Math.max(0.3, 1 - far * 0.46)})`;
      slide.style.opacity = String(Math.max(0, 1 - far * 0.42));
      slide.style.zIndex = String(10 - Math.round(far * 3));
      slide.style.visibility = far > 2.35 ? "hidden" : "visible";
    });
  }, []);
  const glide = useCallback(
    (target: number, velocity = 0, damping = 1) => {
      cancelAnimationFrame(frame.current);
      if (stillness()) {
        motion.current = { position: target, velocity: 0 };
        place(target);
        return;
      }
      motion.current = { position: motion.current.position, velocity };
      let before = performance.now();
      const step = (time: number) => {
        motion.current = settle(
          motion.current,
          target,
          (time - before) / 1_000,
          damping,
        );
        before = time;
        place(motion.current.position);
        if (motion.current.position !== target)
          frame.current = requestAnimationFrame(step);
      };
      frame.current = requestAnimationFrame(step);
    },
    [place],
  );
  useEffect(() => {
    place(motion.current.position);
    return () => cancelAnimationFrame(frame.current);
  }, [place]);
  useEffect(() => {
    const timer = setTimeout(() => void play(voices[index][0]), 420);
    return () => clearTimeout(timer);
  }, [index, play]);

  function go(next: number, input: { velocity?: number; jump?: boolean } = {}) {
    const target = next;
    aim.current = target;
    if (wrap(target, COUNT) !== index) {
      stop();
      setIndex(wrap(target, COUNT));
    }
    if (input.jump) {
      cancelAnimationFrame(frame.current);
      motion.current = { position: target, velocity: 0 };
      place(target);
    } else
      glide(
        target,
        input.velocity ?? motion.current.velocity,
        Math.abs(input.velocity ?? 0) > 1.2 ? 0.82 : 1,
      );
  }
  const spacing = () => (slides.current[index]?.offsetWidth ?? 180) * 0.8;
  const toward = (at: number) => aim.current + distance(at, aim.current, COUNT);
  function grab(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    cancelAnimationFrame(frame.current);
    skipClick.current = false;
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      from: motion.current.position,
      moved: false,
      trail: [{ x: event.clientX, at: event.timeStamp }],
    };
  }
  function pull(event: PointerEvent<HTMLDivElement>) {
    const held = drag.current;
    if (held?.id !== event.pointerId) return;
    const moved = event.clientX - held.x;
    if (!held.moved && Math.abs(moved) < 6) return;
    if (!held.moved) {
      held.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    held.trail = [
      ...held.trail.filter((point) => event.timeStamp - point.at < 90),
      { x: event.clientX, at: event.timeStamp },
    ];
    motion.current = {
      position: held.from - moved / spacing(),
      velocity: 0,
    };
    place(motion.current.position);
  }
  function release(event: PointerEvent<HTMLDivElement>) {
    const held = drag.current;
    if (held?.id !== event.pointerId) return;
    drag.current = null;
    if (!held.moved) return glide(aim.current);
    skipClick.current = true;
    const [first] = held.trail.filter(
      (point) => event.timeStamp - point.at < 90,
    );
    const time = first ? (event.timeStamp - first.at) / 1_000 : 0;
    const velocity =
      time > 0.008 ? -(event.clientX - first.x) / time / spacing() : 0;
    go(landing(motion.current.position, velocity), { velocity });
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
            if (event.key === "ArrowLeft") go(aim.current - 1, { jump: true });
            else if (event.key === "ArrowRight")
              go(aim.current + 1, { jump: true });
          }}
        >
          <div
            className="gx-voices"
            onPointerDown={grab}
            onPointerMove={pull}
            onPointerUp={release}
            onPointerCancel={release}
          >
            {voices.map(([item], at) => (
              <button
                key={item}
                ref={(element) => {
                  slides.current[at] = element;
                }}
                type="button"
                className="gx-voice-slide"
                tabIndex={at === index ? 0 : -1}
                aria-hidden={at !== index}
                aria-label={
                  state
                    ? t("Stop the sample", "Остановить пример")
                    : t(`Listen to ${item}`, `Послушать голос ${item}`)
                }
                onDragStart={(event) => event.preventDefault()}
                onClick={() => {
                  if (skipClick.current) skipClick.current = false;
                  else if (at !== index) go(toward(at));
                  else if (state) stop();
                  else void play(item);
                }}
              >
                {Math.abs(distance(at, index, COUNT)) < 3 && (
                  <Orb
                    voice={item}
                    phase={
                      at === index && state === "playing"
                        ? "speaking"
                        : at === index && state === "loading"
                          ? "thinking"
                          : "listening"
                    }
                    meter={at === index ? meter : undefined}
                  />
                )}
              </button>
            ))}
          </div>
          <div className="gx-voice-line">
            <IconButton
              icon="right"
              className="is-flipped"
              label={t("Previous voice", "Предыдущий голос")}
              onClick={() => go(aim.current - 1)}
            />
            <div key={name} className="gx-voice-name" aria-live="polite">
              <strong>{name}</strong>
              <span>{t(en, ru)}</span>
            </div>
            <IconButton
              icon="right"
              label={t("Next voice", "Следующий голос")}
              onClick={() => go(aim.current + 1)}
            />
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
                onClick={() => go(toward(at))}
              />
            ))}
          </div>
          <p
            className="gx-voice-sample"
            role="status"
            data-bad={problem !== null}
          >
            {problem ? (
              problem
            ) : state === "loading" ? (
              <>
                <Spinner />
                {t("Loading the sample", "Загружаю пример")}
              </>
            ) : state === "playing" ? (
              <>
                <Icon name="sound" />
                {t("Playing", "Звучит пример")}
              </>
            ) : (
              t(
                "Press the sphere to listen again",
                "Нажмите на сферу, чтобы послушать ещё раз",
              )
            )}
          </p>
          <Button
            tone="primary"
            className="gx-voice-pick"
            data-autofocus
            onClick={() => {
              stop();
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
