import {
  memo,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  useRunning,
  useWorkspace,
  type View,
} from "./app-context";
import { codeTaskOf, currentCodeTask } from "./Code";
import { useConversationMenu } from "./ChatView";
import { codeApi, type CodeProject } from "./code-api";
import { codeStore, waitingTasks } from "./code-instance";
import { NO_FOLDER } from "./code-store";
import type { Conversation } from "./contracts";
import { openExternal } from "./Markdown";
import { NameDialog } from "./NameDialog";
import { usePreferences } from "./preferences-context";
import {
  Button,
  Icon,
  IconButton,
  Loading,
  Menu,
  ProjectGlyph,
  useFeedback,
  type IconName,
} from "./ui";
import { SidebarEditor } from "./SidebarEditor";
import {
  arrangeSidebar,
  type SidebarLayout,
  type SidebarPage,
} from "./sidebar-layout";
import { keepLayout, useSidebarLayout } from "./local-marks";
import { api } from "./api";

const ConversationRow = memo(function ConversationRow({
  conversation,
  current,
  running,
  waiting,
}: {
  conversation: Conversation;
  current: boolean;
  running: boolean;
  waiting: boolean;
}) {
  const { t } = usePreferences();
  const { openConversation, changeConversation, navigate, chats } =
    useWorkspace();
  const [renaming, setRenaming] = useState(false);
  const menu = useConversationMenu(conversation, () => setRenaming(true));
  const opened = chats.find(conversation.id);
  const title =
    conversation.title ||
    (opened && chats.get(opened)?.title) ||
    t("New chat", "Новый чат");
  return (
    <li className="gx-row" data-current={current || undefined}>
      <button
        type="button"
        className="gx-row-main"
        aria-current={current ? "page" : undefined}
        title={title}
        onClick={() =>
          codeTaskOf(conversation.id)
            ? navigate({ page: "code", task: chats.open(conversation) })
            : openConversation(conversation)
        }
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
      </button>
      <Menu
        className="gx-row-more"
        label={t(`Actions: ${title}`, `Действия: ${title}`)}
        title={t("Actions", "Действия")}
        trigger={<Icon name="more" />}
        items={menu}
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
    profile,
    credits,
    openSettings,
    projects,
  } = workspace;
  const { report } = useFeedback();
  const layout = useSidebarLayout();
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    let current = true;
    api.preferences().then(
      ({ sidebar }) => {
        if (current && sidebar.order.length) keepLayout(sidebar);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, []);
  const running = useRunning();
  const { code } = workspace;
  const records = useSyncExternalStore(codeStore.subscribe, codeStore.tasks);
  const waiting = useSyncExternalStore(codeStore.subscribe, waitingTasks);
  const waitingIds = new Set(waiting.split(",").map(Number));
  const [folders, setFolders] = useState<readonly CodeProject[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const loading = useRef(false);
  const openId =
    view.page === "chat"
      ? (chats.get(view.key)?.conversationId ?? null)
      : view.page === "code"
        ? (chats.get(view.task ?? currentCodeTask() ?? "")?.conversationId ??
          null)
        : null;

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
  const pages: Readonly<
    Record<SidebarPage, Readonly<{ icon: IconName; label: string }>>
  > = {
    scheduled: { icon: "clock", label: t("Scheduled", "По расписанию") },
    projects: { icon: "folder", label: t("Projects", "Проекты") },
    library: { icon: "library", label: t("Library", "Библиотека") },
    plugins: { icon: "plugin", label: t("Plugins", "Плагины") },
  };
  const arranged = arrangeSidebar(layout);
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
  const shown =
    conversations?.filter((item) => folderOf.has(item.id) === code) ?? [];
  const pinned = shown.filter((item) => item.pinned);
  const favorites = (projects ?? []).filter(
    (item) => item.pinned && !item.archived,
  );
  const recent = shown.filter((item) => !item.pinned);
  const groups = code
    ? [...new Set(recent.map((item) => folderOf.get(item.id)))].map((id) => ({
        id: id ?? "",
        title:
          folders.find((folder) => folder.id === id)?.name ??
          (id === NO_FOLDER
            ? t("No folder", "Без папки")
            : t("Tasks", "Задачи")),
        items: recent.filter((item) => folderOf.get(item.id) === id),
      }))
    : recent.length > 0
      ? [{ id: "recent", title: t("Recent", "Недавние"), items: recent }]
      : [];
  const list = (items: readonly Conversation[]) => (
    <ul onClick={onNavigate}>
      {items.map((item) => (
        <ConversationRow
          key={item.id}
          conversation={item}
          current={item.id === openId}
          running={running.has(item.id)}
          waiting={code && waitingIds.has(item.id)}
        />
      ))}
    </ul>
  );

  return (
    <nav className="gx-sidebar" aria-label={t("Navigation", "Навигация")}>
      <header>
        {menu}
        <IconButton
          icon="sidebar"
          label={t("Hide sidebar (Ctrl+B)", "Скрыть панель (Ctrl+B)")}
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
          title="Ctrl+N"
          aria-current={
            (view.page === "chat" || view.page === "code") && openId === null
              ? "page"
              : undefined
          }
          onClick={() => {
            if (code)
              navigate({ page: "code", task: chats.create(null, "code-") });
            else newChat();
            onNavigate();
          }}
        >
          <Icon name="compose" />
          {code ? t("New task", "Новая задача") : t("New chat", "Новый чат")}
        </button>
        <button
          type="button"
          className="gx-nav"
          title="Ctrl+K"
          onClick={onSearch}
        >
          <Icon name="search" />
          {t("Search", "Поиск")}
        </button>
        {arranged.shown.map((page) => (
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
        ))}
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
          <SidebarEditor
            layout={layout}
            pages={pages}
            onSave={saveLayout}
            onClose={() => setEditing(false)}
          />
        )}
      </div>
      <div className="gx-history">
        {conversations === null && !conversationsFailed && <Loading rows={9} shape="nav" />}
        {favorites.length > 0 && (
          <section>
            <h2>{t("Projects", "Проекты")}</h2>
            <ul>
              {favorites.map((project) => {
                const current = view.page === "project" && view.id === project.id;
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
          </section>
        )}
        {pinned.length > 0 && (
          <section>
            <h2>{t("Pinned", "Закреплённые")}</h2>
            {list(pinned)}
          </section>
        )}
        {groups.map((group) => (
          <section key={group.id}>
            <h2>{group.title}</h2>
            {list(group.items)}
          </section>
        ))}
        {code && conversations !== null && shown.length === 0 && (
          <p className="gx-history-note">
            {t("Your tasks will appear here.", "Здесь появятся ваши задачи.")}
          </p>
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
      <footer>
        <Menu
          className="gx-account"
          label={t("Account and settings", "Аккаунт и настройки")}
          trigger={
            <>
              <span className="gx-avatar" aria-hidden="true">
                {(profile?.name ?? profile?.email ?? "G")
                  .slice(0, 1)
                  .toUpperCase()}
              </span>
              <span className="gx-account-name">
                {profile?.name ?? profile?.email ?? "Genyxo"}
              </span>
              {credits !== null && (
                <span
                  className="gx-credits"
                  title={t("Credits left", "Остаток кредитов")}
                >
                  {Math.floor(credits).toLocaleString()}
                </span>
              )}
            </>
          }
          items={[
            {
              label: t("Settings", "Настройки"),
              icon: "settings",
              onSelect: () => openSettings("general"),
            },
            {
              label: t("Usage", "Использование"),
              icon: "info",
              onSelect: () => openSettings("usage"),
            },
            {
              label: t("Get help", "Помощь"),
              icon: "help",
              onSelect: () => openExternal("https://genyxo.com/support"),
            },
            "-",
            {
              label: t("Sign out", "Выйти"),
              icon: "person",
              onSelect: () => openSettings("account"),
            },
          ]}
        />
      </footer>
    </nav>
  );
}
