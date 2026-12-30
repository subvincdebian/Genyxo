import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  activityParts,
  arrangeActivity,
  movePart,
  shiftPart,
  type ActivityPart,
} from "./activity-layout";
import {
  Agents,
  Connectors,
  Results,
  Sources,
  useAgents,
  useChatPlugins,
  useResults,
} from "./ActivityParts";
import { useChat, useWorkspace } from "./app-context";
import { ArrangeDialog } from "./ArrangeDialog";
import { chatSources } from "./chat-summary";
import { codeApi, type CodeProject, type PullWay } from "./code-api";
import { Branches, FolderActions } from "./CodeBar";
import { useWork, type Work } from "./code-project";
import { CreatePull, Lines } from "./CreatePull";
import { useFinishedSteps } from "./Files";
import { useFolderNotes } from "./folder-notes";
import { InstructionsDialog } from "./Instructions";
import {
  keepActivityFolded,
  keepActivityLayout,
  useActivityFolded,
  useActivityLayout,
} from "./local-marks";
import { openExternal } from "./Markdown";
import { MemoryDialog } from "./Memories";
import { PhoneDialog } from "./PhoneLink";
import { stopPhone, usePhone } from "./phone-link";
import { usePreferences } from "./preferences-context";
import { signal } from "./signals";
import { isRunning, useTasks } from "./task-board";
import {
  Button,
  Icon,
  IconButton,
  Loading,
  Menu,
  Popover,
  Problem,
  Spinner,
  Switch,
  type IconName,
} from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";

const noPlugins: readonly string[] = [];
const wayKey = "genyxo.desktop.pull-way.v1";
const readWay = (): PullWay => {
  const saved = localStorage.getItem(wayKey);
  return saved === "draft" || saved === "manual" ? saved : "open";
};

function Line({
  icon,
  label,
  note,
  onClick,
}: {
  icon: IconName;
  label: string;
  note?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="gx-line" onClick={onClick}>
      <Icon name={icon} />
      <span>{label}</span>
      {note && <small>{note}</small>}
    </button>
  );
}

function Place({
  work,
  chatKey,
}: {
  work: Work | null;
  chatKey: string | null;
}) {
  const { t } = usePreferences();
  const { conversations } = useWorkspace();
  const chat = useChat(chatKey ?? "");
  const phone = usePhone(chatKey);
  const project = work?.project ?? null;
  const { notes, enabled } = useFolderNotes(project?.id ?? null);
  const [dialog, setDialog] = useState<
    "instructions" | "memory" | "phone" | null
  >(null);
  const close = () => setDialog(null);
  const host = project?.host ?? null;
  const branch = work?.status?.branch;
  const title =
    conversations?.find((item) => item.id === chat?.conversationId)?.title ||
    chat?.title ||
    "Genyxo";
  const remote = t("Phone control", "Управление с телефона");
  return (
    <>
      <div className="gx-line">
        <Icon name={host ? "server" : "computer"} />
        <span>{host ?? t("This computer", "Этот компьютер")}</span>
        {project && !project.trusted && (
          <small>{t("Not trusted yet", "Нет доверия")}</small>
        )}
      </div>
      {project && work ? (
        <Popover
          className="gx-line"
          popupClassName="gx-place-menu"
          label={t(`Folder ${project.name}`, `Папка ${project.name}`)}
          title={project.path}
          trigger={
            <>
              <Icon name="folder" />
              <span>
                {project.name}
                {work.parts.length > 0 && ` +${work.parts.length}`}
                <em> · {project.path}</em>
              </span>
              <Icon name="down" />
            </>
          }
        >
          {(shut) => (
            <FolderActions
              project={project}
              parts={work.parts}
              close={shut}
              onOpen={() => work.act.current.open()}
              onAdd={() => work.act.current.add()}
              onParts={(parts) => work.act.current.parts(parts)}
              onForget={(gone) => work.act.current.forget(gone)}
            />
          )}
        </Popover>
      ) : (
        <Line
          icon="folder"
          label={t("Choose a folder…", "Выбрать папку…")}
          onClick={() => signal("folder")}
        />
      )}
      {project?.trusted && work?.status?.git && (
        <Popover
          className="gx-line"
          popupClassName="gx-place-menu"
          label={t(
            `Branch ${branch ?? "detached"}`,
            `Ветка ${branch ?? "вне ветки"}`,
          )}
          trigger={
            <>
              <Icon name="branch" />
              <span>{branch ?? t("Detached", "Вне ветки")}</span>
              <Icon name="down" />
            </>
          }
        >
          {(shut) => (
            <Branches
              project={project}
              projects={work.projects}
              changed={work.status?.changes.length ?? 0}
              current={branch ?? null}
              close={shut}
              onSwitched={() => work.act.current.switched()}
              onProject={(next) => work.act.current.project(next)}
            />
          )}
        </Popover>
      )}
      <Line
        icon="note"
        label={t("Instructions", "Инструкции")}
        onClick={() => setDialog("instructions")}
      />
      <Line
        icon="memory"
        label={t("Memory", "Память")}
        note={
          project
            ? enabled
              ? String(notes.length || "")
              : t("Off", "Выключена")
            : undefined
        }
        onClick={() => setDialog("memory")}
      />
      {chatKey && (
        <div className="gx-line">
          <Icon name="phone" />
          <button
            type="button"
            disabled={!chat?.conversationId}
            onClick={() => setDialog("phone")}
          >
            {remote}
            <em>
              {!chat?.conversationId
                ? t("After the first message", "После первого сообщения")
                : phone?.paired
                  ? t("Connected", "Подключён")
                  : phone
                    ? t("Waiting for the phone", "Ждём телефон")
                    : null}
            </em>
          </button>
          <Switch
            label={remote}
            checked={phone !== null}
            disabled={!chat?.conversationId}
            onChange={(on) =>
              on ? setDialog("phone") : void stopPhone(chatKey)
            }
          />
        </div>
      )}
      {dialog === "instructions" && (
        <InstructionsDialog project={project} onClose={close} />
      )}
      {dialog === "memory" && <MemoryDialog folder={project} onClose={close} />}
      {dialog === "phone" && chatKey && (
        <PhoneDialog chatKey={chatKey} title={title} onClose={close} />
      )}
    </>
  );
}

function useReview(project: CodeProject | null, version: string) {
  const finished = useFinishedSteps();
  const id = project?.trusted ? project.id : null;
  const load = useCallback(
    async () => (id ? { id, review: await codeApi.review(id) } : null),
    [id],
  );
  const look = useCallback(
    async () =>
      id ? { id, pull: await codeApi.pull(id).catch(() => null) } : null,
    [id],
  );
  const { data: seen, error, reload } = useRemote(load);
  const { data: found, reload: reloadPull } = useRemote(look);
  const data = seen?.id === id ? (seen?.review ?? null) : null;
  const pull = found?.id === id ? (found?.pull ?? null) : null;
  useEffect(() => {
    void reload();
  }, [finished, reload, version]);
  useEffect(() => {
    void reloadPull();
  }, [reloadPull, version]);
  useEffect(() => {
    const focus = () => {
      void reload();
      void reloadPull();
    };
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [reload, reloadPull]);
  const shown =
    id !== null &&
    (error !== null ||
      pull !== null ||
      Boolean(data?.git && (data.files.length || data.commits.length)));
  return { data, error, pull, reload, reloadPull, shown };
}

function Changes({
  project,
  title,
  review,
  onSent,
}: {
  project: CodeProject | null;
  title: string;
  review: ReturnType<typeof useReview>;
  onSent: () => void;
}) {
  const { t } = usePreferences();
  const explain = useExplain();
  const { data, error, pull, reload, reloadPull } = review;
  const [way, setWay] = useState(readWay);
  const [creating, setCreating] = useState(false);
  if (error !== null)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!data) return <Loading rows={1} shape="nav" />;
  const names: Readonly<Record<PullWay, string>> = {
    open: t("Create PR", "Создать PR"),
    draft: t("Create draft PR", "Создать черновик PR"),
    manual: t("Create PR manually", "Создать PR вручную"),
  };
  const states = {
    draft: t("Draft", "Черновик"),
    open: t("Open", "Открыт"),
    closed: t("Closed", "Закрыт"),
    merged: t("Merged", "Влит"),
  };
  const reason = !data.site
    ? t(
        "The folder is not linked to GitHub, GitLab or Bitbucket",
        "Папка не связана с GitHub, GitLab или Bitbucket",
      )
    : !data.files.length && !data.commits.length
      ? t("There is nothing to send yet", "Отправлять пока нечего")
      : undefined;
  const pick = (next: PullWay) => {
    localStorage.setItem(wayKey, next);
    setWay(next);
    setCreating(true);
  };
  const current = pull && pull.state !== "closed" && pull.state !== "merged";
  return (
    <>
      <div className="gx-line gx-changes-line">
        <Icon name="changes" />
        <button type="button" onClick={() => signal("changes")}>
          {data.files.length ? (
            <>
              <Lines added={data.added} removed={data.removed} />
              <em>
                {t(
                  `Files: ${data.files.length}`,
                  `Файлов: ${data.files.length}`,
                )}
              </em>
            </>
          ) : (
            t("No changes", "Без изменений")
          )}
        </button>
        {!current && (
          <span className="gx-split-button" title={reason}>
            <button
              type="button"
              disabled={reason !== undefined}
              onClick={() => setCreating(true)}
            >
              {names[way]}
            </button>
            <Menu
              label={t("How to create the PR", "Как создать PR")}
              disabled={reason !== undefined}
              trigger={<Icon name="down" />}
              items={[
                {
                  label: names.open,
                  checked: way === "open",
                  onSelect: () => pick("open"),
                },
                {
                  label: names.draft,
                  checked: way === "draft",
                  onSelect: () => pick("draft"),
                },
                "-",
                {
                  label: names.manual,
                  hint: t(
                    "Send the branch and finish on the site",
                    "Отправить ветку и закончить на сайте",
                  ),
                  checked: way === "manual",
                  onSelect: () => pick("manual"),
                },
              ]}
            />
          </span>
        )}
      </div>
      {pull && (
        <button
          type="button"
          className="gx-line"
          title={pull.title}
          onClick={() => openExternal(pull.url)}
        >
          <Icon name="pull" />
          <span>
            #{pull.number} {pull.title}
          </span>
          <small className="gx-pull-state" data-state={pull.state}>
            {states[pull.state]}
          </small>
        </button>
      )}
      {creating && project && (
        <CreatePull
          project={project}
          review={data}
          way={way}
          suggested={title}
          onDone={() => {
            onSent();
            void reload();
            void reloadPull();
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}

function Running() {
  const { t } = usePreferences();
  const tasks = useTasks();
  const running = tasks.filter(isRunning);
  const finished = tasks.length - running.length;
  return (
    <>
      {running.slice(0, 4).map((task) => (
        <button
          key={task.id}
          type="button"
          className="gx-line"
          title={task.command}
          onClick={() => signal("tasks")}
        >
          <Spinner />
          <span>{task.title}</span>
        </button>
      ))}
      <Line
        icon="tasks"
        label={
          finished
            ? t(`Finished: ${finished}`, `Завершено: ${finished}`)
            : t("Open the list", "Открыть список")
        }
        onClick={() => signal("tasks")}
      />
    </>
  );
}

function Activity({ chatKey }: { chatKey: string }) {
  const { t } = usePreferences();
  const layout = useActivityLayout();
  const folded = useActivityFolded();
  const shownWork = useWork();
  const work = shownWork?.chatKey === chatKey ? shownWork : null;
  const chat = useChat(chatKey);
  const [editing, setEditing] = useState(false);
  const [dragged, setDragged] = useState<ActivityPart | null>(null);
  const [over, setOver] = useState<ActivityPart | null>(null);
  const { order, shown: chosen, hidden } = arrangeActivity(layout);
  const status = work?.status;
  const plugins = useChatPlugins(chat?.marks.plugins ?? noPlugins);
  const review = useReview(
    work?.project ?? null,
    `${status?.branch}:${status?.changes.length}`,
  );
  const tasks = useTasks();
  const agents = useAgents(chat?.conversationId ?? null);
  const results = useResults(chat);
  const messages = chat?.messages;
  const sources = useMemo(() => chatSources(messages ?? []), [messages]);
  const filled: Readonly<Record<ActivityPart, boolean>> = {
    place: true,
    connectors: plugins.items.length > 0,
    changes: review.shown,
    tasks: tasks.length > 0,
    agents: agents.length > 0,
    results: results.length > 0,
    sources: sources.attached.length + sources.sites.length > 0,
  };
  const shown = chosen.filter((id) => filled[id]);
  const parts: Readonly<
    Record<ActivityPart, Readonly<{ icon: IconName; label: string }>>
  > = {
    place: { icon: "computer", label: t("Environment", "Окружение") },
    connectors: { icon: "plugin", label: t("Connectors", "Коннекторы") },
    changes: { icon: "changes", label: t("Changes", "Изменения") },
    tasks: { icon: "tasks", label: t("Background tasks", "Фоновые задачи") },
    agents: { icon: "agent", label: t("Subagents", "Субагенты") },
    results: { icon: "library", label: t("Results", "Результаты") },
    sources: { icon: "globe", label: t("Sources", "Источники") },
  };
  const save = (
    next: readonly ActivityPart[],
    off: readonly string[] = hidden,
  ) => keepActivityLayout({ order: next, hidden: off });
  const body: Readonly<Record<ActivityPart, () => ReactNode>> = {
    place: () => <Place work={work} chatKey={chatKey} />,
    connectors: () => <Connectors {...plugins} />,
    changes: () => (
      <Changes
        key={work?.project?.id}
        project={work?.project ?? null}
        title={chat?.title ?? ""}
        review={review}
        onSent={() => work?.act.current.switched()}
      />
    ),
    tasks: () => <Running />,
    agents: () => <Agents items={agents} />,
    results: () => <Results items={results} />,
    sources: () => <Sources {...sources} />,
  };
  const drop = (before: ActivityPart) => {
    if (dragged) {
      const down = shown.indexOf(dragged) < shown.indexOf(before);
      const next = shown[shown.indexOf(before) + 1] ?? null;
      save(movePart(order, dragged, down ? next : before));
    }
    setDragged(null);
    setOver(null);
  };
  return (
    <div className="gx-panel gx-activity">
      <div className="gx-panel-body">
        {shown.map((id, index) => {
          const open = !folded.has(id);
          return (
            <section
              key={id}
              data-over={(over === id && dragged !== id) || undefined}
              data-dragged={dragged === id || undefined}
              aria-label={parts[id].label}
              onDragOver={(event) => {
                if (!dragged) return;
                event.preventDefault();
                setOver(id);
              }}
              onDrop={(event) => {
                if (!dragged) return;
                event.preventDefault();
                event.stopPropagation();
                drop(id);
              }}
            >
              <header
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", parts[id].label);
                  setDragged(id);
                }}
                onDragEnd={() => {
                  setDragged(null);
                  setOver(null);
                }}
              >
                <h3>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => {
                      const next = new Set(folded);
                      if (open) next.add(id);
                      else next.delete(id);
                      keepActivityFolded(next);
                    }}
                  >
                    {parts[id].label}
                    <Icon name="down" />
                  </button>
                </h3>
                <Menu
                  className="gx-icon-button"
                  label={t(
                    `Section ${parts[id].label}`,
                    `Раздел ${parts[id].label}`,
                  )}
                  trigger={<Icon name="more" />}
                  items={[
                    {
                      label: t("Move up", "Выше"),
                      disabled: index === 0,
                      onSelect: () => save(shiftPart(order, shown, id, -1)),
                    },
                    {
                      label: t("Move down", "Ниже"),
                      disabled: index === shown.length - 1,
                      onSelect: () => save(shiftPart(order, shown, id, 1)),
                    },
                    {
                      label: t("Hide", "Скрыть"),
                      onSelect: () => save(order, [...hidden, id]),
                    },
                    "-",
                    {
                      label: t("Set up the panel…", "Настроить панель…"),
                      icon: "pencil",
                      onSelect: () => setEditing(true),
                    },
                  ]}
                />
              </header>
              <div className="gx-fold" data-open={open} inert={!open}>
                <div>{body[id]()}</div>
              </div>
            </section>
          );
        })}
        {hidden.length > 0 && (
          <Button
            tone="plain"
            icon="pencil"
            className="gx-activity-more"
            onClick={() => setEditing(true)}
          >
            {t(
              `Hidden sections: ${hidden.length}`,
              `Скрытые разделы: ${hidden.length}`,
            )}
          </Button>
        )}
      </div>
      {editing && (
        <ArrangeDialog
          title={t("Activity panel", "Панель «Активность»")}
          note={t(
            "Choose what stays and drag to reorder.",
            "Отметьте, что оставить, и перетащите в нужном порядке.",
          )}
          items={parts}
          order={order}
          hidden={hidden}
          onSave={(next, off) =>
            save(
              next,
              activityParts.filter((id) => off.has(id)),
            )
          }
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

export function ActivityPane({
  chatKey,
  onClose,
}: {
  chatKey: string;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  return (
    <aside className="gx-pane" aria-label={t("Activity", "Активность")}>
      <IconButton
        icon="close"
        className="gx-pane-close"
        label={t("Close", "Закрыть")}
        onClick={onClose}
      />
      <Activity key={chatKey} chatKey={chatKey} />
    </aside>
  );
}
