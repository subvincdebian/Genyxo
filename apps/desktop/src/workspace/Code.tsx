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
  type AgentMode,
} from "./code-agent";
import {
  codeApi,
  CodeFailure,
  type CodeProject,
  type CodeStatus,
} from "./code-api";
import type { Draft } from "./chat-store";
import { AccessPicker, CodeBar } from "./CodeBar";
import { codeStore } from "./code-instance";
import { savedProject, saveProject, setOpenedProject } from "./code-project";
import { NO_FOLDER, stepKey, type Step } from "./code-store";
import { Chip, Composer, type ComposerHandle } from "./Composer";
import type { QuickAction } from "./ComposerMenu";
import { Markdown } from "./Markdown";
import { pinFolder } from "./local-marks";
import { usePreferences } from "./preferences-context";
import {
  Button,
  CopyButton,
  Icon,
  IconButton,
  Loading,
  Problem,
  Spinner,
  useFeedback,
  type IconName,
} from "./ui";
import { useSignal } from "./signals";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";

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
  if (loading) return <Loading rows={5} shape="source" />;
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
  goal: "target",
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
  project: CodeProject | null;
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
    goal: t("Goal", "Цель"),
    invalid: t("Unclear action", "Непонятное действие"),
  };
  const state = step?.state ?? (open ? "waiting" : "past");
  const asking = open && state === "waiting" && needsApproval(action, project?.mode ?? "ask");
  const change = action.tool === "edit" || action.tool === "write";
  const output = step?.output ?? "";
  const body = asking ? (
    change ? (
      <ChangePreview project={project?.id ?? ""} action={action} />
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
                ? project?.host
                  ? t(
                      `Runs on ${project.host} with your account, without isolation`,
                      `Выполнится на ${project.host} под вашей учётной записью, без изоляции`,
                    )
                  : t(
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
  project: CodeProject | null;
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
  projects,
  chatKey,
  onTask,
  onChange,
  onSelect,
  onOpen,
  onForget,
}: {
  project: CodeProject | null;
  projects: readonly CodeProject[];
  chatKey: string;
  onTask: (key: string) => void;
  onChange: (project: CodeProject) => void;
  onSelect: (id: string | null) => void;
  onOpen: () => void;
  onForget: (project: CodeProject) => void;
}) {
  const { t, appearance } = usePreferences();
  const { chats, model, conversations } = useWorkspace();
  const { notify } = useFeedback();
  const explain = useExplain();
  const chat = useChat(chatKey);
  const session = useSyncExternalStore(codeStore.subscribe, () =>
    codeStore.get(chatKey),
  );
  const { plan, goal, reached } = useSyncExternalStore(
    codeStore.subscribe,
    () => codeStore.direction(chatKey),
  );
  const [aiming, setAiming] = useState(false);
  const composer = useRef<ComposerHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const folder = project?.trusted ? project.id : null;
  const loadStatus = useCallback(
    () =>
      folder
        ? codeApi.status(folder)
        : Promise.resolve<CodeStatus>({
            git: false,
            branch: null,
            changes: [],
          }),
    [folder],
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

  const running = Boolean(chat?.active);
  useEffect(() => {
    if (!running) return;
    const stop = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open], :popover-open")
      )
        void chats.stop(chatKey);
    };
    window.addEventListener("keydown", stop);
    return () => window.removeEventListener("keydown", stop);
  }, [chatKey, chats, running]);

  if (!chat) return null;
  const mode = project?.mode ?? "ask";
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
    project !== null &&
    !chat.active &&
    (session?.paused === "limit" ||
      (open !== null &&
        !session?.paused &&
        session?.count === 0 &&
        !open.actions.some((action) => needsApproval(action, mode)) &&
        undecided));
  const planned =
    plan &&
    project !== null &&
    open === null &&
    !chat.active &&
    last?.role === "assistant" &&
    last.status === "done";

  const fail = (error: unknown) => notify(explain(error), { tone: "error" });

  async function trust(target: CodeProject): Promise<CodeProject | null> {
    if (target.trusted) return target;
    const accepted = await codeApi.trust(
      target.id,
      document.documentElement.lang === "ru",
    );
    if (!accepted) return null;
    const next = { ...target, trusted: true };
    codeStore.open(chatKey, next);
    onChange(next);
    return next;
  }

  async function send(draft: Omit<Draft, "mode"> & Partial<Draft>) {
    const { text, files, skill, mode: tool } = draft;
    const back = () => {
      if (chats.draft(chatKey).text || chats.draft(chatKey).files.length)
        return;
      composer.current?.restore(draft);
    };
    try {
      if (project && !(await trust(project))) return back();
      if (aiming && text.trim()) {
        codeStore.direct(chatKey, { goal: text.trim(), reached: null });
        setAiming(false);
      }
      pinned.current = true;
      const sent = await codeStore.send(chatKey, {
        text,
        files,
        model,
        mode: project ? null : tool,
        skillId: skill?.id,
      });
      if (sent === false) back();
    } catch (error) {
      back();
      fail(error);
    }
  }

  async function access(next: AgentMode) {
    if (!project) return;
    try {
      const known = await trust(project);
      if (!known) return;
      const accepted = await codeApi.mode(
        known.id,
        next,
        document.documentElement.lang === "ru",
      );
      if (accepted) onChange({ ...known, mode: next });
    } catch (error) {
      fail(error);
    }
  }

  const actions: readonly QuickAction[] = project
    ? [
        {
          id: "plan",
          icon: "plan",
          label: t("Plan mode", "Режим плана"),
          hint: t(
            "Study and propose, change nothing",
            "Изучить и предложить, ничего не меняя",
          ),
          checked: plan,
          onSelect: () => codeStore.direct(chatKey, { plan: !plan }),
        },
        {
          id: "goal",
          icon: "target",
          label: t("Goal", "Цель"),
          hint: t(
            "Work on its own until it is reached",
            "Работать самому, пока не достигнет",
          ),
          checked: aiming,
          onSelect: () => setAiming(!aiming),
        },
      ]
    : [];

  return (
    <div className="gx-code-view">
      <section className={empty ? "gx-chat is-empty" : "gx-chat"}>
        {!empty && (
          <header className="gx-bar">
            <span className="gx-task-title">
              {title || chat.title || t("New task", "Новая задача")}
            </span>
            <span className="gx-grow" />
            <IconButton
              icon="compose"
              label={t("New task", "Новая задача")}
              onClick={() => onTask(chats.create(null, "code-"))}
            />
          </header>
        )}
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
                <Loading rows={3} shape="chat" />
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
                    project={project}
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
                          "The agent has done a long run of steps and is waiting for you.",
                          "Агент сделал много шагов подряд и ждёт вас.",
                        )
                      : t("The task is paused.", "Задача на паузе.")}
                  </p>
                  <Button onClick={() => codeStore.resume(chatKey)}>
                    {t("Continue", "Продолжить")}
                  </Button>
                </div>
              )}
              {planned && (
                <div className="gx-continue">
                  <p>
                    {t(
                      "The plan is ready. Nothing has been changed yet.",
                      "План готов. Пока ничего не изменено.",
                    )}
                  </p>
                  <Button
                    tone="primary"
                    onClick={() => {
                      codeStore.direct(chatKey, { plan: false });
                      void send({
                        text: t(
                          "Start working on the plan.",
                          "Начинай по плану.",
                        ),
                        files: [],
                      });
                    }}
                  >
                    {t("Start on the plan", "Начать по плану")}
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
          {goal && (
            <div className="gx-goal" data-state={reached ?? "active"}>
              <Icon name={reached === "done" ? "check" : "target"} />
              <p title={goal}>
                <strong>
                  {reached === "done"
                    ? t("Goal reached", "Цель достигнута")
                    : reached === "blocked"
                      ? t("Goal needs you", "Для цели нужны вы")
                      : t("Goal", "Цель")}
                </strong>{" "}
                {goal}
              </p>
              <IconButton
                icon="close"
                label={t("Clear the goal", "Убрать цель")}
                onClick={() =>
                  codeStore.direct(chatKey, { goal: null, reached: null })
                }
              />
            </div>
          )}
          <CodeBar
            projects={projects}
            project={project}
            status={status.data}
            onSelect={onSelect}
            onOpen={onOpen}
            onForget={onForget}
            onProject={(next) => {
              onChange(next);
              onSelect(next.id);
            }}
            onTrust={() => project && void trust(project).catch(fail)}
            onSwitched={() => void reload()}
          />
          <Composer
            key={chatKey}
            ref={composer}
            chatKey={chatKey}
            draft={chats.draft(chatKey)}
            modes={project === null}
            actions={actions}
            loadFiles={folder ? () => codeApi.files(folder) : undefined}
            waiting={() => {
              const now = codeStore.pending(chatKey);
              const known = codeStore.get(chatKey);
              return (
                now !== null &&
                now.actions.some(
                  (action, index) =>
                    needsApproval(action, known?.project?.mode ?? "ask") &&
                    (known?.steps[stepKey(now.message, index)]?.state ??
                      "waiting") === "waiting",
                )
              );
            }}
            leading={
              <>
                <AccessPicker
                  mode={mode}
                  disabled={!project}
                  onChange={(next) => void access(next)}
                />
                {plan && (
                  <Chip
                    icon="plan"
                    onRemove={() => codeStore.direct(chatKey, { plan: false })}
                  >
                    {t("Plan", "План")}
                  </Chip>
                )}
                {aiming && (
                  <Chip icon="target" onRemove={() => setAiming(false)}>
                    {t("Goal", "Цель")}
                  </Chip>
                )}
              </>
            }
            placeholder={
              aiming
                ? t("What should be achieved?", "Чего нужно достичь?")
                : session?.paused === "rejected"
                  ? t("What should change?", "Что сделать иначе?")
                  : empty
                    ? t(
                        "Describe a task. @ for files, / for actions",
                        "Опишите задачу. @ файлы, / действия",
                      )
                    : t("Reply", "Продолжите диалог")
            }
            running={running}
            stopping={chat.stopping}
            blocked={chat.load === "loading" || chat.load === "failed"}
            onDraft={(draft) => chats.saveDraft(chatKey, draft)}
            onStop={() => void chats.stop(chatKey)}
            onSend={(draft) => {
              void send(draft);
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
  const { chats, navigate } = useWorkspace();
  const { notify } = useFeedback();
  const explain = useExplain();
  const { data, error, reload, change } = useRemote(codeApi.projects);
  const [picked, choose] = useState(savedProject);
  const [fallback] = useState(() => chats.create(null, "code-"));
  const task =
    [initial, lastTask, fallback].find((key) => key && chats.get(key)) ??
    fallback;
  const conversationId = useChat(task)?.conversationId ?? null;
  const owner = conversationId === null ? null : codeTaskOf(conversationId);
  const chosen = owner === NO_FOLDER ? null : (owner ?? picked);
  const missing = !chats.get(task);
  useEffect(() => {
    lastTask = task;
    if (missing)
      navigate({ page: "code", task: chats.create(null, "code-") });
  }, [chats, missing, navigate, task]);
  useEffect(() => {
    if (!owner || owner === NO_FOLDER) return;
    choose(owner);
    saveProject(owner);
  }, [owner]);
  const project = data?.find((item) => item.id === chosen) ?? null;

  const loaded = data !== null;
  useEffect(() => {
    if (loaded) setOpenedProject(project);
  }, [loaded, project]);
  useSignal("folder", () => void pick());
  useSignal("trusted", (id) =>
    change((items) =>
      items.map((item) => (item.id === id ? { ...item, trusted: true } : item)),
    ),
  );

  const openTask = (key: string) => {
    lastTask = key;
    navigate({ page: "code", task: key });
  };
  const select = (id: string | null) => {
    const chat = chats.get(task);
    if (id !== chosen && chat && (chat.conversationId || chat.messages.length))
      openTask(chats.create(null, "code-"));
    choose(id);
    if (id) saveProject(id);
  };
  const put = (next: CodeProject) =>
    change((items) =>
      items.some((item) => item.id === next.id)
        ? items.map((item) => (item.id === next.id ? next : item))
        : [next, ...items],
    );
  const failed = (reason: unknown) =>
    notify(explain(reason), { tone: "error" });

  async function pick() {
    try {
      const next = await codeApi.open();
      if (!next) return;
      put(next);
      select(next.id);
    } catch (reason) {
      failed(reason);
    }
  }
  async function forget(gone: CodeProject) {
    try {
      await codeApi.forget(gone.id);
      pinFolder(gone.id, false);
      codeStore.forgetProject(gone.id);
      select(null);
      await reload();
    } catch (reason) {
      failed(reason);
    }
  }

  if (!data)
    return (
      <div className="gx-start">
        {error === null ? (
          <Loading rows={5} shape="code" />
        ) : (
          <Problem text={explain(error)} onRetry={() => void reload()} />
        )}
      </div>
    );
  return (
    <Workbench
      key={task}
      project={project}
      projects={data}
      chatKey={task}
      onTask={openTask}
      onChange={put}
      onSelect={select}
      onOpen={() => void pick()}
      onForget={(gone) => void forget(gone)}
    />
  );
}
