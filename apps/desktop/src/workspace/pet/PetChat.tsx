import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type TurnFile } from "../api";
import { MESSAGE_LIMIT, fits } from "../attachments";
import type { Chat } from "../chat-state";
import { isHidden } from "../chat-summary";
import { PROTOCOL_FILE, RESULTS_FILE, visibleProse } from "../code-agent";
import type { ChatStore } from "../chat-store";
import { Failure, type Models } from "../contracts";
import { useInteractions } from "../interactions";
import { Markdown } from "../Markdown";
import {
  petModel,
  petModelKey,
  petOffersScreen,
  savePetModel,
} from "../pet-settings";
import { usePreferences } from "../preferences-context";
import { PetModeSelect, type PetMode } from "./PetModeSelect";
import { useSavedTasks, type SavedTask } from "./saved-tasks";
import { ScreenPicker } from "../ScreenPicker";
import { mentionsScreen } from "../screen-words";
import { Button, Icon, IconButton, Spinner, useFeedback } from "../ui";
import { useDictation } from "../use-dictation";

export function PetChat({
  store,
  chat,
  open,
  name,
  shooting,
  onShooting,
  explain,
  mode,
  onMode,
  onTask,
  onSaved,
  onTeach,
  onTalk,
}: {
  store: ChatStore;
  chat: Chat;
  open: boolean;
  name: string;
  shooting: boolean;
  onShooting: (value: boolean) => void;
  explain: (error: unknown) => string;
  mode: PetMode;
  onMode: (mode: PetMode) => void;
  onTask: (message: string, files: readonly TurnFile[]) => void;
  onSaved: (task: SavedTask) => void;
  onTeach: () => void;
  onTalk: () => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const { settings } = useInteractions();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<readonly TurnFile[]>([]);
  const [asking, setAsking] = useState(false);
  const [models, setModels] = useState<Models | null>(null);
  const [model, setModel] = useState(petModel);
  const saved = useSavedTasks();
  const hands = mode !== "talk";
  const input = useRef<HTMLTextAreaElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const near = useRef(true);
  const last = chat.messages.at(-1);
  const shown = chat.messages.filter(
    (message) =>
      !isHidden(message) &&
      !(
        message.role === "assistant" &&
        message.status === "done" &&
        message.text &&
        !visibleProse(message.text)
      ),
  );
  const active = chat.active !== null;
  const long = text.trim().length > MESSAGE_LIMIT;

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => input.current?.focus(), 60);
    if (!models) void api.models().then(setModels, () => {});
    return () => clearTimeout(timer);
  }, [open, models]);
  useEffect(() => {
    const follow = (event: StorageEvent) => {
      if (event.key === petModelKey) setModel(petModel());
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, []);
  useLayoutEffect(() => {
    const box = feed.current;
    if (box && near.current) box.scrollTop = box.scrollHeight;
  }, [chat.messages, open]);
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 120)}px`;
  }, [text]);

  const dictation = useDictation({
    onText: (heard) =>
      setText((now) => (now.trim() ? `${now.trimEnd()} ${heard}` : heard)),
    onError: (reason) =>
      notify(
        reason === "denied"
          ? t(
              "Microphone access is off. Allow it in Windows settings.",
              "Нет доступа к микрофону. Разрешите его в настройках Windows.",
            )
          : t("The microphone did not start.", "Микрофон не включился."),
        { tone: "error" },
      ),
  });
  const recording = dictation.state === "recording";
  const canSend = !active && !long && Boolean(text.trim() || files.length);

  function send(attached: readonly TurnFile[]) {
    near.current = true;
    const message =
      text.trim() ||
      t("What do you see in the picture?", "Что ты видишь на снимке?");
    if (hands) {
      onTask(message, attached);
      setText("");
      setFiles([]);
      return;
    }
    const sent = store.send(chat.key, {
      message,
      model: model === "auto" ? (models?.auto ?? "auto") : model,
      files: attached,
    });
    if (!sent) return;
    setText("");
    setFiles([]);
  }
  function submit() {
    if (!canSend) return;
    if (!hands && !files.length && petOffersScreen() && mentionsScreen(text))
      setAsking(true);
    else send(files);
  }
  const attach = (file: TurnFile) => {
    const next = [...files, file];
    if (fits(next))
      notify(
        t(
          "Remove one of the pictures: together they are too large.",
          "Уберите один из снимков: вместе они слишком большие.",
        ),
        { tone: "error" },
      );
    else setFiles(next);
  };
  return (
    <>
      <div
        ref={feed}
        className="gx-pet-feed"
        onScroll={({ currentTarget: box }) => {
          near.current =
            box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
      >
        {!chat.messages.length && (
          <div className="gx-pet-hello">
            <p>
              {mode === "do"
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
                      `I am ${name}. Ask me anything or show me a window.`,
                      `Я ${name}. Спросите о чём угодно или покажите окно.`,
                    )}
            </p>
            {hands ? (
              <ul className="gx-pet-saved">
                {saved.slice(0, 5).map((task) => (
                  <li key={task.id}>
                    <button type="button" onClick={() => onSaved(task)}>
                      <Icon name={task.mode === "show" ? "target" : "cursor"} />
                      <span>{task.name}</span>
                    </button>
                  </li>
                ))}
                <li>
                  <button type="button" onClick={onTeach}>
                    <Icon name="record" />
                    <span>{t("Teach by showing", "Научить показом")}</span>
                  </button>
                </li>
              </ul>
            ) : (
              <Button icon="computer" onClick={() => onShooting(true)}>
                {t("Show the screen", "Показать экран")}
              </Button>
            )}
          </div>
        )}
        {shown.map((message) =>
          message.role === "user" ? (
            <div key={message.key} className="gx-pet-ask">
              {message.files
                .filter(
                  ({ name }) => name !== PROTOCOL_FILE && name !== RESULTS_FILE,
                )
                .map((file, index) => (
                  <small key={index}>
                    <Icon name="image" />
                    {file.name}
                  </small>
                ))}
              <p>{message.text}</p>
            </div>
          ) : (
            <div key={message.key} className="gx-pet-reply">
              {message.text ? (
                <Markdown
                  source={visibleProse(message.text)}
                  live={message.status === "streaming"}
                />
              ) : (
                (message.status === "waiting" ||
                  message.status === "streaming") && (
                  <p className="gx-pet-dots" role="status">
                    <span className="gx-hidden">{t("Thinking", "Думаю")}</span>
                    <i />
                    <i />
                    <i />
                  </p>
                )
              )}
              {message.error && (
                <div className="gx-pet-error" role="alert">
                  <p>
                    {explain(
                      new Failure(
                        message.error.code,
                        message.error.detail ?? undefined,
                      ),
                    )}
                  </p>
                  {message === last && (
                    <Button onClick={() => store.retry(chat.key)}>
                      {t("Try again", "Повторить")}
                    </Button>
                  )}
                </div>
              )}
            </div>
          ),
        )}
      </div>
      <form
        className="gx-pet-composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {files.length > 0 && (
          <ul className="gx-attachments">
            {files.map((file, index) => (
              <li key={index}>
                <img
                  src={`data:${file.mime_type};base64,${file.data}`}
                  alt=""
                />
                <span title={file.name}>{file.name}</span>
                <button
                  type="button"
                  aria-label={t(`Remove ${file.name}`, `Убрать ${file.name}`)}
                  onClick={() =>
                    setFiles(files.filter((item) => item !== file))
                  }
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={input}
          rows={1}
          value={text}
          aria-label={t("Message", "Сообщение")}
          aria-invalid={long || undefined}
          placeholder={
            recording
              ? t("Listening", "Слушаю")
              : hands
                ? mode === "do"
                  ? t("What should I do?", "Что сделать?")
                  : t("What should I show?", "Что показать?")
                : t("Ask anything", "Спросите")
          }
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <div>
          <IconButton
            icon="computer"
            label={t("Show the screen", "Показать экран")}
            onClick={() => onShooting(true)}
          />
          <PetModeSelect mode={mode} onMode={onMode} />
          <select
            className="gx-select"
            aria-label={t("Model", "Модель")}
            value={model}
            onChange={(event) => {
              savePetModel(event.target.value);
              setModel(event.target.value);
            }}
          >
            <option value="auto">{t("Auto", "Авто")}</option>
            {models?.items
              .filter(({ id }) => id !== models.auto)
              .map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            {model !== "auto" &&
              !models?.items.some(({ id }) => id === model) && (
                <option value={model}>{model}</option>
              )}
          </select>
          {long && (
            <small className="gx-field-error">
              {text.trim().length} / {MESSAGE_LIMIT}
            </small>
          )}
          <span />
          {settings.dictationEnabled && dictation.available && (
            <IconButton
              icon={recording ? "stop" : "mic"}
              label={
                recording
                  ? t("Finish dictation", "Закончить диктовку")
                  : t("Dictate", "Диктовать")
              }
              disabled={dictation.state === "working"}
              onClick={() =>
                recording ? dictation.finish() : dictation.start()
              }
            />
          )}
          {dictation.state === "working" && <Spinner />}
          {active ? (
            <button
              type="button"
              className="gx-pet-send"
              aria-label={t("Stop", "Остановить")}
              disabled={chat.stopping}
              onClick={() => void store.stop(chat.key)}
            >
              <Icon name="stop" />
            </button>
          ) : !text.trim() && !files.length ? (
            <button
              type="button"
              className="gx-pet-send"
              aria-label={t("Talk", "Поговорить")}
              onClick={onTalk}
            >
              <Icon name="voice" />
            </button>
          ) : (
            <button
              type="submit"
              className="gx-pet-send"
              aria-label={t("Send", "Отправить")}
              disabled={!canSend}
            >
              <Icon name="send" />
            </button>
          )}
        </div>
      </form>
      {(shooting || asking) && (
        <ScreenPicker
          onSave={(file) => (asking ? send([file]) : attach(file))}
          onSkip={asking ? () => send([]) : undefined}
          onClose={() => {
            setAsking(false);
            onShooting(false);
          }}
        />
      )}
    </>
  );
}
