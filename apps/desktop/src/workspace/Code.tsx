import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { buildHunks, type PatchHunk } from "../patch-review/diff";
import { useChat, useWorkspace } from "./app-context";
import { byName, filterGroup, includesText } from "./catalog-filters";
import type { Message } from "./chat-state";
import {
  applyEdit,
  label,
  matchEol,
  needsApproval,
  parseReply,
  PROTOCOL_FILE,
  RESULTS_FILE,
  visibleProse,
  type Action,
} from "./code-agent";
import {
  codeApi,
  CodeFailure,
  type CodeProject,
  type CodeStatus,
} from "./code-api";
import { codeStore } from "./code-instance";
import { savedProject, saveProject, setOpenedProject } from "./code-project";
import { stepKey, type Step } from "./code-store";
import { Composer, type ComposerHandle } from "./Composer";
import { Markdown } from "./Markdown";
import { pinFolder, usePinnedFolders } from "./local-marks";
import { usePreferences } from "./preferences-context";
import {
  Button,
  CopyButton,
  FilterMenu,
  Icon,
  IconButton,
  Loading,
  Menu,
  NoMatches,
  Problem,
  SearchButton,
  Card,
  Spinner,
  useFeedback,
  type IconName,
  type MenuEntry,
} from "./ui";
import { useSignal } from "./signals";
import { useRemote } from "./use-remote";


export function useExplain() {
  const { t } = usePreferences();
  return useCallback(
    (error: unknown) => {
      switch (error instanceof CodeFailure ? error.code : "failed") {
        case "denied":
          return t(
            "This path is closed: it is outside the project or may hold secrets.",
            "Этот путь закрыт: он вне проекта или может хранить секреты.",
          );
        case "missing":
          return t("The file or folder is gone.", "Файла или папки больше нет.");
        case "binary":
          return t("This is not a text file.", "Это не текстовый файл.");
        case "large":
          return t("The file is too large.", "Файл слишком большой.");
        case "changed":
          return t(
            "The file changed on disk in the meantime.",
            "Файл за это время изменился на диске.",
          );
        case "limit":
          return t(
            "Too many terminals are open. Close one and try again.",
            "Открыто слишком много терминалов. Закройте один и попробуйте снова.",
          );
        case "untrusted":
          return t(
            "Trust this folder first.",
            "Сначала подтвердите доверие к папке.",
          );
        case "elevated":
          return t(
            "Restart Genyxo without administrator rights.",
            "Перезапустите Genyxo без прав администратора.",
          );
        default:
          return t("The action failed.", "Не получилось выполнить действие.");
      }
    },
    [t],
  );
}

function Hunks({ hunks }: { hunks: readonly PatchHunk[] }) {
  return (
    <pre className="gx-diff" tabIndex={0}>
      {hunks.map((hunk, index) => (
        <span key={hunk.id} className="gx-hunk">
          {index > 0 && <i>⋯</i>}
          {hunk.lines.map((line, row) => (
            <span key={row} className={`is-${line.kind}`}>
              <b>{line.newLine ?? line.oldLine}</b>
              {line.text || " "}
            </span>
          ))}
        </span>
      ))}
    </pre>
  );
}

export function GitDiff({ source }: { source: string }) {
  const lines = source.replace(/\n$/, "").split("\n");
  const start = Math.max(
    0,
    lines.findIndex((line) => line.startsWith("@@")),
  );
  return (
    <pre className="gx-diff" tabIndex={0}>
      <span className="gx-hunk">
        {lines.slice(start).map((line, index) => (
          <span
            key={index}
            className={
              line.startsWith("+")
                ? "is-add"
                : line.startsWith("-")
                  ? "is-remove"
                  : line.startsWith("@@")
                    ? "is-place"
                    : "is-context"
            }
          >
            {line || " "}
          </span>
        ))}
      </span>
    </pre>
  );
}

function ChangePreview({
  project,
  action,
}: {
  project: string;
  action: Extract<Action, { tool: "edit" | "write" }>;
}) {
  const { t } = usePreferences();
  const explain = useExplain();
  const load = useCallback(async () => {
    const before = await codeApi
      .read(project, action.path)
      .catch((error: unknown) => {
        if (
          action.tool === "write" &&
          error instanceof CodeFailure &&
          error.code === "missing"
        )
          return null;
        throw error;
      });
    const next =
      action.tool === "edit"
        ? applyEdit(before?.content ?? "", action.search, action.replace)
        : {
            content: before
              ? matchEol(before.content, action.content)
              : action.content,
          };
    if ("error" in next) return null;
    let cells = 0;
    try {
      return buildHunks(
        action.path,
        before?.content ?? "",
        next.content,
        (size) => {
          cells += size;
          if (cells > 4_000_000) throw new Error("large");
        },
      );
    } catch {
      return buildHunks(action.path, "", next.content, () => {});
    }
  }, [action, project]);
  const { data, error, loading, reload } = useRemote(load);
  if (loading) return <Loading rows={3} />;
  if (error !== null)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!data)
    return (
      <p className="gx-field-error">
        {t(
          "The text to replace was not found in the file.",
          "Заменяемый фрагмент не найден в файле.",
        )}
      </p>
    );
  return data.length ? (
    <Hunks hunks={data} />
  ) : (
    <p className="gx-block-text">{t("No changes.", "Изменений нет.")}</p>
  );
}

const icons: Readonly<Record<Action["tool"], IconName>> = {
  list: "folder",
  read: "file",
  search: "search",
  edit: "pencil",
  write: "pencil",
  run: "terminal",
  invalid: "info",
};

function ActionRow({
  chatKey,
  project,
  action,
  id,
  index,
  step,
  open,
}: {
  chatKey: string;
  project: string;
  action: Action;
  id: string;
  index: number;
  step: Step | undefined;
  open: boolean;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const names: Record<Action["tool"], string> = {
    list: t("Folder", "Папка"),
    read: t("Read", "Чтение"),
    search: t("Search", "Поиск"),
    edit: t("Edit", "Правка"),
    write: t("File", "Файл"),
    run: t("Command", "Команда"),
    invalid: t("Unclear action", "Непонятное действие"),
  };
  const state = step?.state ?? (open ? "waiting" : "past");
  const asking = open && state === "waiting" && needsApproval(action);
  const change = action.tool === "edit" || action.tool === "write";
  const output = step?.output ?? "";
  const body = asking ? (
    change ? (
      <ChangePreview project={project} action={action} />
    ) : (
      <pre className="gx-command">{label(action)}</pre>
    )
  ) : change ? (
    <pre className="gx-output">
      {action.tool === "edit" ? action.replace : action.content}
    </pre>
  ) : output ? (
    <pre className="gx-output">{output}</pre>
  ) : null;
  const summary = (
    <>
      <Icon name={icons[action.tool]} />
      <span>{names[action.tool]}</span>
      <code>{label(action)}</code>
      <span className="gx-step-state">
        {state === "running" && <Spinner />}
        {state === "done" && <Icon name="check" />}
        {state === "failed" && t("Failed", "Ошибка")}
        {state === "rejected" &&
          (output === "undone"
            ? t("Undone", "Отменено")
            : t("Rejected", "Отклонено"))}
      </span>
    </>
  );
  return (
    <div className="gx-step" data-state={state} data-asking={asking}>
      {asking || !body ? (
        <div className="gx-step-head">{summary}</div>
      ) : (
        <details>
          <summary className="gx-step-head">{summary}</summary>
          {body}
        </details>
      )}
      {asking && (
        <>
          {body}
          <footer>
            <small>
              {action.tool === "run"
                ? t(
                    "Runs with your Windows rights, without isolation",
                    "Выполнится с вашими правами Windows, без изоляции",
                  )
                : t("You can undo this later", "Потом можно отменить")}
            </small>
            <Button onClick={() => codeStore.reject(chatKey, index)}>
              {t("Reject", "Отклонить")}
            </Button>
            <Button
              tone="primary"
              onClick={() => codeStore.approve(chatKey, index)}
            >
              {action.tool === "run"
                ? t("Run", "Выполнить")
                : t("Apply", "Применить")}
            </Button>
          </footer>
        </>
      )}
      {state === "running" && action.tool === "run" && (
        <footer>
          <Button onClick={() => codeStore.cancel(id)}>
            {t("Stop", "Остановить")}
          </Button>
        </footer>
      )}
      {state === "done" && step?.undo && (
        <IconButton
          icon="undo"
          className="gx-undo"
          label={t("Undo this change", "Отменить эту правку")}
          onClick={() =>
            void codeStore
              .undo(chatKey, id)
              .catch((error: unknown) =>
                notify(explain(error), { tone: "error" }),
              )
          }
        />
      )}
    </div>
  );
}

const Reply = memo(function Reply({
  chatKey,
  project,
  message,
  last,
  steps,
}: {
  chatKey: string;
  project: string;
  message: Message;
  last: boolean;
  steps: Readonly<Record<string, Step>>;
}) {
  const { t, explain } = usePreferences();
  const { chats } = useWorkspace();
  const working =
    message.status === "waiting" || message.status === "streaming";
  const reply = useMemo(() => parseReply(message.text), [message.text]);
  const prose = working ? visibleProse(message.text) : reply.prose;
  return (
    <article className="gx-message is-answer" aria-busy={working}>
      {prose && <Markdown source={prose} />}
      {!working && reply.actions.length > 0 && (
        <div className="gx-steps">
          {reply.actions.map((action, index) => {
            const id = stepKey(message, index);
            return (
              <ActionRow
                key={id}
                id={id}
                chatKey={chatKey}
                project={project}
                action={action}
                index={index}
                step={steps[id]}
                open={last && message.status === "done"}
              />
            );
          })}
        </div>
      )}
      {working && (
        <p className="gx-working">
          {message.text && prose !== message.text.trim()
            ? t("Preparing an action", "Готовлю действие")
            : t("Thinking", "Думаю")}
        </p>
      )}
      {message.status === "stopped" && (
        <p className="gx-note">{t("Stopped", "Остановлено")}</p>
      )}
      {message.error && (
        <div className="gx-error" role="alert">
          <p>
            {explain({ code: message.error.code, message: message.error.detail })}
          </p>
          {last && (
            <Button icon="retry" onClick={() => chats.retry(chatKey)}>
              {t("Try again", "Повторить")}
            </Button>
          )}
        </div>
      )}
      {!working && !reply.actions.length && prose && (
        <div className="gx-message-actions">
          <CopyButton value={() => prose} />
        </div>
      )}
    </article>
  );
});

function Workbench({
  project,
  chatKey,
  onTask,
  onTrusted,
  menu,
}: {
  project: CodeProject;
  chatKey: string;
  onTask: (key: string) => void;
  onTrusted: () => Promise<void>;
  menu: readonly MenuEntry[];
}) {
  const { t, appearance } = usePreferences();
  const { chats, model, conversations } = useWorkspace();
  const { notify } = useFeedback();
  const explain = useExplain();
  const chat = useChat(chatKey);
  const session = useSyncExternalStore(codeStore.subscribe, () =>
    codeStore.get(chatKey),
  );
  const composer = useRef<ComposerHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const loadStatus = useCallback(
    () =>
      project.trusted
        ? codeApi.status(project.id)
        : Promise.resolve<CodeStatus>({
            git: false,
            branch: null,
            changes: [],
          }),
    [project.id, project.trusted],
  );
  const status = useRemote(loadStatus);
  const { reload } = status;
  useEffect(() => codeStore.open(chatKey, project), [chatKey, project]);

  const finished = Object.values(session?.steps ?? {}).filter(
    (step) => step.state === "done" || step.state === "failed",
  ).length;
  useEffect(() => {
    void reload();
  }, [finished, reload]);
  useEffect(() => {
    const focus = () => void reload();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [reload]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && pinned.current && appearance.scroll === "on")
      element.scrollTop = element.scrollHeight;
  }, [appearance.scroll, chat?.messages, session]);

  if (!chat) return null;
  const empty = !chat.conversationId && !chat.messages.length;
  const last = chat.messages.at(-1);
  const title = conversations?.find(
    (item) => item.id === chat.conversationId,
  )?.title;
  const open = codeStore.pending(chatKey);
  const undecided =
    open !== null &&
    open.actions.some(
      (_action, index) =>
        (session?.steps[stepKey(open.message, index)]?.state ?? "waiting") ===
        "waiting",
    );
  const stalled =
    open !== null &&
    (session?.paused === "limit" ||
      (!session?.paused &&
        session?.count === 0 &&
        !open.actions.some(needsApproval) &&
        undecided));

  async function send(text: string, files: Parameters<typeof codeStore.send>[1]["files"]) {
    try {
      if (!project.trusted) {
        if (!(await codeApi.trust(
            project.id,
            document.documentElement.lang === "ru",
          ))) {
          composer.current?.fill(text);
          return;
        }
        await onTrusted();
      }
      pinned.current = true;
      await codeStore.send(chatKey, { text, files, model });
    } catch (error) {
      composer.current?.fill(text);
      notify(explain(error), { tone: "error" });
    }
  }

  return (
    <div className="gx-code-view">
      <section className={empty ? "gx-chat is-empty" : "gx-chat"}>
        <header className="gx-bar">
          <Menu
            className="gx-title"
            label={t("Project folder", "Папка проекта")}
            title={project.path}
            trigger={
              <>
                <Icon name="folder" />
                <span>{project.name}</span>
                <Icon name="down" />
              </>
            }
            items={menu}
          />
          {status.data?.branch && (
            <span className="gx-branch" title={t("Branch", "Ветка")}>
              <Icon name="branch" />
              {status.data.branch}
            </span>
          )}
          {!empty && title && <span className="gx-task-title">{title}</span>}
          <span className="gx-grow" />
          {!empty && (
            <IconButton
              icon="compose"
              label={t("New task", "Новая задача")}
              onClick={() => onTask(chats.create(null, "code-"))}
            />
          )}
        </header>
        {!empty && (
          <div
            ref={scroller}
            className="gx-scroll gx-thread"
            tabIndex={-1}
            onScroll={(event) => {
              const element = event.currentTarget;
              pinned.current =
                element.scrollHeight -
                  element.scrollTop -
                  element.clientHeight <
                60;
            }}
          >
            <div className="gx-column">
              {chat.load === "loading" && !chat.messages.length && (
                <Loading rows={4} />
              )}
              {chat.load === "failed" && (
                <div className="gx-error" role="alert">
                  <p>
                    {t(
                      "Could not load the task.",
                      "Не удалось загрузить задачу.",
                    )}
                  </p>
                  <Button icon="retry" onClick={() => void chats.load(chatKey)}>
                    {t("Try again", "Повторить")}
                  </Button>
                </div>
              )}
              {chat.messages.map((message) =>
                message.role === "assistant" ? (
                  <Reply
                    key={message.key}
                    chatKey={chatKey}
                    project={project.id}
                    message={message}
                    last={message === last}
                    steps={session?.steps ?? {}}
                  />
                ) : message.files.some((file) => file.name === RESULTS_FILE) &&
                  !message.files.some(
                    (file) => file.name === PROTOCOL_FILE,
                  ) ? null : (
                  <article key={message.key} className="gx-message is-user">
                    <div className="gx-bubble">{message.text}</div>
                  </article>
                ),
              )}
              {stalled && (
                <div className="gx-continue">
                  <p>
                    {session?.paused === "limit"
                      ? t(
                          "The agent has taken 25 steps in a row.",
                          "Агент сделал 25 шагов подряд.",
                        )
                      : t("The task is paused.", "Задача на паузе.")}
                  </p>
                  <Button onClick={() => codeStore.resume(chatKey)}>
                    {t("Continue", "Продолжить")}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
        <div className="gx-dock">
          {empty && (
            <h1 className="gx-greeting">
              {t("What needs to be done?", "Что нужно сделать?")}
            </h1>
          )}
          <Composer
            key={chatKey}
            ref={composer}
            draft={chats.draft(chatKey)}
            modes={false}
            placeholder={
              empty
                ? t(
                    `Describe a task for ${project.name}`,
                    `Опишите задачу для ${project.name}`,
                  )
                : session?.paused === "rejected"
                  ? t("What should change?", "Что сделать иначе?")
                  : t("Reply", "Продолжите диалог")
            }
            running={chat.active !== null}
            stopping={chat.stopping}
            blocked={chat.load === "loading" || chat.load === "failed"}
            onDraft={(draft) => chats.saveDraft(chatKey, draft)}
            onStop={() => void chats.stop(chatKey)}
            onSend={(draft) => {
              void send(draft.text, draft.files);
              return true;
            }}
          />
        </div>
      </section>
    </div>
  );
}

let lastTask: string | null = null;
export const currentCodeTask = () => lastTask;
export function codeTaskOf(conversationId: number): string | null {
  return (
    codeStore.tasks().find((item) => item.conversationId === conversationId)
      ?.projectId ?? null
  );
}

export function CodeView({ initial }: { initial?: string }) {
  const { t } = usePreferences();
  const { chats, navigate } = useWorkspace();
  const { notify } = useFeedback();
  const explain = useExplain();
  const { data, error, reload, change } = useRemote(codeApi.projects);
  const [picked, choose] = useState(savedProject);
  const [fallback] = useState(() => chats.create(null, "code-"));
  const task =
    [initial, lastTask, fallback].find((key) => key && chats.get(key)) ??
    fallback;
  const conversationId = chats.get(task)?.conversationId ?? null;
  const owner = conversationId === null ? null : codeTaskOf(conversationId);
  const chosen = owner ?? picked;
  const missing = !chats.get(task);
  useEffect(() => {
    lastTask = task;
    if (missing)
      navigate({ page: "code", task: chats.create(null, "code-") });
  }, [chats, missing, navigate, task]);
  useEffect(() => {
    if (!owner) return;
    choose(owner);
    saveProject(owner);
  }, [owner]);
  const [opening, setOpening] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"recent" | "name">("recent");
  const pinned = usePinnedFolders();
  const project = data?.find((item) => item.id === chosen) ?? null;

  const loaded = data !== null;
  useEffect(() => {
    if (loaded) setOpenedProject(project);
  }, [loaded, project]);
  useSignal("folder", () => void pick());
  const markTrusted = (id: string) =>
    change((items) =>
      items.map((item) => (item.id === id ? { ...item, trusted: true } : item)),
    );
  useSignal("trusted", markTrusted);

  const select = (id: string) => {
    choose(id);
    saveProject(id);
  };
  const openTask = (key: string) => {
    lastTask = key;
    navigate({ page: "code", task: key });
  };
  const failed = (reason: unknown) =>
    notify(explain(reason), { tone: "error" });

  async function pick() {
    setOpening(true);
    try {
      const next = await codeApi.open();
      if (next) {
        change((items) => [
          next,
          ...items.filter((item) => item.id !== next.id),
        ]);
        if (next.id !== chosen) openTask(chats.create(null, "code-"));
        select(next.id);
      }
    } catch (reason) {
      failed(reason);
    } finally {
      setOpening(false);
    }
  }

  if (!data)
    return (
      <div className="gx-start">
        {error === null ? <Loading rows={3} /> : <p>{explain(error)}</p>}
      </div>
    );
  if (project)
    return (
      <Workbench
        key={`${project.id}:${task}`}
        project={project}
        chatKey={task}
        onTask={openTask}
        onTrusted={async () => markTrusted(project.id)}
        menu={[
          ...data
            .filter((item) => item.id !== project.id)
            .slice(0, 6)
            .map(
              (item) =>
                ({
                  label: item.name,
                  hint: item.path,
                  icon: "folder",
                  onSelect: () => {
                    openTask(chats.create(null, "code-"));
                    select(item.id);
                  },
                }) satisfies MenuEntry,
            ),
          {
            label: t("Open another folder", "Открыть другую папку"),
            icon: "plus",
            onSelect: () => void pick(),
          },
          "-",
          {
            label: t("Remove from the list", "Убрать из списка"),
            icon: "close",
            onSelect: () =>
              void codeApi
                .forget(project.id)
                .then(() => {
                  codeStore.forgetProject(project.id);
                  openTask(chats.create(null, "code-"));
                  return reload();
                })
                .catch(failed),
          },
        ]}
      />
    );
  const found = data.filter((item) =>
    includesText(query, item.name, item.path),
  );
  const ordered =
    sort === "name" ? [...found].sort(byName((item) => item.name)) : found;
  const shown = [
    ...ordered.filter((item) => pinned.includes(item.id)),
    ...ordered.filter((item) => !pinned.includes(item.id)),
  ];
  const folderMenu = (item: CodeProject): readonly MenuEntry[] => [
    {
      label: t("Open in Explorer", "Открыть в Проводнике"),
      icon: "external",
      onSelect: () => void codeApi.reveal(item.id).catch(failed),
    },
    {
      label: t("Copy path", "Скопировать путь"),
      icon: "copy",
      hotkey: "C",
      onSelect: () =>
        void navigator.clipboard.writeText(item.path).then(
          () => notify(t("Path copied", "Путь скопирован")),
          () =>
            notify(t("The path was not copied.", "Путь не скопировался."), {
              tone: "error",
            }),
        ),
    },
    {
      label: pinned.includes(item.id)
        ? t("Unpin", "Открепить")
        : t("Pin", "Закрепить"),
      icon: "pin",
      hotkey: "P",
      onSelect: () => pinFolder(item.id, !pinned.includes(item.id)),
    },
    "-",
    {
      label: t("Remove from the list", "Убрать из списка"),
      icon: "close",
      onSelect: () =>
        void codeApi
          .forget(item.id)
          .then(() => {
            pinFolder(item.id, false);
            codeStore.forgetProject(item.id);
            return reload();
          })
          .catch(failed),
    },
  ];
  return (
    <div className="gx-start">
      <h1>{t("Work with your code", "Работайте со своим кодом")}</h1>
      <p>
        {t(
          "Genyxo reads the project and proposes edits. Files change and commands run only after you confirm.",
          "Genyxo читает проект и предлагает правки. Файлы меняются и команды выполняются только после вашего подтверждения.",
        )}
      </p>
      <Button
        tone="primary"
        icon="folder"
        busy={opening}
        onClick={() => void pick()}
      >
        {t("Open folder", "Открыть папку")}
      </Button>
      {data.length > 1 && (
        <div className="gx-tools">
          <SearchButton
            value={query}
            label={t("Search folders", "Поиск папок")}
            onChange={setQuery}
          />
          <FilterMenu
            groups={[
              filterGroup(
                t("Sort", "Сортировка"),
                sort,
                [
                  ["recent", t("Recent first", "Сначала недавние")],
                  ["name", t("Name", "По названию")],
                ],
                setSort,
              ),
            ]}
          />
        </div>
      )}
      {data.length > 0 && shown.length === 0 && (
        <NoMatches onReset={() => setQuery("")} />
      )}
      {shown.length > 0 && (
        <ul className="gx-cards">
          {shown.map((item) => (
            <Card
              key={item.id}
              glyph={<Icon name="folder" />}
              title={item.name}
              note={item.path}
              hint={item.path}
              pinned={pinned.includes(item.id)}
              items={folderMenu(item)}
              onOpen={() => select(item.id)}
              onPin={() => pinFolder(item.id, !pinned.includes(item.id))}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
