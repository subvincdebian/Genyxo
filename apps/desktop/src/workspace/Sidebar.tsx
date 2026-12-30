import {
  memo,
  useMemo,
  useEffect,
  useRef,
  useCallback,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type ReactNode,
} from "react";
import { useRunning, useWorkspace, type View } from "./app-context";
import { useArtifactKinds } from "./artifact-kinds";
import { artifactKinds } from "./artifact-types";
import { AccountCard } from "./AccountCard";
import { CreateMenu } from "./CreateMenu";
import { TaskMenu } from "./TaskMenu";
import { signal } from "./signals";
import { SidebarMenu } from "./SidebarMenu";
import { filterGroup } from "./catalog-filters";
import { useChatActions } from "./chat-actions";
import {
  dateGroup,
  groupChats,
  nestForks,
  plainView,
  viewChats,
  type DateGroup,
  type ListView,
} from "./chat-list";
import { ChatMenu, newSectionId } from "./ChatMenu";
import { currentCodeTask } from "./Code";
import { codeApi, type CodeProject } from "./code-api";
import { codeStore, waitingTasks } from "./code-instance";
import { isTask, NO_FOLDER } from "./code-store";
import type { ChatSection, Conversation } from "./contracts";
import { NameDialog } from "./NameDialog";
import { usePreferences } from "./preferences-context";
import { withKey } from "./shortcuts";
import { isMainWindow } from "./windows";
import {
  Button,
  FilterMenu,
  Icon,
  IconButton,
  Loading,
  Menu,
  ProjectGlyph,
  useFeedback,
  type IconName,
  type MenuEntry,
  type PopoverHandle,
} from "./ui";
import {
  arrangeSidebar,
  mergeSidebar,
  type SidebarLayout,
  type SidebarPage,
} from "./sidebar-layout";
import {
  keepFolded,
  keepLayout,
  keepListView,
  useFolded,
  useListView,
  useSidebarLayout,
} from "./local-marks";
import { api } from "./api";
import { ArrangeDialog } from "./ArrangeDialog";
import { useRemote } from "./use-remote";
import { keyText } from "./platform";

const dragType = "application/x-genyxo-chat";

const ConversationRow = memo(function ConversationRow({
  conversation,
  current,
  running,
  waiting,
  fork,
}: {
  conversation: Conversation;
  current: boolean;
  running: boolean;
  waiting: boolean;
  fork: boolean;
}) {
  const { t } = usePreferences();
  const { changeConversation, chats } = useWorkspace();
  const { open } = useChatActions();
  const [renaming, setRenaming] = useState(false);
  const menu = useRef<PopoverHandle>(null);
  const opened = chats.find(conversation.id);
  const title =
    conversation.title ||
    (opened && chats.get(opened)?.title) ||
    t("New chat", "Новый чат");
  const unread = conversation.unread && !current;
  return (
    <li
      className={`gx-row${fork ? " is-fork" : ""}`}
      data-current={current || undefined}
      data-unread={unread || undefined}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(dragType, String(conversation.id));
        event.dataTransfer.effectAllowed = "move";
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        menu.current?.openAt(event.clientX, event.clientY);
      }}
    >
      <button
        type="button"
        className="gx-row-main"
        aria-current={current ? "page" : undefined}
        title={title}
        onClick={() => open(conversation)}
      >
        <span>{title}</span>
        {running && (
          <span
            className="gx-pulse"
            role="img"
            aria-label={t("Answering", "Отвечает")}
          />
        )}
        {waiting && !running && (
          <span
            className="gx-pulse is-waiting"
            role="img"
            aria-label={t("Waiting for you", "Ждёт вас")}
            title={t("Waiting for you", "Ждёт вас")}
          />
        )}
        {unread && !running && !waiting && (
          <i
            className="gx-dot"
            role="img"
            aria-label={t("Unread", "Не прочитано")}
          />
        )}
      </button>
      <ChatMenu
        chat={conversation}
        className="gx-row-more"
        label={t(`Actions: ${title}`, `Действия: ${title}`)}
        trigger={<Icon name="more" />}
        handle={menu}
        onRename={() => setRenaming(true)}
      />
      {renaming && (
        <NameDialog
          title={t("Rename chat", "Переименовать чат")}
          value={conversation.title}
          onClose={() => setRenaming(false)}
          onSave={(name) =>
            void changeConversation(conversation.id, { title: name })
          }
        />
      )}
    </li>
  );
});

function Group({
  id,
  title,
  folded,
  items,
  extra,
  onFold,
  onDrop,
  children,
}: {
  id: string;
  title: string;
  folded: boolean;
  items: readonly MenuEntry[];
  extra?: ReactNode;
  onFold: () => void;
  onDrop?: (id: number) => void;
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const [over, setOver] = useState(false);
  const menu = useRef<PopoverHandle>(null);
  const accepts = (event: DragEvent) =>
    onDrop !== undefined && event.dataTransfer.types.includes(dragType);
  return (
    <section
      className="gx-group"
      data-folded={folded || undefined}
      data-over={over || undefined}
      onDragOver={(event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver(false);
      }}
      onDrop={(event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        setOver(false);
        const chat = Number(event.dataTransfer.getData(dragType));
        if (chat) onDrop?.(chat);
      }}
    >
      <header
        onContextMenu={(event) => {
          event.preventDefault();
          menu.current?.openAt(event.clientX, event.clientY);
        }}
      >
        <h2>
          <button
            type="button"
            aria-expanded={!folded}
            aria-controls={`gx-group-${id}`}
            onClick={onFold}
          >
            <span>{title}</span>
            <Icon name="down" />
          </button>
        </h2>
        {extra}
        <Menu
          handle={menu}
          className="gx-icon-button"
          label={t(`Section actions: ${title}`, `Действия раздела: ${title}`)}
          title={t("Actions", "Действия")}
          trigger={<Icon name="more" />}
          items={items}
        />
      </header>
      <div id={`gx-group-${id}`} className="gx-group-body" inert={folded}>
        <div>{children}</div>
      </div>
    </section>
  );
}

function ModeSwitch({
  code,
  onChange,
}: {
  code: boolean;
  onChange: (code: boolean) => void;
}) {
  const { t } = usePreferences();
  return (
    <div
      className="gx-mode-switch"
      role="group"
      aria-label={t("Mode", "Режим")}
      data-code={code}
    >
      <button
        type="button"
        aria-label="Genyxo"
        title="Genyxo"
        aria-pressed={!code}
        onClick={() => onChange(false)}
      >
        <Icon name="chat" />
      </button>
      <button
        type="button"
        aria-label="Code"
        title="Code"
        aria-pressed={code}
        onClick={() => onChange(true)}
      >
        <Icon name="code" />
      </button>
    </div>
  );
}

export function Sidebar({
  onSearch,
  onHide,
  onNavigate,
  onMode,
  menu,
}: {
  onSearch: () => void;
  onHide: () => void;
  onNavigate: () => void;
  onMode: (code: boolean) => void;
  menu: ReactNode;
}) {
  const { t } = usePreferences();
  const workspace = useWorkspace();
  const {
    view,
    navigate,
    newChat,
    conversations,
    conversationsFailed,
    hasMoreConversations,
    loadMoreConversations,
    refreshConversations,
    chats,
    projects,
    sections,
    saveSections,
    changeConversation,
  } = workspace;
  const { report } = useFeedback();
  const layout = useSidebarLayout();
  const [editing, setEditing] = useState(false);
  const running = useRunning();
  const { code, createFile } = workspace;
  const allRecords = useSyncExternalStore(codeStore.subscribe, codeStore.tasks);
  const records = useMemo(() => allRecords.filter(isTask), [allRecords]);
  const shape = useListView();
  const folded = useFolded();
  const [naming, setNaming] = useState<ChatSection | "new" | null>(null);
  const loadArchive = useCallback(
    () =>
      shape.status === "archived"
        ? api.conversations({ archived: true, limit: 100 })
        : Promise.resolve(null),
    [shape.status],
  );
  const archive = useRemote(loadArchive);
  const { reload: reloadArchive } = archive;
  const loadTasks = useCallback(
    () => (shape.scheduled === "hidden" ? api.tasks() : Promise.resolve(null)),
    [shape.scheduled],
  );
  const tasks = useRemote(loadTasks);
  const waiting = useSyncExternalStore(codeStore.subscribe, waitingTasks);
  const waitingIds = new Set(waiting.split(",").map(Number));
  const [folders, setFolders] = useState<readonly CodeProject[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const space = useRef<PopoverHandle>(null);
  const loading = useRef(false);
  const openId = useSyncExternalStore(chats.subscribe, () => {
    const key =
      view.page === "chat"
        ? view.key
        : view.page === "code"
          ? (view.task ?? currentCodeTask())
          : null;
    return (key && chats.get(key)?.conversationId) || null;
  });

  useEffect(() => {
    void reloadArchive();
  }, [conversations, reloadArchive]);

  useEffect(() => {
    if (!code) return;
    let current = true;
    codeApi.projects().then(
      (items) => current && setFolders(items),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [code, records]);

  const known = new Set(conversations?.map((item) => item.id));
  const wantsMore =
    hasMoreConversations &&
    (!code || records.some((item) => !known.has(item.conversationId)));

  useEffect(() => {
    const target = end.current;
    if (!target || !wantsMore) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting || loading.current) return;
      loading.current = true;
      void loadMoreConversations()
        .catch(() => {})
        .finally(() => {
          loading.current = false;
        });
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [conversations, wantsMore, loadMoreConversations]);

  const go = (next: View) => {
    navigate(next);
    onNavigate();
  };
  const create = () => {
    if (code) navigate({ page: "code", task: chats.create(null, "code-") });
    else newChat();
    onNavigate();
  };
  const pages: Readonly<
    Record<SidebarPage, Readonly<{ icon: IconName; label: string }>>
  > = {
    scheduled: { icon: "clock", label: t("Scheduled", "По расписанию") },
    projects: { icon: "folder", label: t("Projects", "Проекты") },
    library: { icon: "library", label: t("Library", "Библиотека") },
    plugins: { icon: "plugin", label: t("Plugins", "Плагины") },
  };
  const arranged = arrangeSidebar(layout);
  const kinds = useArtifactKinds();
  const saveLayout = (next: SidebarLayout) => {
    const previous = layout;
    keepLayout(next);
    void api.savePreferences({ sidebar: next }).catch((error: unknown) => {
      keepLayout(previous);
      report(error, () => saveLayout(next));
    });
  };
  const folderOf = new Map(
    records.map((item) => [item.conversationId, item.projectId]),
  );
  const archived = shape.status === "archived";
  const planned = new Set(
    tasks.data?.items.flatMap((task) => task.conversationId ?? []),
  );
  const shown = ((archived ? archive.data?.items : conversations) ?? []).filter(
    (item) => folderOf.has(item.id) === code,
  );
  const sectionIds = new Set(sections.map((section) => section.id));
  const placed = (item: Conversation) =>
    !archived && item.section !== null && sectionIds.has(item.section);
  const pinned = archived ? [] : shown.filter((item) => item.pinned);
  const favorites = (projects ?? []).filter(
    (item) => item.pinned && !item.archived,
  );
  const now = Date.now();
  const recent = viewChats(
    shown.filter((item) => archived || (!item.pinned && !placed(item))),
    shape,
    planned,
    now,
  );
  const dates: Readonly<Record<DateGroup, string>> = {
    today: t("Today", "Сегодня"),
    yesterday: t("Yesterday", "Вчера"),
    week: t("Last 7 days", "За 7 дней"),
    month: t("Last 30 days", "За 30 дней"),
    older: t("Earlier", "Ранее"),
  };
  const grouped = code
    ? groupChats(recent, (item) => folderOf.get(item.id) ?? "").map(
        ({ key, items }) => ({
          id: `folder-${key}`,
          title:
            folders.find((folder) => folder.id === key)?.name ??
            (key === NO_FOLDER
              ? t("No folder", "Без папки")
              : t("Tasks", "Задачи")),
          items,
        }),
      )
    : [
        {
          id: "recent",
          title: archived ? t("Archive", "Архив") : t("Recent", "Недавние"),
          items: recent,
        },
      ];
  const filtered = JSON.stringify(shape) !== JSON.stringify(plainView);
  const reshape = (patch: Partial<ListView>) =>
    keepListView({ ...shape, ...patch });
  const filters = [
    filterGroup(
      t("Status", "Статус"),
      shape.status,
      [
        ["active", t("Active", "Активные")],
        ["archived", t("Archived", "В архиве")],
      ],
      (status) => reshape({ status }),
    ),
    filterGroup(
      t("Last activity", "Последняя активность"),
      shape.period,
      [
        ["all", t("Any time", "За всё время")],
        ["day", t("Last 24 hours", "За сутки")],
        ["week", t("Last 7 days", "За 7 дней")],
        ["month", t("Last 30 days", "За 30 дней")],
      ],
      (period) => reshape({ period }),
    ),
    filterGroup(
      t("Scheduled", "По расписанию"),
      shape.scheduled,
      [
        ["shown", t("Show", "Показывать")],
        ["hidden", t("Hide", "Скрывать")],
      ],
      (scheduled) => reshape({ scheduled }),
    ),
    ...(code
      ? []
      : [
          filterGroup(
            t("Group by", "Группировка"),
            shape.group,
            [
              ["none", t("None", "Без групп")],
              ["date", t("Date", "По дате")],
              ["project", t("Project", "По проектам")],
            ],
            (group) => reshape({ group }),
          ),
        ]),
    filterGroup(
      t("Sort by", "Сортировка"),
      shape.order,
      [
        ["activity", t("Last activity", "По активности")],
        ["created", t("Date created", "По дате создания")],
        ["name", t("Name", "По названию")],
      ],
      (order) => reshape({ order }),
    ),
  ];
  const groupIds = [
    "projects",
    "pinned",
    ...sections.map((section) => `section-${section.id}`),
    ...grouped.map((group) => group.id),
  ];
  const fold = (id: string) => {
    const next = new Set(folded);
    if (!next.delete(id)) next.add(id);
    keepFolded(next);
  };
  const common = (id: string): readonly MenuEntry[] => [
    {
      label: t("New section…", "Новый раздел…"),
      icon: "plus",
      disabled: sections.length >= 30,
      onSelect: () => setNaming("new"),
    },
    {
      label: t("Collapse others", "Свернуть остальные"),
      icon: "shrink",
      onSelect: () => keepFolded(groupIds.filter((item) => item !== id)),
    },
  ];
  const place = (id: number, patch: Parameters<typeof changeConversation>[1]) =>
    void changeConversation(id, patch);
  const list = (items: readonly Conversation[]) => (
    <ul onClick={onNavigate}>
      {nestForks(items).map(({ item, fork }) => (
        <ConversationRow
          key={item.id}
          conversation={item}
          current={item.id === openId}
          running={running.has(item.id)}
          waiting={waitingIds.has(item.id)}
          fork={fork}
        />
      ))}
    </ul>
  );
  const inner = (items: readonly Conversation[]) => {
    if (code || shape.group === "none") return list(items);
    const parts =
      shape.group === "date"
        ? groupChats(items, (item) => dateGroup(item, now)).map((part) => ({
            title: dates[part.key],
            items: part.items,
          }))
        : groupChats(items, (item) => item.projectId).map((part) => ({
            title:
              projects?.find((project) => project.id === part.key)?.name ??
              t("No project", "Без проекта"),
            items: part.items,
          }));
    return parts.map((part) => (
      <div key={part.title} role="group" aria-label={part.title}>
        <h3>{part.title}</h3>
        {list(part.items)}
      </div>
    ));
  };

  return (
    <nav
      className="gx-sidebar"
      aria-label={t("Navigation", "Навигация")}
      onContextMenu={(event) => {
        if (
          event.isDefaultPrevented() ||
          !(event.target instanceof Element) ||
          event.target.closest("dialog, [popover], header, footer")
        )
          return;
        event.preventDefault();
        space.current?.openAt(event.clientX, event.clientY);
      }}
    >
      <header>
        {menu}
        <IconButton
          icon="sidebar"
          label={withKey(t("Hide sidebar", "Скрыть панель"), "sidebar")}
          onClick={onHide}
        />
        <IconButton
          icon="back"
          label={t("Back", "Назад")}
          disabled={!workspace.back}
          onClick={() => workspace.back?.()}
        />
        <IconButton
          icon="forward"
          label={t("Forward", "Вперёд")}
          disabled={!workspace.forward}
          onClick={() => workspace.forward?.()}
        />
        <span className="gx-grow" />
        <ModeSwitch code={code} onChange={onMode} />
      </header>
      <div className="gx-sections">
        <button
          type="button"
          className="gx-nav"
          title={keyText("Ctrl+N")}
          aria-current={
            (view.page === "chat" || view.page === "code") && openId === null
              ? "page"
              : undefined
          }
          onClick={create}
        >
          <Icon name="compose" />
          {code ? t("New task", "Новая задача") : t("New chat", "Новый чат")}
        </button>
        <button
          type="button"
          className="gx-nav"
          title={keyText("Ctrl+K")}
          onClick={onSearch}
        >
          <Icon name="search" />
          {t("Search", "Поиск")}
        </button>
        {arranged.shown.map((page) => {
          const row = (
            <button
              key={page}
              type="button"
              className="gx-nav"
              aria-current={
                (view.page === page && openId === null) ||
                (view.page === "project" && page === "projects")
                  ? "page"
                  : undefined
              }
              onClick={() => go({ page })}
            >
              <Icon name={pages[page].icon} />
              {pages[page].label}
            </button>
          );
          const add =
            page === "library" ? (
              <CreateMenu className="gx-nav-plus" onCreate={onNavigate} />
            ) : page === "scheduled" ? (
              <TaskMenu className="gx-nav-plus" onCreate={onNavigate} />
            ) : page === "projects" ? (
              <button
                type="button"
                className="gx-nav-plus"
                aria-label={t("Create project", "Создать проект")}
                onClick={() => {
                  go({ page });
                  signal("project");
                }}
              >
                <Icon name="plus" />
              </button>
            ) : null;
          return add ? (
            <div key={page} className="gx-nav-with">
              {row}
              {add}
            </div>
          ) : (
            row
          );
        })}
        <Menu
          className="gx-nav gx-nav-more"
          label={t("More", "Ещё")}
          trigger={
            <>
              <Icon name="more" />
              {t("More", "Ещё")}
            </>
          }
          items={[
            ...arranged.hidden.map((page) => ({
              label: pages[page].label,
              icon: pages[page].icon,
              onSelect: () => go({ page }),
            })),
            ...(arranged.hidden.length ? (["-"] as const) : []),
            ...(arranged.hidden.includes("library")
              ? artifactKinds.map((kind) => ({
                  label: kinds[kind].create,
                  icon: kinds[kind].icon,
                  tint: kinds[kind].tint,
                  onSelect: () => {
                    createFile(kind);
                    onNavigate();
                  },
                }))
              : []),
            ...(isMainWindow
              ? [
                  {
                    label: t("Record a meeting", "Записать встречу"),
                    icon: "record" as const,
                    onSelect: () => signal("meeting"),
                  },
                ]
              : []),
            {
              label: t("Skills", "Навыки"),
              icon: "spark" as const,
              onSelect: () => go({ page: "plugins", tab: "skills" }),
            },
            "-" as const,
            {
              label: t("Edit sidebar…", "Настроить панель…"),
              icon: "pencil" as const,
              onSelect: () => setEditing(true),
            },
          ]}
        />
        {editing && (
          <ArrangeDialog
            title={t("Edit sidebar", "Настройка панели")}
            note={t(
              "Choose what stays and drag to reorder. The rest is in More.",
              "Отметьте, что оставить, и перетащите в нужном порядке. Остальное будет в «Ещё».",
            )}
            items={pages}
            order={arranged.order}
            hidden={arranged.hidden}
            onSave={(order, hidden) =>
              saveLayout(mergeSidebar(layout, order, hidden))
            }
            onClose={() => setEditing(false)}
          />
        )}
      </div>
      <div className="gx-history">
        {conversations === null && !conversationsFailed && (
          <Loading rows={9} shape="nav" />
        )}
        {favorites.length > 0 && (
          <Group
            id="projects"
            title={t("Projects", "Проекты")}
            folded={folded.has("projects")}
            items={common("projects")}
            onFold={() => fold("projects")}
          >
            <ul>
              {favorites.map((project) => {
                const current =
                  view.page === "project" && view.id === project.id;
                return (
                  <li
                    key={project.id}
                    className="gx-row"
                    data-current={current || undefined}
                  >
                    <button
                      type="button"
                      className="gx-row-main"
                      aria-current={current ? "page" : undefined}
                      title={project.name}
                      onClick={() => go({ page: "project", id: project.id })}
                    >
                      <ProjectGlyph icon={project.icon} color={project.color} />
                      <span>{project.name}</span>
                      {project.unread && (
                        <i
                          className="gx-dot"
                          role="img"
                          aria-label={t("Unread", "Не прочитано")}
                        />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Group>
        )}
        {pinned.length > 0 && (
          <Group
            id="pinned"
            title={t("Pinned", "Закреплённые")}
            folded={folded.has("pinned")}
            items={common("pinned")}
            onFold={() => fold("pinned")}
            onDrop={(id) => place(id, { pinned: true })}
          >
            {list(pinned)}
          </Group>
        )}
        {!archived &&
          sections.map((section) => {
            const id = `section-${section.id}`;
            const items = shown.filter(
              (item) => !item.pinned && item.section === section.id,
            );
            if (code && !items.length) return null;
            return (
              <Group
                key={id}
                id={id}
                title={section.name}
                folded={folded.has(id)}
                items={[
                  {
                    label: t("Rename section…", "Переименовать раздел…"),
                    icon: "pencil",
                    onSelect: () => setNaming(section),
                  },
                  ...common(id),
                  "-",
                  {
                    label: t("Delete section", "Удалить раздел"),
                    icon: "trash",
                    danger: true,
                    hint: t("Chats will stay", "Чаты останутся"),
                    onSelect: () =>
                      void saveSections(
                        sections.filter((item) => item.id !== section.id),
                      ).catch(() => {}),
                  },
                ]}
                onFold={() => fold(id)}
                onDrop={(chat) =>
                  place(chat, { section: section.id, pinned: false })
                }
              >
                {items.length ? (
                  list(items)
                ) : (
                  <p className="gx-group-note">
                    {t("Drag chats here", "Перетащите сюда чаты")}
                  </p>
                )}
              </Group>
            );
          })}
        {conversations !== null &&
          grouped.map((group, index) => (
            <Group
              key={group.id}
              id={group.id}
              title={group.title}
              folded={folded.has(group.id)}
              items={common(group.id)}
              extra={
                index === 0 && (
                  <FilterMenu
                    groups={filters}
                    name={t("Filter chats", "Фильтр чатов")}
                  />
                )
              }
              onFold={() => fold(group.id)}
              onDrop={
                code || archived
                  ? undefined
                  : (chat) => place(chat, { section: null, pinned: false })
              }
            >
              {inner(group.items)}
              {!group.items.length && (filtered || archived) && (
                <div className="gx-group-note">
                  <p>
                    {archived && archive.loading
                      ? t("Loading", "Загружаю")
                      : t("No such chats", "Таких чатов нет")}
                  </p>
                  <button type="button" onClick={() => keepListView(plainView)}>
                    {t("Reset filter", "Сбросить фильтр")}
                  </button>
                </div>
              )}
            </Group>
          ))}
        {code && filtered && !grouped.length && (
          <div className="gx-group-note">
            <p>{t("No such tasks", "Таких задач нет")}</p>
            <button type="button" onClick={() => keepListView(plainView)}>
              {t("Reset filter", "Сбросить фильтр")}
            </button>
          </div>
        )}
        {code && !filtered && conversations !== null && shown.length === 0 && (
          <p className="gx-history-note">
            {t("Your tasks will appear here.", "Здесь появятся ваши задачи.")}
          </p>
        )}
        {naming && (
          <NameDialog
            title={
              naming === "new"
                ? t("New section", "Новый раздел")
                : t("Rename section", "Переименовать раздел")
            }
            value={naming === "new" ? "" : naming.name}
            onClose={() => setNaming(null)}
            onSave={(value) => {
              const name = value.slice(0, 60);
              void saveSections(
                naming === "new"
                  ? [...sections, { id: newSectionId(), name }]
                  : sections.map((item) =>
                      item.id === naming.id ? { ...item, name } : item,
                    ),
              ).catch(() => {});
            }}
          />
        )}
        {conversationsFailed && (
          <div className="gx-history-note">
            <p>{t("Chats did not load.", "Чаты не загрузились.")}</p>
            <Button onClick={() => void refreshConversations()}>
              {t("Try again", "Повторить")}
            </Button>
          </div>
        )}
        <div ref={end} />
      </div>
      <SidebarMenu
        handle={space}
        code={code}
        shape={shape}
        full={sections.length >= 30}
        folded={groupIds.every((id) => folded.has(id))}
        open={!groupIds.some((id) => folded.has(id))}
        onCreate={create}
        onSection={() => setNaming("new")}
        onGroup={(group) => reshape({ group })}
        onFold={(all) => keepFolded(all ? groupIds : [])}
      />
      <footer>
        <AccountCard />
      </footer>
    </nav>
  );
}
