import "../fonts.css";
import "../workspace.css";
import "../composer.css";
import "./quick.css";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { api } from "../api";
import { CrashGuard } from "../Crash";
import { Waveform } from "../DictationBar";
import { useMicrophoneProblem } from "../microphone-problem";
import { PreferencesProvider, usePreferences } from "../preferences-context";
import { TooltipLayer } from "../Tooltip";
import { Icon, IconButton, Spinner } from "../ui";
import { useDictation } from "../use-dictation";
import type { Selection } from "./selection";
import { SelectionCard } from "./SelectionCard";

type View = "off" | "ask" | "voice" | "select";
const HINT = 2_400;
const LEAVE = 160;
const LONGEST = 6_000;

function Quick() {
  const { t } = usePreferences();
  const explain = useMicrophoneProblem();
  const [view, setView] = useState<View>("off");
  const [hint, setHint] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const anywhere = useRef(false);
  const ended = useRef(false);
  const timer = useRef(0);
  const [selection, setSelection] = useState<Selection>();
  const [turn, setTurn] = useState(0);
  const held = useRef(false);

  const close = () => {
    clearTimeout(timer.current);
    dictation.cancel();
    setView("off");
    timer.current = window.setTimeout(() => {
      setHint("");
      void api.quickHide().catch(() => {});
    }, LEAVE);
  };
  const say = (words: string) => {
    clearTimeout(timer.current);
    setHint(words);
    timer.current = window.setTimeout(close, HINT);
  };
  const edit = async (words: string, why: string) => {
    clearTimeout(timer.current);
    anywhere.current = false;
    setText(words);
    setHint(why);
    setView("ask");
    await api.quickEdit().catch(() => {});
    field.current?.focus();
  };
  const reasons: Readonly<Record<string, string>> = {
    moved: t(
      "The window changed. Copy the text and paste it yourself.",
      "Окно сменилось. Скопируйте текст и вставьте сами.",
    ),
    held: t(
      "A key stayed pressed. Copy the text and paste it yourself.",
      "Клавиша осталась нажатой. Скопируйте текст и вставьте сами.",
    ),
    secret: t(
      "This is a password field. Genyxo does not type there.",
      "Это поле пароля. Туда Genyxo не печатает.",
    ),
    access: t(
      "Allow Genyxo in System Settings → Privacy & Security → Accessibility. The text is here.",
      "Разрешите Genyxo в «Настройки → Конфиденциальность и безопасность → Универсальный доступ». Текст здесь.",
    ),
    blocked: t(
      "This program does not accept typing. Copy the text.",
      "Эта программа не принимает ввод. Скопируйте текст.",
    ),
  };
  const dictation = useDictation({
    onText: (spoken) => {
      if (!anywhere.current) {
        setText((now) => (now.trim() ? `${now.trimEnd()} ${spoken}` : spoken));
        field.current?.focus();
        return;
      }
      void api
        .quickType(spoken)
        .catch(() => "blocked")
        .then((result) => {
          if (result === "typed") close();
          else void edit(spoken, reasons[result] ?? reasons.blocked);
        });
    },
    onError: (reason) => say(explain(reason)),
  });
  const show = useEffectEvent((mode: string) => {
    if (mode === "ask") {
      clearTimeout(timer.current);
      if (anywhere.current) dictation.cancel();
      anywhere.current = false;
      setHint("");
      setView("ask");
      requestAnimationFrame(() => field.current?.focus());
    } else if (mode === "select") {
      clearTimeout(timer.current);
      dictation.cancel();
      anywhere.current = false;
      held.current = false;
      setHint("");
      void api.quickSelection().then(
        (found) => {
          setSelection(found);
          setTurn((now) => now + 1);
          setView("select");
        },
        () => close(),
      );
    } else if (mode === "listen") {
      clearTimeout(timer.current);
      dictation.cancel();
      anywhere.current = true;
      ended.current = false;
      setHint("");
      setView("voice");
      setTimeout(begin, 30);
    } else if (mode === "secret") {
      anywhere.current = true;
      setView("voice");
      say(reasons.secret);
    } else if (mode === "short" && anywhere.current) {
      dictation.cancel();
      say(t("Hold the keys while you speak", "Держите клавиши, пока говорите"));
    } else if (mode === "finish" && anywhere.current) {
      ended.current = true;
      dictation.finish();
    }
  });
  const begin = useEffectEvent(() => dictation.start());
  const finish = useEffectEvent(() => dictation.finish());
  const leave = useEffectEvent(() => {
    if (view === "ask" && !sending && dictation.state === "idle") close();
    if (view === "select" && !held.current) close();
  });
  useEffect(() => {
    let gone = false;
    let stop = () => {};
    void api
      .onQuick((mode) => show(mode))
      .then(
        async (off) => {
          if (gone) off();
          else {
            stop = off;
            show(await api.quickState());
          }
        },
        () => {},
      );
    const blur = () => leave();
    window.addEventListener("blur", blur);
    return () => {
      gone = true;
      stop();
      window.removeEventListener("blur", blur);
    };
  }, []);
  useEffect(() => {
    if (dictation.state === "recording" && anywhere.current && ended.current)
      finish();
  }, [dictation.state]);
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    area.style.height = "0";
    area.style.height = `${area.scrollHeight}px`;
  }, [text, view]);

  async function send() {
    const words = text.trim();
    if (!words || sending) return;
    setSending(true);
    try {
      await api.quickSend(words);
      setText("");
      setHint("");
      setView("off");
    } catch {
      setHint(
        t(
          "The question was not sent. Try again.",
          "Вопрос не отправился. Попробуйте ещё раз.",
        ),
      );
    } finally {
      setSending(false);
    }
  }
  const { state } = dictation;
  if (view === "voice")
    return (
      <div className="gx-spot is-voice" role="status">
        <div className="gx-spot-pill">
          {hint ? (
            <span>{hint}</span>
          ) : state === "recording" ? (
            <>
              <i className="gx-spot-dot" />
              <Waveform meter={dictation.meter} />
            </>
          ) : (
            <>
              <Spinner />
              <span>
                {state === "working"
                  ? t("Turning speech into text", "Превращаю речь в текст")
                  : t("Turning on the microphone", "Включаю микрофон")}
              </span>
            </>
          )}
        </div>
      </div>
    );
  if (view === "off") return null;
  if (view === "select")
    return (
      <div
        className={`gx-spot ${selection?.above ? "is-above" : ""}`}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        {selection && (
          <SelectionCard
            key={turn}
            selection={selection}
            reasons={reasons}
            onHold={(hold) => (held.current = hold)}
            onClose={close}
          />
        )}
      </div>
    );
  const recording = state === "recording";
  return (
    <div className="gx-spot">
      <form
        className="gx-spot-box"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            if (state === "idle") close();
            else dictation.cancel();
          } else if (
            event.key === "Enter" &&
            !event.shiftKey &&
            event.target === field.current
          ) {
            event.preventDefault();
            void send();
          }
        }}
      >
        <textarea
          ref={field}
          rows={1}
          autoFocus
          maxLength={LONGEST}
          value={text}
          aria-label={t("Quick question", "Быстрый вопрос")}
          placeholder={t("Ask Genyxo", "Спросите Genyxo")}
          onChange={(event) => setText(event.target.value)}
        />
        <footer>
          <small role="status">
            {hint ||
              t("Enter to send, Esc to close", "Enter отправит, Esc закроет")}
          </small>
          {hint && text && (
            <IconButton
              icon="copy"
              label={t("Copy", "Копировать")}
              onClick={() =>
                void navigator.clipboard
                  .writeText(text)
                  .then(() => setHint(t("Copied", "Скопировано")))
              }
            />
          )}
          {recording && <Waveform meter={dictation.meter} />}
          {dictation.available && (
            <IconButton
              icon={recording ? "check" : "mic"}
              label={
                recording
                  ? t("Finish dictation", "Закончить диктовку")
                  : t("Dictate", "Продиктовать")
              }
              disabled={state === "starting" || state === "working"}
              onClick={recording ? dictation.finish : dictation.start}
            />
          )}
          <button
            type="submit"
            className="gx-send"
            aria-label={t("Send", "Отправить")}
            disabled={!text.trim() || sending || state !== "idle"}
          >
            {sending || state === "working" ? (
              <Spinner />
            ) : (
              <Icon name="send" />
            )}
          </button>
        </footer>
      </form>
    </div>
  );
}

export function QuickApp() {
  useLayoutEffect(() => {
    document.documentElement.dataset.quick = "";
  }, []);
  return (
    <PreferencesProvider>
      <CrashGuard>
        <Quick />
      </CrashGuard>
      <TooltipLayer />
    </PreferencesProvider>
  );
}
