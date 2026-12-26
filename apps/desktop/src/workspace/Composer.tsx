import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { isSendShortcut } from "../p02/preferences";
import type { TurnFile } from "./api";
import { useWorkspace } from "./app-context";
import {
  fits,
  MESSAGE_LIMIT,
  readAttachment,
  textFile,
  type AttachmentError,
} from "./attachments";
import { emptyDraft, type Draft } from "./chat-store";
import {
  ComposerMenu,
  type MenuHandle,
  type QuickAction,
} from "./ComposerMenu";
import { usePreferences } from "./preferences-context";
import { chooseDocuments } from "./project-documents";
import { dictateKey } from "./shortcuts";
import { Sketch } from "./Sketch";
import { readTrigger, type Trigger } from "./trigger";
import { useSignal } from "./signals";
import {
  Icon,
  IconButton,
  Popover,
  Spinner,
  useFeedback,
  type IconName,
} from "./ui";
import { DictationBar } from "./DictationBar";
import { useDictation } from "./use-dictation";
import { savedVoice, VoiceCall } from "./voice-call";
import { VoicePanel, VoicePicker } from "./VoiceChat";

export type ComposerHandle = Readonly<{
  focus: () => void;
  fill: (text: string) => void;
  restore: (draft: Pick<Draft, "text" | "files" | "skill">) => void;
  addFiles: (files: Iterable<File>) => void;
}>;

export function ModelPicker() {
  const { t } = usePreferences();
  const { models, model, setModel } = useWorkspace();
  const [query, setQuery] = useState("");
  const auto = models?.auto ?? "auto";
  const label =
    model === auto
      ? t("Auto", "Авто")
      : (models?.items.find((item) => item.id === model)?.label ?? model);
  const found =
    models?.items.filter((item) =>
      item.label.toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? [];
  return (
    <Popover
      className="gx-picker"
      popupClassName="gx-models"
      label={t(`Model: ${label}`, `Модель: ${label}`)}
      disabled={!models}
      trigger={
        <>
          <span>{label}</span>
          <Icon name="down" />
        </>
      }
    >
      {(close) => {
        const choose = (id: string) => {
          setModel(id);
          setQuery("");
          close();
        };
        return (
          <>
            {(models?.items.length ?? 0) > 8 && (
              <input
                className="gx-popover-search"
                data-autofocus
                value={query}
                placeholder={t("Find a model", "Найти модель")}
                aria-label={t("Find a model", "Найти модель")}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && found[0]) choose(found[0].id);
                }}
              />
            )}
            <div className="gx-popover-list">
              {!query && (
                <button
                  type="button"
                  data-item
                  role="menuitemradio"
                  aria-checked={model === auto}
                  className="gx-item"
                  onClick={() => choose(auto)}
                >
                  <span className="gx-item-label">
                    {t("Auto", "Авто")}
                    <small>
                      {t(
                        "Genyxo picks a model for each request",
                        "Genyxo подбирает модель под запрос",
                      )}
                    </small>
                  </span>
                  {model === auto && <Icon name="check" />}
                </button>
              )}
              {found.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-item
                  role="menuitemradio"
                  aria-checked={model === item.id}
                  className="gx-item"
                  onClick={() => choose(item.id)}
                >
                  <span className="gx-item-label">{item.label}</span>
                  {model === item.id ? (
                    <Icon name="check" />
                  ) : (
                    <span
                      className="gx-cost"
                      title={t("Credits per request", "Кредитов за запрос")}
                    >
                      {item.creditCost || t("free", "бесплатно")}
                    </span>
                  )}
                </button>
              ))}
              {!found.length && query && (
                <p className="gx-popover-empty">
                  {t("Nothing found", "Ничего не найдено")}
                </p>
              )}
            </div>
          </>
        );
      }}
    </Popover>
  );
}

const FOLDER_FILES = 20;

export function Chip({
  icon,
  title,
  children,
  onRemove,
}: {
  icon: IconName;
  title?: string;
  children: ReactNode;
  onRemove: () => void;
}) {
  const { t } = usePreferences();
  return (
    <button
      type="button"
      className="gx-mode"
      title={title ?? t("Turn off", "Выключить")}
      onClick={onRemove}
    >
      <Icon name={icon} />
      {children}
      <Icon name="close" />
    </button>
  );
}

export function Composer({
  ref,
  chatKey,
  draft: initial = emptyDraft,
  placeholder,
  running,
  stopping = false,
  blocked = false,
  modes = true,
  actions = [],
  loadFiles,
  waiting,
  limit = MESSAGE_LIMIT,
  leading,
  onDraft,
  onSend,
  onStop,
}: {
  ref?: Ref<ComposerHandle>;
  chatKey: string;
  draft?: Draft;
  placeholder: string;
  running: boolean;
  stopping?: boolean;
  blocked?: boolean;
  modes?: boolean;
  actions?: readonly QuickAction[];
  loadFiles?: () => Promise<readonly string[]>;
  waiting?: () => boolean;
  limit?: number;
  leading?: ReactNode;
  onDraft?: (draft: Draft) => void;
  onSend: (draft: Draft) => boolean;
  onStop: () => void;
}) {
  const { t, sendKey, explain } = usePreferences();
  const { chats } = useWorkspace();
  const { notify } = useFeedback();
  const [draft, setDraft] = useState(initial);
  const [reading, setReading] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const menu = useRef<MenuHandle>(null);
  const caret = useRef(0);
  const dismissed = useRef<number | null>(null);
  const [quick, setQuick] = useState<Trigger | null>(null);
  const [sketching, setSketching] = useState(false);
  const [voice, setVoice] = useState<"pick" | "change" | null>(null);
  const [call, setCall] = useState<VoiceCall | null>(null);
  const latest = useRef(draft);

  function edit(change: (draft: Draft) => Draft) {
    const next = change(latest.current);
    latest.current = next;
    setDraft(next);
    onDraft?.(next);
  }

  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    element.style.height = "0";
    element.style.height = `${element.scrollHeight}px`;
  }, [draft.text]);

  useEffect(() => {
    area.current?.focus({ preventScroll: true });
  }, []);

  const problem = (error: AttachmentError, name: string) =>
    error === "large"
      ? t(
          `“${name}” does not fit: attachments can total up to 1.4 MB.`,
          `«${name}» не помещается: все вложения вместе до 1,4 МБ.`,
        )
      : error === "count"
        ? t("Up to 20 files per message.", "До 20 файлов в одном сообщении.")
        : t(
            `“${name}” cannot be read. Use text, code, PDF, DOCX, XLSX or an image.`,
            `«${name}» не читается. Подойдут текст, код, PDF, DOCX, XLSX и изображения.`,
          );

  function attach(file: TurnFile) {
    const files = [...latest.current.files, file];
    const error = fits(files);
    if (error) notify(problem(error, file.name), { tone: "error" });
    else edit((current) => ({ ...current, files }));
  }

  async function addFiles(source: Iterable<File>) {
    const files = [...source];
    setReading((value) => value + files.length);
    for (const file of files) {
      const result = await readAttachment(file).catch(
        () => "unsupported" as const,
      );
      if (typeof result === "string")
        notify(problem(result, file.name), { tone: "error" });
      else attach(result);
      setReading((value) => value - 1);
    }
  }

  async function addFolder(source: FileList | null) {
    const found = [...(source ?? [])].map((file) => ({
      path: file.webkitRelativePath || file.name,
      file,
    }));
    if (!found.length) return;
    const chosen = chooseDocuments(
      found,
      FOLDER_FILES - latest.current.files.length,
    );
    if (chosen.length < found.length)
      notify(
        t(
          `Attached ${chosen.length} of ${found.length}: only text documents, up to ${FOLDER_FILES}.`,
          `Приложено ${chosen.length} из ${found.length}: только текстовые документы, до ${FOLDER_FILES}.`,
        ),
        { tone: chosen.length ? "info" : "error" },
      );
    await addFiles(
      chosen.map(
        ({ path, file }) =>
          new File([file], path.replaceAll("/", " › ").slice(-200), {
            type: file.type,
          }),
      ),
    );
  }

  function replace(trigger: Trigger, value: string) {
    const { text } = latest.current;
    const plus = trigger.kind === "+";
    if (plus && !value) return;
    const from = plus ? Math.min(caret.current, text.length) : trigger.at;
    const to = plus ? from : trigger.at + 1 + trigger.query.length;
    const before = text.slice(0, from);
    const inserted = value
      ? `${before && !/\s$/.test(before) ? " " : ""}${value} `
      : "";
    edit((current) => ({
      ...current,
      text: before + inserted + text.slice(to).replace(/^ /, ""),
    }));
    const at = before.length + inserted.length;
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(at, at);
    });
  }

  const microphoneProblem = (reason: unknown) =>
    reason === "denied"
      ? t(
          "Microphone access is off. Allow it in Windows settings.",
          "Нет доступа к микрофону. Разрешите его в настройках Windows.",
        )
      : reason === "silent"
        ? t(
            "The microphone recorded silence. Choose another one or check that it is not muted.",
            "Микрофон записал тишину. Выберите другой или проверьте, не выключен ли звук на нём.",
          )
        : reason === "no-microphone"
          ? t("No microphone found.", "Микрофон не найден.")
          : reason === "in-use"
            ? t(
                "The microphone did not start. Another app may be using it.",
                "Микрофон не включился. Возможно, его занимает другая программа.",
              )
            : reason === "empty"
              ? t(
                  "No speech was recognized. Try again closer to the microphone.",
                  "Речь не распознана. Попробуйте ещё раз, ближе к микрофону.",
                )
              : explain(reason);

  const dictation = useDictation({
    onText: (spoken) => {
      edit((current) => ({
        ...current,
        text: current.text.trim()
          ? `${current.text.trimEnd()} ${spoken}`
          : spoken,
      }));
      area.current?.focus();
    },
    onError: (reason) => notify(microphoneProblem(reason), { tone: "error" }),
  });

  const dictating = dictation.state !== "idle";
  const dictated = useRef(false);
  useEffect(() => {
    if (dictated.current && !dictating) area.current?.focus();
    dictated.current = dictating;
  }, [dictating]);

  const talk = useRef({ onSend, waiting });
  useEffect(() => {
    talk.current = { onSend, waiting };
  });
  useEffect(() => () => call?.end(), [call]);

  function startCall() {
    const next = new VoiceCall({
      chats,
      key: chatKey,
      say: (text) =>
        talk.current.onSend({
          ...emptyDraft,
          text,
          mode: latest.current.mode,
        }),
      waiting: () => talk.current.waiting?.() ?? false,
      ask: t(
        "I need your confirmation. Press the button on the screen.",
        "Нужно ваше подтверждение. Нажмите кнопку на экране.",
      ),
      fail: ({ kind, error }) =>
        notify(
          kind === "microphone"
            ? microphoneProblem(error)
            : kind === "voice"
              ? `${t("The voice is unavailable, replies stay as text.", "Озвучка недоступна, ответы останутся текстом.")} ${explain(error)}`
              : explain(error),
          { tone: "error" },
        ),
    });
    next.subscribe(() => {
      if (next.over) setCall((now) => (now === next ? null : now));
    });
    setCall(next);
    void next.start();
  }

  useImperativeHandle(ref, () => ({
    focus: () => area.current?.focus(),
    fill: (text) => {
      edit((current) => ({ ...current, text }));
      area.current?.focus();
    },
    restore: ({ text, files, skill }) => {
      edit((current) => ({ ...current, text, files, skill }));
      area.current?.focus();
    },
    addFiles: (files) => void addFiles(files),
  }));

  const claimFiles = useSignal("attach", () => picker.current?.click());
  const claimVoice = useSignal("dictate", () => {
    if (call || !dictation.available) return;
    if (dictation.state === "recording") dictation.finish();
    else dictation.start();
  });
  const claimText = useSignal("fill", (text) => {
    edit((current) => ({ ...current, text }));
    if (text) area.current?.focus();
  });

  const tooLong = draft.text.trim().length > limit;
  const ready =
    (draft.text.trim().length > 0 || draft.files.length > 0) &&
    !tooLong &&
    !reading &&
    !blocked;

  function send() {
    if (!ready || running) return;
    const sent = onSend({
      ...latest.current,
      text:
        latest.current.text.trim() ||
        t("Look at the attached files.", "Посмотри вложенные файлы."),
    });
    if (sent) edit((current) => ({ ...emptyDraft, mode: current.mode }));
  }

  const mode = (id: "search" | "research") => () =>
    edit((current) => ({ ...current, mode: current.mode === id ? null : id }));
  const options: readonly QuickAction[] = [
    {
      id: "files",
      icon: "attach",
      label: t("Files and photos", "Файлы и фото"),
      onSelect: () => picker.current?.click(),
    },
    {
      id: "folder",
      icon: "folder",
      label: t("Folder", "Папка"),
      hint: t("Text documents from it", "Текстовые документы из неё"),
      onSelect: () => folder.current?.click(),
    },
    {
      id: "sketch",
      icon: "brush",
      label: t("Sketch", "Рисунок"),
      onSelect: () => setSketching(true),
    },
    ...actions,
    ...(modes
      ? ([
          {
            id: "search",
            icon: "globe",
            label: t("Web search", "Поиск в интернете"),
            checked: draft.mode === "search",
            onSelect: mode("search"),
          },
          {
            id: "research",
            icon: "search",
            label: t("Deep research", "Глубокое исследование"),
            checked: draft.mode === "research",
            onSelect: mode("research"),
          },
        ] satisfies QuickAction[])
      : []),
  ];
  const look = (element: HTMLTextAreaElement) => {
    caret.current = element.selectionStart;
    const found = readTrigger(element.value, element.selectionStart);
    if (!found) dismissed.current = null;
    setQuick(found && found.at !== dismissed.current ? found : null);
  };
  const filled = draft.text.trim() !== "" || draft.files.length > 0 || reading > 0;
  const action = running
    ? "stop"
    : filled || call || !dictation.available
      ? "send"
      : "voice";
  const actionName = {
    stop: t("Stop", "Остановить"),
    send: t("Send", "Отправить"),
    voice: t("Voice chat", "Голосовой чат"),
  }[action];

  return (
    <div className="gx-composer">
      {quick && (
        <ComposerMenu
          ref={menu}
          trigger={quick}
          actions={options.map((item) => ({
            ...item,
            onSelect: () => {
              replace(quick, "");
              item.onSelect();
            },
          }))}
          loadFiles={loadFiles}
          freshChat={!chats.get(chatKey)?.conversationId}
          onQuery={(query) => setQuick({ ...quick, query })}
          onInsert={(value) => replace(quick, value)}
          onAttach={(file) => {
            replace(quick, "");
            attach(file);
          }}
          onSkill={(skill) => {
            replace(quick, "");
            edit((current) => ({ ...current, skill }));
          }}
          onClose={() => {
            dismissed.current = quick.kind === "+" ? null : quick.at;
            if (quick.kind === "+") area.current?.focus();
            setQuick(null);
          }}
        />
      )}
      {call && (
        <VoicePanel
          call={call}
          onVoice={() => {
            call.interrupt();
            call.mute(true);
            setVoice("change");
          }}
          onEnd={() => {
            call.end();
            area.current?.focus();
          }}
        />
      )}
      {(draft.files.length > 0 || reading > 0) && (
        <ul className="gx-attachments">
          {draft.files.map((file, index) => (
            <li key={`${file.name}-${index}`}>
              {file.mime_type.startsWith("image/") ? (
                <img src={`data:${file.mime_type};base64,${file.data}`} alt="" />
              ) : (
                <Icon name="file" />
              )}
              <span title={file.name}>{file.name}</span>
              <button
                type="button"
                aria-label={t(`Remove ${file.name}`, `Убрать ${file.name}`)}
                onClick={() =>
                  edit((current) => ({
                    ...current,
                    files: current.files.filter((item) => item !== file),
                  }))
                }
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
          {reading > 0 && (
            <li>
              <Spinner />
              <span>{t("Reading", "Читаю")}</span>
            </li>
          )}
        </ul>
      )}
      <textarea
        ref={area}
        rows={1}
        value={draft.text}
        placeholder={placeholder}
        aria-label={placeholder}
        onFocus={() => {
          claimFiles();
          claimText();
          claimVoice();
        }}
        onChange={(event) => {
          const { value } = event.target;
          edit((current) => ({ ...current, text: value }));
          look(event.target);
        }}
        onSelect={(event) => look(event.currentTarget)}
        onKeyDown={(event) => {
          if (quick && menu.current?.press(event)) return;
          if (
            isSendShortcut(
              {
                key: event.key,
                ctrlKey: event.ctrlKey,
                metaKey: event.metaKey,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                isComposing: event.nativeEvent.isComposing,
              },
              sendKey,
            )
          ) {
            event.preventDefault();
            send();
          }
        }}
        onPaste={(event) => {
          const files = [...event.clipboardData.files];
          if (files.length) {
            event.preventDefault();
            void addFiles(files);
            return;
          }
          const pasted = event.clipboardData.getData("text/plain");
          if (
            pasted.length > limit ||
            (pasted.includes("\n") && /<[a-z!/][^>]*>/i.test(pasted))
          ) {
            event.preventDefault();
            attach(textFile(t("Pasted text.txt", "Вставленный текст.txt"), pasted));
          }
        }}
      />
      {dictating && <DictationBar dictation={dictation} />}
      <div className="gx-composer-bar" hidden={dictating}>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            void addFiles(event.target.files ?? []);
            event.target.value = "";
          }}
        />
        <input
          ref={(element) => {
            folder.current = element;
            if (element) element.webkitdirectory = true;
          }}
          type="file"
          hidden
          onChange={(event) => {
            const input = event.currentTarget;
            void addFolder(input.files).finally(() => (input.value = ""));
          }}
        />
        <IconButton
          icon="plus"
          className="gx-plus"
          data-composer-menu
          aria-expanded={quick?.kind === "+"}
          aria-haspopup="listbox"
          label={t("Add", "Добавить")}
          onClick={() => {
            caret.current =
              area.current?.selectionStart ?? latest.current.text.length;
            setQuick(
              quick?.kind === "+" ? null : { kind: "+", at: 0, query: "" },
            );
          }}
        />
        {leading}
        {draft.mode && (
          <Chip
            icon={draft.mode === "search" ? "globe" : "search"}
            onRemove={() => edit((current) => ({ ...current, mode: null }))}
          >
            {draft.mode === "search"
              ? t("Search", "Поиск")
              : t("Research", "Исследование")}
          </Chip>
        )}
        {draft.skill && (
          <Chip
            icon="spark"
            title={t("Remove skill", "Убрать навык")}
            onRemove={() => edit((current) => ({ ...current, skill: null }))}
          >
            {draft.skill.name}
          </Chip>
        )}
        <span className="gx-grow" />
        {draft.text.length > limit * 0.8 && (
          <span className={tooLong ? "gx-count is-over" : "gx-count"}>
            {draft.text.trim().length} / {limit}
          </span>
        )}
        <ModelPicker />
        {dictation.available && !call && (
          <IconButton
            icon="mic"
            label={t(
              `Dictate (${dictateKey})`,
              `Диктовать (${dictateKey})`,
            )}
            onClick={dictation.start}
          />
        )}
        <button
          type="button"
          className="gx-send"
          data-action={action}
          aria-label={actionName}
          title={
            action === "stop"
              ? t("Stop (Esc)", "Остановить (Esc)")
              : actionName
          }
          disabled={action === "stop" ? stopping : action === "send" && !ready}
          onClick={() => {
            if (action === "stop") onStop();
            else if (action === "send") send();
            else if (savedVoice()) startCall();
            else setVoice("pick");
          }}
        >
          <Icon name="send" />
          <Icon name="voice" />
          <i />
        </button>
      </div>
      {sketching && (
        <Sketch onSave={attach} onClose={() => setSketching(false)} />
      )}
      {voice && (
        <VoicePicker
          onPick={() => voice === "pick" && startCall()}
          onClose={() => {
            call?.mute(false);
            setVoice(null);
          }}
        />
      )}
    </div>
  );
}
