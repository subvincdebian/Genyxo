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
import { usePreferences } from "./preferences-context";
import { useSignal } from "./signals";
import {
  Icon,
  IconButton,
  Menu,
  Popover,
  Spinner,
  useFeedback,
  type MenuEntry,
} from "./ui";
import { useDictation } from "./use-dictation";

export type ComposerHandle = Readonly<{
  focus: () => void;
  fill: (text: string) => void;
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

export function Composer({
  ref,
  draft: initial = emptyDraft,
  placeholder,
  running,
  stopping = false,
  blocked = false,
  modes = true,
  limit = MESSAGE_LIMIT,
  leading,
  onDraft,
  onSend,
  onStop,
}: {
  ref?: Ref<ComposerHandle>;
  draft?: Draft;
  placeholder: string;
  running: boolean;
  stopping?: boolean;
  blocked?: boolean;
  modes?: boolean;
  limit?: number;
  leading?: ReactNode;
  onDraft?: (draft: Draft) => void;
  onSend: (draft: Draft) => boolean;
  onStop: () => void;
}) {
  const { t, sendKey, explain } = usePreferences();
  const { notify } = useFeedback();
  const [draft, setDraft] = useState(initial);
  const [reading, setReading] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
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
    onError: (reason) =>
      notify(
        reason === "denied"
          ? t(
              "Microphone access is off. Allow it in Windows settings.",
              "Нет доступа к микрофону. Разрешите его в настройках Windows.",
            )
          : reason === "empty"
            ? t("No speech was recognized.", "Речь не распознана.")
            : explain(reason),
        { tone: "error" },
      ),
  });

  useImperativeHandle(ref, () => ({
    focus: () => area.current?.focus(),
    fill: (text) => {
      edit((current) => ({ ...current, text }));
      area.current?.focus();
    },
    addFiles: (files) => void addFiles(files),
  }));

  const claimFiles = useSignal("attach", () => picker.current?.click());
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
  const options: MenuEntry[] = [
    {
      label: t("Add files or photos", "Файлы и фото"),
      icon: "attach",
      onSelect: () => picker.current?.click(),
    },
    ...(modes
      ? ([
          "-",
          {
            label: t("Web search", "Поиск в интернете"),
            icon: "globe",
            checked: draft.mode === "search",
            onSelect: mode("search"),
          },
          {
            label: t("Deep research", "Глубокое исследование"),
            icon: "search",
            checked: draft.mode === "research",
            onSelect: mode("research"),
          },
        ] satisfies MenuEntry[])
      : []),
  ];

  return (
    <div className="gx-composer" data-recording={dictation.state !== "idle"}>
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
        }}
        onChange={(event) => {
          const { value } = event.target;
          edit((current) => ({ ...current, text: value }));
        }}
        onKeyDown={(event) => {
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
      <div className="gx-composer-bar">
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
        <Menu
          className="gx-icon-button"
          label={t("Add", "Добавить")}
          trigger={<Icon name="plus" />}
          items={options}
        />
        {leading}
        {draft.mode && (
          <button
            type="button"
            className="gx-mode"
            title={t("Turn off", "Выключить")}
            onClick={() => edit((current) => ({ ...current, mode: null }))}
          >
            <Icon name={draft.mode === "search" ? "globe" : "search"} />
            {draft.mode === "search"
              ? t("Search", "Поиск")
              : t("Research", "Исследование")}
            <Icon name="close" />
          </button>
        )}
        {draft.skill && (
          <button
            type="button"
            className="gx-mode"
            title={t("Remove skill", "Убрать навык")}
            onClick={() => edit((current) => ({ ...current, skill: null }))}
          >
            <Icon name="spark" />
            {draft.skill.name}
            <Icon name="close" />
          </button>
        )}
        <span className="gx-grow" />
        {draft.text.length > limit * 0.8 && (
          <span className={tooLong ? "gx-count is-over" : "gx-count"}>
            {draft.text.trim().length} / {limit}
          </span>
        )}
        <ModelPicker />
        {dictation.available && (
          <IconButton
            icon={dictation.state === "recording" ? "check" : "mic"}
            className={dictation.state === "recording" ? "is-recording" : ""}
            label={
              dictation.state === "recording"
                ? t("Finish dictation", "Закончить диктовку")
                : t("Dictate", "Диктовать")
            }
            disabled={dictation.state === "working"}
            aria-busy={dictation.state === "working"}
            onClick={dictation.toggle}
          />
        )}
        {running ? (
          <button
            type="button"
            className="gx-send is-stop"
            aria-label={t("Stop", "Остановить")}
            title={t("Stop (Esc)", "Остановить (Esc)")}
            disabled={stopping}
            onClick={onStop}
          >
            <span />
          </button>
        ) : (
          <button
            type="button"
            className="gx-send"
            aria-label={t("Send", "Отправить")}
            title={t("Send", "Отправить")}
            disabled={!ready}
            onClick={send}
          >
            <Icon name="send" />
          </button>
        )}
      </div>
    </div>
  );
}
