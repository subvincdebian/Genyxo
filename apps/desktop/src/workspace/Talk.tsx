import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
} from "react";
import { Answer, UserMessage } from "./Answer";
import { artifacts, useChat, useWorkspace } from "./app-context";
import { useArtifactKinds } from "./artifact-kinds";
import { BrowserStrip } from "./BrowserWork";
import { useChatActions } from "./chat-actions";
import { ChapterRail } from "./ChapterRail";
import { ChatHeader } from "./ChatHeader";
import { emptyDraft, type Draft } from "./chat-store";
import { isHidden } from "./chat-summary";
import { groupTurns } from "./chat-work";
import { needsApproval, type Action, type AgentMode } from "./code-agent";
import { codeApi, type CodeProject, type CodeStatus } from "./code-api";
import { AccessPicker, CodeBar } from "./CodeBar";
import { named, targetOf } from "./code-folders";
import { codeStore, isBusy, sendQueue, watchBusy } from "./code-instance";
import { QueuedMessages } from "./QueuedMessages";
import { setShownTask } from "./code-project";
import { stepKey, type Step } from "./code-store";
import { Chip, Composer, type ComposerHandle } from "./Composer";
import { HomeOrb } from "./HomeOrb";
import type { QuickAction } from "./ComposerMenu";
import { keepParts, useParts } from "./local-marks";
import { ownSettings } from "./own-settings";
import { isMac } from "./platform";
import { planOf, planWork } from "./plan-steps";
import { usePreferences } from "./preferences-context";
import { isKey } from "./shortcuts";
import { useSignal } from "./signals";
import { Button, Icon, IconButton, Loading, useFeedback } from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";
import { Welcome } from "./Welcome";
import { Continue, useDeviceName } from "./Continue";
import { useBroughtDraft } from "./handoff-sync";

const queueKey = isMac ? "⌘+Enter" : "Ctrl+Enter";
const noSteps: Readonly<Record<string, Step>> = {};
const lang = () => document.documentElement.lang === "ru";
const calm = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function QuoteTarget({ onQuote }: { onQuote: (text: string) => void }) {
  useSignal("quote", onQuote);
  return null;
}

export type TalkPlace = "chat" | "code" | "side";

export function Talk({
  place,
  project,
  projects,
  chatKey,
  settled = true,
  onChange,
  onSelect,
  onOpen,
  onForget,
  onCreate,
}: {
  place: TalkPlace;
  project: CodeProject | null;
  projects: readonly CodeProject[];
  chatKey: string;
  settled?: boolean;
  onChange: (project: CodeProject) => void;
  onSelect: (id: string | null) => void;
  onOpen: () => void;
  onForget: (project: CodeProject) => void;
  onCreate: (folders: readonly CodeProject[]) => void;
}) {
  const { t, appearance } = usePreferences();
  const {
    chats,
    model,
    projects: spaces,
    conversations,
    changeConversation,
  } = useWorkspace();
  const { notify, report } = useFeedback();
  const explain = useExplain();
  const { open: openChat } = useChatActions();
  const chat = useChat(chatKey);
  const session = useSyncExternalStore(codeStore.subscribe, () =>
    codeStore.get(chatKey),
  );
  const { plan, goal, reached } = useSyncExternalStore(
    codeStore.subscribe,
    () => codeStore.direction(chatKey),
  );
  const kinds = useArtifactKinds();
  const file = useSyncExternalStore(artifacts.subscribe, () =>
    artifacts.linked(chatKey),
  );
  const queued = useSyncExternalStore(sendQueue.subscribe, () =>
    sendQueue.get(chatKey),
  );
  const occupied = useSyncExternalStore(watchBusy, () => isBusy(chatKey));
  const [aiming, setAiming] = useState(false);
  const [away, setAway] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [older, setOlder] = useState(false);
  const composer = useRef<ComposerHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const changedAt = useRef(-Infinity);
  const pinned = useRef(true);
  const lastTop = useRef(0);
  const code = place === "code";
  const deviceName = useDeviceName();
  const brought = useRef({ deviceName, notify, t });
  useEffect(() => {
    brought.current = { deviceName, notify, t };
  });
  useBroughtDraft(
    chatKey,
    useCallback((draft, from) => {
      composer.current?.bring(draft);
      const now = brought.current;
      if (from)
        now.notify(
          now
            .t("Draft from {device}", "Черновик: {device}")
            .replace("{device}", now.deviceName(from)),
        );
    }, []),
  );
  const side = place === "side";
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
  const partIds = useParts(project?.id ?? null);
  const parts = useMemo(
    () =>
      partIds.flatMap((id) => projects.find((item) => item.id === id) ?? []),
    [partIds, projects],
  );
  useEffect(() => {
    if (settled)
      codeStore.open(chatKey, project, parts, code ? "code" : "chat");
  }, [chatKey, code, parts, project, settled]);
  useEffect(() => {
    if (!side) setShownTask(chatKey);
  }, [chatKey, side]);

  const steps = session?.steps ?? noSteps;
  const finished = Object.values(steps).filter(
    (step) => step.state === "done" || step.state === "failed",
  ).length;
  useEffect(() => {
    void reload();
  }, [finished, reload]);
  useEffect(() => {
    if (!folder) return;
    const focus = () => void reload();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [folder, reload]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && pinned.current && appearance.scroll === "on")
      element.scrollTop = element.scrollHeight;
    changedAt.current = performance.now();
  }, [appearance.scroll, chat?.messages, queued, session]);

  const shown = Boolean(chat?.messages.length);
  useEffect(() => {
    const element = scroller.current;
    const column = element?.firstElementChild;
    if (!element || !column || appearance.scroll !== "on") return;
    const touched = () => {
      changedAt.current = -Infinity;
    };
    const observer = new ResizeObserver(() => {
      if (pinned.current && performance.now() - changedAt.current < 15_000)
        element.scrollTop = element.scrollHeight;
    });
    observer.observe(column);
    element.addEventListener("pointerdown", touched);
    element.addEventListener("keydown", touched);
    return () => {
      observer.disconnect();
      element.removeEventListener("pointerdown", touched);
      element.removeEventListener("keydown", touched);
    };
  }, [appearance.scroll, chatKey, shown]);

  const running = Boolean(chat?.active);
  useEffect(() => {
    if (!running) return;
    const stop = (event: KeyboardEvent) => {
      if (
        isKey("stop", event) &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open], :popover-open")
      )
        void chats.stop(chatKey);
    };
    window.addEventListener("keydown", stop);
    return () => window.removeEventListener("keydown", stop);
  }, [chatKey, chats, running]);

  const fail = (error: unknown) => notify(explain(error), { tone: "error" });

  async function trust(target: CodeProject): Promise<CodeProject | null> {
    if (target.trusted) return target;
    if (!(await codeApi.trust(target.id, lang()))) return null;
    const next = { ...target, trusted: true };
    if (!parts.includes(target)) codeStore.open(chatKey, next);
    onChange(next);
    return next;
  }

  async function send(draft: Omit<Draft, "mode"> & Partial<Draft>) {
    const { text, files, skill, mode: tool } = draft;
    if (isBusy(chatKey)) {
      pinned.current = true;
      sendQueue.add(
        chatKey,
        { ...emptyDraft, text, files, skill, mode: tool ?? null },
        model,
      );
      return;
    }
    const back = () => {
      const now = chats.draft(chatKey);
      if (!now.text && !now.files.length) composer.current?.restore(draft);
    };
    try {
      const ready: CodeProject[] = [];
      for (const item of project ? [project, ...parts] : []) {
        const known = item.trusted ? item : await trust(item);
        if (!known) return back();
        ready.push(known);
      }
      if (ready.length) codeStore.open(chatKey, ready[0], ready.slice(1));
      if (aiming && text.trim()) {
        codeStore.direct(chatKey, { goal: text.trim(), reached: null });
        setAiming(false);
      }
      if (ownSettings().jump) pinned.current = true;
      const file = project ? undefined : await artifacts.forTurn(chatKey);
      const sent = await codeStore.send(chatKey, {
        text,
        files,
        model,
        file,
        mode: project ? null : tool,
        skillId: skill?.id,
      });
      if (sent === false) back();
    } catch (error) {
      back();
      fail(error);
    }
  }

  const latest = useRef(send);
  useEffect(() => {
    latest.current = send;
  });
  const suggest = useCallback(
    (text: string) => void latest.current({ text, files: [] }),
    [],
  );
  const startPlan = useCallback(
    (text: string) => {
      codeStore.direct(chatKey, { plan: false });
      suggest(text);
    },
    [chatKey, suggest],
  );
  const change = useCallback(
    (text: string) => composer.current?.merge({ ...emptyDraft, text }),
    [],
  );
  const retry = useCallback(() => {
    pinned.current = true;
    chats.retry(chatKey);
  }, [chatKey, chats]);
  const again = useCallback(() => {
    const question = chats
      .get(chatKey)
      ?.messages.filter(
        (message) => message.role === "user" && !isHidden(message),
      )
      .at(-1);
    if (question) suggest(question.text);
  }, [chatKey, chats, suggest]);

  useSignal("again", () => {
    if (!running) again();
  });

  const messages = chat?.messages;
  const turns = useMemo(() => groupTurns(messages ?? []), [messages]);
  const plans = useMemo(() => planWork(turns), [turns]);

  if (!chat) return null;
  const mode = project?.mode ?? "ask";
  const modeOf = (action: Action) =>
    project ? targetOf(project, parts, action).mode : "ask";
  const empty = !chat.conversationId && !chat.messages.length;
  const last = chat.messages.at(-1);
  const open = codeStore.pending(chatKey);
  const undecided =
    open !== null &&
    open.actions.some(
      (_action, index) =>
        (steps[stepKey(open.message, index)]?.state ?? "waiting") === "waiting",
    );
  const stalled =
    project !== null &&
    !chat.active &&
    (session?.paused === "limit" ||
      (open !== null &&
        !session?.paused &&
        session?.count === 0 &&
        !open.actions.some((action) => needsApproval(action, modeOf(action))) &&
        undecided));
  const planned =
    plan &&
    project !== null &&
    open === null &&
    !chat.active &&
    last?.role === "assistant" &&
    last.status === "done" &&
    !planOf(last.text).length;
  const listed = conversations?.find((item) => item.id === chat.conversationId);
  const spaceId = listed ? listed.projectId : chat.projectId;
  const space = spaces?.find((item) => item.id === spaceId) ?? null;
  const busy =
    running || Object.values(steps).some((step) => step.state === "running");

  async function access(next: AgentMode) {
    try {
      const target = project ?? (await codeApi.open());
      if (!target) return;
      const known = await trust(target);
      if (!known) return;
      const accepted = await codeApi.mode(known.id, next, lang());
      onChange(accepted ? { ...known, mode: next } : known);
      for (const part of accepted && project ? parts : []) {
        const opened = await trust(part);
        if (!opened) break;
        if (await codeApi.mode(opened.id, next, lang()))
          onChange({ ...opened, mode: next });
      }
      if (!project) onSelect(known.id);
    } catch (error) {
      fail(error);
    }
  }

  async function loadOlder() {
    const element = scroller.current;
    if (!element || older) return;
    const fromBottom = element.scrollHeight - element.scrollTop;
    setOlder(true);
    try {
      await chats.loadOlder(chatKey);
      requestAnimationFrame(() => {
        element.scrollTop = element.scrollHeight - fromBottom;
      });
    } catch (error) {
      report(error, () => void loadOlder());
    }
    setOlder(false);
  }

  async function goTo(messageId: number | null) {
    pinned.current = false;
    const find = () =>
      scroller.current?.querySelector<HTMLElement>(
        `[data-message="${messageId}"]`,
      );
    try {
      for (let page = 0; page < 40; page += 1) {
        const first = chats
          .get(chatKey)
          ?.messages.find((message) => message.id !== null)?.id;
        if (messageId !== null && (first ?? 0) <= messageId) break;
        if (!chats.get(chatKey)?.hasMore) break;
        await chats.loadOlder(chatKey);
      }
    } catch (error) {
      return report(error, () => void goTo(messageId));
    }
    requestAnimationFrame(() => {
      const behavior = calm() ? "instant" : "smooth";
      if (messageId === null)
        return scroller.current?.scrollTo({ top: 0, behavior });
      const target = find();
      target?.scrollIntoView({ block: "start", behavior });
      target?.animate?.([{ opacity: 0.35 }, { opacity: 1 }], {
        duration: 700,
        easing: "ease-out",
      });
    });
  }

  const toBottom = () => {
    const element = scroller.current;
    pinned.current = true;
    setAway(false);
    element?.scrollTo({
      top: element.scrollHeight,
      behavior: calm() ? "instant" : "smooth",
    });
  };

  const drag = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragging(event.type !== "dragleave");
  };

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
  const from = chat.marks.forkedFrom;

  return (
    <section
      className={empty ? "gx-chat is-empty" : "gx-chat"}
      data-place={place}
      onDragEnter={drag}
      onDragOver={drag}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          drag(event);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        composer.current?.addFiles(event.dataTransfer.files);
      }}
    >
      {side && (
        <QuoteTarget onQuote={(text) => composer.current?.quote(text)} />
      )}
      {!empty && (
        <ChatHeader
          chat={chat}
          side={side}
          project={project}
          problem={
            project && status.error !== null ? explain(status.error) : null
          }
          onOpen={onOpen}
          onLeave={code || busy ? undefined : () => onSelect(null)}
          code={code}
        />
      )}
      {!empty && !side && (
        <ChapterRail
          chat={chat}
          scroller={scroller}
          onGo={(id) => void goTo(id)}
          onOlder={() => void loadOlder()}
        />
      )}
      {!empty && (
        <div
          ref={scroller}
          className="gx-scroll gx-thread"
          tabIndex={-1}
          onScroll={(event) => {
            const element = event.currentTarget;
            const distance =
              element.scrollHeight - element.scrollTop - element.clientHeight;
            pinned.current =
              distance < 60 ||
              (pinned.current && element.scrollTop >= lastTop.current);
            lastTop.current = element.scrollTop;
            setAway(distance > 240);
          }}
        >
          <div className="gx-column">
            {chat.hasMore && chat.load === "ready" && (
              <Button
                tone="plain"
                className="gx-older"
                busy={older}
                onClick={() => void loadOlder()}
              >
                {t("Show earlier messages", "Показать более ранние")}
              </Button>
            )}
            {from && !chat.hasMore && chat.load === "ready" && (
              <p className="gx-forked">
                <Icon name="fork" />
                {t("Forked from", "Ветка чата")}{" "}
                <button
                  type="button"
                  onClick={() =>
                    openChat({
                      id: from.id,
                      title: from.title,
                      projectId: null,
                    })
                  }
                >
                  {from.title || t("New chat", "Новый чат")}
                </button>
              </p>
            )}
            {chat.load === "loading" && !chat.messages.length && (
              <Loading rows={3} shape="chat" />
            )}
            {chat.load === "failed" && (
              <div className="gx-error" role="alert">
                <p>
                  {code
                    ? t(
                        "Could not load the task.",
                        "Не удалось загрузить задачу.",
                      )
                    : t(
                        "Could not load the chat.",
                        "Не удалось загрузить чат.",
                      )}
                </p>
                <Button icon="retry" onClick={() => void chats.load(chatKey)}>
                  {t("Try again", "Повторить")}
                </Button>
              </div>
            )}
            {turns.map((turn, index) => {
              const { message } = turn;
              return turn.kind === "answer" ? (
                <Answer
                  key={turn.key}
                  chatKey={chatKey}
                  message={message}
                  earlier={turn.earlier}
                  asked={turn.asked}
                  spent={turn.spent}
                  last={message === last}
                  side={side}
                  project={project}
                  parts={parts}
                  steps={steps}
                  chapter={chat.marks.chapters.some(
                    (item) => item.messageId === message.id,
                  )}
                  rating={chat.marks.ratings[message.id ?? ""] ?? null}
                  onRetry={retry}
                  onAgain={again}
                  onSuggestion={suggest}
                  onStartPlan={startPlan}
                  onChangePlan={change}
                  work={plans.work.get(message.key)}
                  moved={plans.moved.has(message.key)}
                />
              ) : (
                <UserMessage
                  key={message.key}
                  chatKey={chatKey}
                  message={message}
                  before={turns[index - 1]?.message.id ?? null}
                  onAgain={suggest}
                  onEdit={change}
                />
              );
            })}
            <QueuedMessages
              chatKey={chatKey}
              items={queued}
              onEdit={(draft) => composer.current?.merge(draft)}
            />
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
                    startPlan(
                      t("Start working on the plan.", "Начинай по плану."),
                    );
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
        {empty && !side && <HomeOrb />}
        {empty && (
          <h1 className="gx-greeting">
            {side
              ? t("A quick question?", "Быстрый вопрос?")
              : code
                ? t("What needs to be done?", "Что нужно сделать?")
                : space
                  ? space.name
                  : t("What are we working on?", "Чем займёмся?")}
          </h1>
        )}
        {!empty && (
          <button
            type="button"
            className="gx-to-bottom"
            data-visible={away}
            tabIndex={away ? 0 : -1}
            aria-label={t("To the latest message", "К последнему сообщению")}
            onClick={toBottom}
          >
            <Icon name="arrowDown" />
          </button>
        )}
        <BrowserStrip chatKey={chatKey} />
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
        {(!side || project) && (
          <CodeBar
            chatKey={side ? null : chatKey}
            projects={projects}
            project={project}
            parts={parts}
            status={status.data}
            chat={
              code
                ? undefined
                : {
                    busy,
                    space,
                    onSpace: (id) => {
                      if (chat.conversationId)
                        void changeConversation(chat.conversationId, {
                          projectId: id,
                        });
                      else chats.place(chatKey, id);
                    },
                  }
            }
            onParts={(next) => {
              if (!project) return;
              for (const part of next)
                if (!projects.some((item) => item.id === part.id))
                  onChange(part);
              keepParts(
                project.id,
                next.map((part) => part.id),
              );
            }}
            onCreate={onCreate}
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
        )}
        <Composer
          key={chatKey}
          ref={composer}
          chatKey={chatKey}
          draft={chats.draft(chatKey)}
          modes={project === null}
          actions={actions}
          loadFiles={
            project && folder
              ? async () => {
                  const lists = await Promise.all([
                    codeApi.files(folder),
                    ...named(project, parts)
                      .filter((part) => part.project.trusted)
                      .map(async (part) =>
                        (await codeApi.files(part.project.id)).map(
                          (path) => `${part.name}:${path}`,
                        ),
                      ),
                  ]);
                  return lists.flat();
                }
              : undefined
          }
          onFolder={project || side ? undefined : onOpen}
          waiting={() => {
            const now = codeStore.pending(chatKey);
            const known = codeStore.get(chatKey);
            return (
              now !== null &&
              now.actions.some(
                (action, index) =>
                  needsApproval(
                    action,
                    known?.project
                      ? targetOf(known.project, known.extra, action).mode
                      : "ask",
                  ) &&
                  (known?.steps[stepKey(now.message, index)]?.state ??
                    "waiting") === "waiting",
              )
            );
          }}
          leading={
            <>
              {(code || project) && (
                <AccessPicker
                  mode={mode}
                  folder={project !== null}
                  onChange={(next) => void access(next)}
                />
              )}
              {file && !project && (
                <Chip
                  icon={kinds[file.kind].icon}
                  tint={kinds[file.kind].tint}
                  title={t("Unlink the file", "Отвязать файл от чата")}
                  onRemove={() => artifacts.link(chatKey, null)}
                >
                  {file.title || kinds[file.kind].name}
                </Chip>
              )}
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
                : side
                  ? t("Ask a quick question", "Задайте быстрый вопрос")
                  : !empty
                    ? occupied
                      ? t(
                          `${queueKey} to add to the queue`,
                          `${queueKey}: добавить в очередь`,
                        )
                      : code || project
                        ? t(
                            "What next? @ for files, / for actions",
                            "Что дальше? @ файлы, / действия",
                          )
                        : file
                          ? t(
                              "What should change in the file?",
                              "Что изменить в файле?",
                            )
                          : t(
                              "Ask a follow-up, / for actions",
                              "Спросите ещё, / действия",
                            )
                    : file && !project
                      ? kinds[file.kind].ask
                      : code
                        ? t(
                            "Describe a task. @ for files, / for actions",
                            "Опишите задачу. @ файлы, / действия",
                          )
                        : t("Ask anything", "Спросите что угодно")
          }
          running={running}
          busy={occupied}
          stopping={chat.stopping}
          blocked={
            !settled || chat.load === "loading" || chat.load === "failed"
          }
          onDraft={(draft) => chats.saveDraft(chatKey, draft)}
          onStop={() => void chats.stop(chatKey)}
          onSend={(draft) => {
            void send(draft);
            return true;
          }}
        />
        {empty && place === "chat" && !project && !space && <Continue />}
        {empty &&
          place === "chat" &&
          !project &&
          !space &&
          conversations?.length === 0 && (
            <Welcome onExample={(text) => composer.current?.fill(text)} />
          )}
      </div>
      {dragging && (
        <div className="gx-drop">
          {t("Drop files here", "Отпустите файлы здесь")}
        </div>
      )}
    </section>
  );
}
