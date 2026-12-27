import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api } from "../api";
import { usePreferences } from "../preferences-context";
import { Button, Icon, IconButton, Spinner, type IconName } from "../ui";
import {
  withEdges,
  type Selection,
  type SelectionProblem,
  type TextAction,
} from "./selection";

type Step =
  | Readonly<{ name: "choose"; problem?: string }>
  | Readonly<{ name: "working"; action: TextAction }>
  | Readonly<{ name: "ready"; action: TextAction; text: string }>;

export function SelectionCard({
  selection,
  reasons,
  onHold,
  onClose,
}: {
  selection: Selection;
  reasons: Readonly<Record<string, string>>;
  onHold: (hold: boolean) => void;
  onClose: () => void;
}) {
  const { t, lang, explain } = usePreferences();
  const [step, setStep] = useState<Step>({ name: "choose" });
  const [wish, setWish] = useState("");
  const [note, setNote] = useState("");
  const [refusal, setRefusal] = useState("");
  const [placing, setPlacing] = useState(false);
  const run = useRef(0);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selection.problem) card.current?.focus();
  }, [selection.problem]);
  useEffect(
    () => () => {
      run.current += 1;
    },
    [],
  );

  const actions: readonly (readonly [TextAction, string, IconName])[] = [
    ["improve", t("Improve", "Улучшить"), "spark"],
    ["fix", t("Fix mistakes", "Исправить ошибки"), "check"],
    ["shorten", t("Make shorter", "Сократить"), "shrink"],
    ["translate", t("Translate", "Перевести"), "globe"],
    ["explain", t("Explain", "Объяснить"), "bulb"],
  ];
  const problems: Readonly<Record<SelectionProblem, string>> = {
    none: t(
      "Select text in any program, then press the keys again.",
      "Выделите текст в любой программе и нажмите клавиши ещё раз.",
    ),
    secret: t(
      "This is a password field. Genyxo does not read it.",
      "Это поле пароля. Genyxo его не читает.",
    ),
    access: reasons.access,
    held: t(
      "Release the keys and try again.",
      "Отпустите клавиши и попробуйте ещё раз.",
    ),
    long: t(
      "The text is too long. Select up to 12,000 characters.",
      "Текст слишком длинный. Выделите до 12 000 знаков.",
    ),
  };

  async function start(action: TextAction) {
    const mine = ++run.current;
    setNote("");
    setRefusal("");
    setStep({ name: "working", action });
    onHold(true);
    card.current?.focus();
    try {
      const text = await api.textHelp({
        text: selection.text,
        action,
        language: lang,
        ...(action === "custom" ? { instruction: wish.trim() } : {}),
      });
      if (run.current === mine) setStep({ name: "ready", action, text });
    } catch (error) {
      if (run.current !== mine) return;
      setStep({ name: "choose", problem: explain(error) });
      onHold(false);
    }
  }
  function back() {
    run.current += 1;
    setNote("");
    setRefusal("");
    setStep({ name: "choose" });
    onHold(false);
  }
  async function copy(text: string) {
    await navigator.clipboard.writeText(text).then(
      () => setNote(t("Copied", "Скопировано")),
      () => setNote(t("Could not copy", "Не удалось скопировать")),
    );
  }
  async function replace(text: string) {
    if (placing) return;
    setPlacing(true);
    const result = await api
      .quickReplace(withEdges(selection.text, text))
      .catch(() => "blocked");
    setPlacing(false);
    if (result === "typed") onClose();
    else setRefusal(reasons[result] ?? reasons.blocked);
  }
  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (step.name === "choose") onClose();
      else back();
      return;
    }
    const way = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!way || step.name !== "choose") return;
    const all = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("[data-step]"),
    ];
    const now = all.findIndex((item) => item === document.activeElement);
    event.preventDefault();
    all[(now + way + all.length) % all.length]?.focus();
  }

  const title =
    step.name === "choose"
      ? ""
      : step.action === "custom"
        ? wish.trim()
        : (actions.find(([id]) => id === step.action)?.[1] ?? "");
  const line = selection.text.replace(/\s+/g, " ").trim();
  return (
    <div
      ref={card}
      className="gx-mark"
      role="dialog"
      aria-label={t("Selected text", "Выделенный текст")}
      tabIndex={-1}
      onKeyDown={move}
    >
      <header>
        {step.name === "choose" ? (
          <p>
            {selection.problem ? t("Selected text", "Выделенный текст") : line}
          </p>
        ) : (
          <>
            <IconButton icon="back" label={t("Back", "Назад")} onClick={back} />
            <strong>{title}</strong>
          </>
        )}
        <IconButton
          icon="close"
          label={t("Close", "Закрыть")}
          onClick={onClose}
        />
      </header>
      {selection.problem ? (
        <p className="gx-mark-note" role="alert">
          {problems[selection.problem]}
        </p>
      ) : step.name === "choose" ? (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (wish.trim()) void start("custom");
            }}
          >
            <input
              autoFocus
              data-step
              maxLength={500}
              value={wish}
              aria-label={t(
                "What to do with the text",
                "Что сделать с текстом",
              )}
              placeholder={t("What should I do?", "Что сделать?")}
              onChange={(event) => setWish(event.target.value)}
            />
            <button
              type="submit"
              className="gx-send"
              aria-label={t("Send", "Отправить")}
              disabled={!wish.trim()}
            >
              <Icon name="send" />
            </button>
          </form>
          {step.problem && (
            <p className="gx-mark-note is-problem" role="alert">
              {step.problem}
            </p>
          )}
          <div className="gx-mark-list">
            {actions.map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                data-step
                onClick={() => void start(id)}
              >
                <Icon name={icon} />
                {label}
              </button>
            ))}
          </div>
        </>
      ) : step.name === "working" ? (
        <p className="gx-mark-wait" role="status">
          <Spinner />
          {t("Working on the text", "Работаю с текстом")}
        </p>
      ) : (
        <>
          <div className="gx-mark-text" tabIndex={0}>
            {step.text}
          </div>
          {refusal && (
            <p className="gx-mark-note" role="alert">
              {refusal}
            </p>
          )}
          <footer>
            <small role="status">{note}</small>
            {step.action === "explain" ? (
              <Button
                autoFocus
                tone="primary"
                onClick={() => void copy(step.text)}
              >
                {t("Copy", "Копировать")}
              </Button>
            ) : (
              <>
                <Button onClick={() => void copy(step.text)}>
                  {t("Copy", "Копировать")}
                </Button>
                <Button
                  autoFocus
                  tone="primary"
                  busy={placing}
                  onClick={() => void replace(step.text)}
                >
                  {t("Replace", "Заменить")}
                </Button>
              </>
            )}
          </footer>
        </>
      )}
    </div>
  );
}
