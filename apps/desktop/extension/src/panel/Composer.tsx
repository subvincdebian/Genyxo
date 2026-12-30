import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import type { TurnFile } from "../../../src/workspace/api";
import {
  fits,
  MESSAGE_LIMIT,
  readAttachment,
  textFile,
  type AttachmentError,
} from "../../../src/workspace/attachments";
import { DictationBar } from "../../../src/workspace/DictationBar";
import { useMicrophoneProblem } from "../../../src/workspace/microphone-problem";
import { ModelMenu, type ModelChoice } from "../../../src/workspace/ModelMenu";
import { useSignal } from "../../../src/workspace/signals";
import { usePreferences } from "../../../src/workspace/preferences-context";
import { isSendShortcut } from "../../../src/p02/preferences";
import {
  Icon,
  IconButton,
  Menu,
  Popover,
  Spinner,
  Switch,
  useFeedback,
} from "../../../src/workspace/ui";
import { useDictation } from "../../../src/workspace/use-dictation";
import type { FrontTab } from "../state";
import { changeSettings, leave, share, useSettings } from "./desk";

export type ComposerHandle = Readonly<{
  focus: () => void;
  dictate: () => void;
}>;

export const siteIcon = (url: string) =>
  `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`;

export function Composer({
  ref,
  ready,
  running,
  stopping,
  page,
  withPage,
  tabs,
  onPage,
  onSend,
  onStop,
  onMicrophone,
  choice,
}: {
  ref: Ref<ComposerHandle>;
  ready: boolean;
  running: boolean;
  stopping: boolean;
  page: FrontTab | null;
  withPage: boolean;
  tabs: readonly FrontTab[];
  onPage: (on: boolean) => void;
  onSend: (text: string, files: readonly TurnFile[]) => Promise<boolean>;
  onStop: () => void;
  onMicrophone: () => void;
  choice: ModelChoice & Readonly<{ onConnect: () => void }>;
}) {
  const { t, sendKey } = usePreferences();
  const { notify } = useFeedback();
  const explain = useMicrophoneProblem();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<readonly TurnFile[]>([]);
  const [reading, setReading] = useState(0);
  const [sending, setSending] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const kept = useRef(files);

  const dictation = useDictation({
    onText: (words) => {
      setText((now) => (now.trim() ? `${now.trimEnd()} ${words}` : words));
      area.current?.focus();
    },
    onError: (reason) =>
      reason === "denied"
        ? notify(
            t(
              "The browser asks for the microphone once, in its own tab.",
              "Браузер спросит о микрофоне один раз, в отдельной вкладке.",
            ),
            {
              tone: "error",
              action: { label: t("Allow", "Разрешить"), run: onMicrophone },
            },
          )
        : notify(explain(reason), { tone: "error" }),
  });
  const dictating = dictation.state !== "idle";
  useSignal("fill", (words) => {
    setText((now) => (now.trim() ? `${now.trimEnd()}\n${words}` : words));
    area.current?.focus();
  });

  useImperativeHandle(ref, () => ({
    focus: () => area.current?.focus(),
    dictate: () =>
      dictation.state === "recording" ? dictation.finish() : dictation.start(),
  }));
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    element.style.height = "0";
    element.style.height = `${element.scrollHeight}px`;
  }, [text]);

  const keep = (next: readonly TurnFile[]) => {
    kept.current = next;
    setFiles(next);
  };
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
    const next = [...kept.current, file];
    const error = fits(next);
    if (error) notify(problem(error, file.name), { tone: "error" });
    else keep(next);
  }
  async function addFiles(source: readonly File[]) {
    setReading((count) => count + source.length);
    for (const file of source) {
      const read = await readAttachment(file).catch(
        () => "unsupported" as const,
      );
      if (typeof read === "string")
        notify(problem(read, file.name), { tone: "error" });
      else attach(read);
      setReading((count) => count - 1);
    }
  }

  const words = text.trim();
  const tooLong = words.length > MESSAGE_LIMIT;
  const able =
    ready && !running && !sending && !reading && Boolean(words) && !tooLong;
  async function submit() {
    if (!able) return;
    const before = { text, files };
    setSending(true);
    setText("");
    keep([]);
    const sent = await onSend(words, before.files).catch(() => false);
    setSending(false);
    if (sent) return;
    setText(before.text);
    keep(before.files);
  }

  const busy = running || sending;
  const placeholder = t("Ask or give a task", "Спросите или дайте задачу");
  const label = busy ? t("Stop", "Остановить") : t("Send", "Отправить");
  return (
    <div
      className="gx-composer"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        void addFiles([...event.dataTransfer.files]);
      }}
    >
      {page?.usable && (
        <div className="gp-page">
          {withPage ? (
            <span className="gp-chip" title={page.url}>
              <img src={siteIcon(page.url)} alt="" />
              <span>{page.title || page.url}</span>
              <button
                type="button"
                aria-label={t("Without this page", "Без этой страницы")}
                title={t("Without this page", "Без этой страницы")}
                onClick={() => onPage(false)}
              >
                <Icon name="close" />
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="gp-chip is-off"
              onClick={() => onPage(true)}
            >
              <Icon name="plus" />
              <span>{t("This page", "Эта страница")}</span>
            </button>
          )}
        </div>
      )}
      {(files.length > 0 || reading > 0) && (
        <ul className="gx-attachments">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`}>
              {file.mime_type.startsWith("image/") ? (
                <img
                  src={`data:${file.mime_type};base64,${file.data}`}
                  alt=""
                />
              ) : (
                <Icon name="file" />
              )}
              <span title={file.name}>{file.name}</span>
              <button
                type="button"
                aria-label={t(`Remove ${file.name}`, `Убрать ${file.name}`)}
                onClick={() => keep(files.filter((item) => item !== file))}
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
        autoFocus
        rows={1}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (!isSendShortcut({ ...keysOf(event) }, sendKey)) return;
          event.preventDefault();
          void submit();
        }}
        onPaste={(event) => {
          const pasted = [...event.clipboardData.files];
          const long = event.clipboardData.getData("text/plain");
          if (!pasted.length && long.length <= MESSAGE_LIMIT) return;
          event.preventDefault();
          if (pasted.length) void addFiles(pasted);
          else
            attach(
              textFile(t("Pasted text.txt", "Вставленный текст.txt"), long),
            );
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
            void addFiles([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
        <IconButton
          icon="plus"
          className="gx-plus"
          label={t("Add files", "Добавить файлы")}
          onClick={() => picker.current?.click()}
        />
        <ModePicker />
        <TabsPicker tabs={tabs} />
        <span className="gx-grow" />
        {words.length > MESSAGE_LIMIT * 0.8 && (
          <span className={tooLong ? "gx-count is-over" : "gx-count"}>
            {words.length} / {MESSAGE_LIMIT}
          </span>
        )}
        <ModelMenu {...choice} />
        {dictation.available && (
          <IconButton
            icon="mic"
            label={t("Dictate", "Диктовать")}
            disabled={!ready}
            onClick={dictation.start}
          />
        )}
        <button
          type="button"
          className="gx-send"
          data-action={busy ? "stop" : "send"}
          aria-label={label}
          title={label}
          disabled={busy ? stopping || sending : !able}
          onClick={() => (busy ? onStop() : void submit())}
        >
          <Icon name="send" />
          <Icon name="voice" />
          <i />
        </button>
      </div>
    </div>
  );
}

const keysOf = (event: React.KeyboardEvent) => ({
  key: event.key,
  ctrlKey: event.ctrlKey,
  metaKey: event.metaKey,
  shiftKey: event.shiftKey,
  altKey: event.altKey,
  isComposing: event.nativeEvent.isComposing,
});

function ModePicker() {
  const { t } = usePreferences();
  const { mode } = useSettings();
  const names = {
    ask: t("Ask", "Спрашивать"),
    auto: t("Auto", "Авто"),
  } as const;
  const label = t(`Mode: ${names[mode]}`, `Режим: ${names[mode]}`);
  return (
    <Menu
      className="gx-picker gp-mode"
      label={label}
      trigger={
        <>
          <Icon name={mode === "ask" ? "shield" : "bolt"} />
          <span>{names[mode]}</span>
        </>
      }
      items={[
        {
          icon: "shield",
          label: names.ask,
          hint: t(
            "Asks before the first action on each site",
            "Спросит перед первым действием на каждом сайте",
          ),
          checked: mode === "ask",
          onSelect: () => changeSettings({ mode: "ask" }),
        },
        {
          icon: "bolt",
          label: names.auto,
          hint: t(
            "Works by itself. Sending, paying and deleting still wait for you",
            "Работает сам. Отправка, оплата и удаление всё равно ждут вас",
          ),
          checked: mode === "auto",
          onSelect: () => changeSettings({ mode: "auto" }),
        },
      ]}
    />
  );
}

function TabsPicker({ tabs }: { tabs: readonly FrontTab[] }) {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const { everyTab } = useSettings();
  const shared = tabs.filter((tab) => tab.shared).length;
  const label = t("Tabs Genyxo can see", "Вкладки, которые видит Genyxo");
  return (
    <Popover
      className="gx-picker gp-tabs"
      popupClassName="gp-tabs-menu"
      role="dialog"
      label={label}
      trigger={
        <>
          <Icon name="window" />
          {shared > 0 && <span>{shared}</span>}
        </>
      }
    >
      {() => (
        <>
          <p className="gx-popover-note">{label}</p>
          <ul>
            {tabs.map((tab) => (
              <li key={tab.id}>
                <button
                  type="button"
                  data-item
                  role="checkbox"
                  aria-checked={tab.shared}
                  className="gx-item"
                  disabled={everyTab}
                  onClick={() =>
                    void (tab.shared ? leave : share)(tab.id).catch(report)
                  }
                >
                  <img src={siteIcon(tab.url)} alt="" />
                  <span className="gx-item-label">{tab.title || tab.url}</span>
                  {tab.shared && <Icon name="check" />}
                </button>
              </li>
            ))}
          </ul>
          <div className="gp-every">
            <div>
              <span>{t("All tabs", "Все вкладки")}</span>
              <small>
                {t(
                  "Their titles and addresses go to the model with each task",
                  "Их названия и адреса уходят модели с каждой задачей",
                )}
              </small>
            </div>
            <Switch
              label={t("All tabs", "Все вкладки")}
              checked={everyTab}
              onChange={(on) => changeSettings({ everyTab: on })}
            />
          </div>
        </>
      )}
    </Popover>
  );
}
