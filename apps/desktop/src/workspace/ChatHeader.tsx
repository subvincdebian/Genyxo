import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useWorkspace } from "./app-context";
import { ChatMenu, type MenuChat } from "./ChatMenu";
import type { Chat } from "./chat-state";
import { codeApi, type CodeProject } from "./code-api";
import { usePreferences } from "./preferences-context";
import { PhoneBadge } from "./PhoneLink";
import { ShareChat } from "./ShareChat";
import { activityKey } from "./shortcuts";
import { sides } from "./side-instance";
import { signal } from "./signals";
import {
  Icon,
  IconButton,
  MenuItems,
  Popover,
  useFeedback,
  type MenuEntry,
} from "./ui";
import { useExplain } from "./use-code-explain";

function Title({
  value,
  editing,
  onEdit,
  onSave,
}: {
  value: string;
  editing: boolean;
  onEdit: (editing: boolean) => void;
  onSave: (title: string) => void;
}) {
  const { t } = usePreferences();
  const [name, setName] = useState(value);
  const canceled = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing) return;
    canceled.current = false;
    setName(value);
    requestAnimationFrame(() => input.current?.select());
  }, [editing, value]);
  if (!editing)
    return (
      <button
        type="button"
        className="gx-title"
        title={t("Rename", "Переименовать")}
        onClick={() => onEdit(true)}
      >
        <span>{value}</span>
      </button>
    );
  return (
    <span className="gx-title is-editing" data-value={name || " "}>
      <input
        ref={input}
        autoFocus
        value={name}
        maxLength={100}
        aria-label={t("Chat name", "Название чата")}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") canceled.current = true;
          else if (event.key !== "Enter") return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        onBlur={() => {
          const next = name.trim();
          if (!canceled.current && next && next !== value) onSave(next);
          onEdit(false);
        }}
      />
    </span>
  );
}

function Device({
  project,
  problem,
  onOpen,
  onLeave,
}: {
  project: CodeProject | null;
  problem: string | null;
  onOpen: () => void;
  onLeave?: () => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const host = project?.host ?? null;
  const name = !project
    ? t("No access to the computer", "Без доступа к компьютеру")
    : (host ?? t("This computer", "Этот компьютер"));
  const state = !project
    ? "off"
    : problem
      ? "problem"
      : project.trusted
        ? "on"
        : "idle";
  const hint = {
    off: t(
      "The chat does not see your files. Choose a folder and the agent will work in it.",
      "Чат не видит ваши файлы. Выберите папку, и агент будет работать в ней.",
    ),
    problem: problem ?? "",
    on: host
      ? t("Connected over SSH", "Подключено по SSH")
      : t("Connected", "Подключено"),
    idle: t(
      "Waiting until you trust the folder",
      "Ждёт, пока вы подтвердите доверие к папке",
    ),
  }[state];
  const modes = {
    ask: t("asks before every step", "спрашивает перед каждым шагом"),
    edits: t("edits without asking", "правит без вопросов"),
    full: t("full access", "полный доступ"),
  };
  return (
    <Popover
      className="gx-icon-button gx-device"
      popupClassName="gx-place-menu"
      label={t(`Device: ${name}`, `Устройство: ${name}`)}
      trigger={
        <>
          <Icon name={host ? "server" : "computer"} />
          <i data-state={state} />
        </>
      }
    >
      {(close) => (
        <>
          <div className="gx-device-card">
            <strong>{name}</strong>
            <p data-state={state}>{hint}</p>
            {project && (
              <dl>
                <dt>{t("Folder", "Папка")}</dt>
                <dd title={project.path}>{project.path}</dd>
                <dt>{t("Agent", "Агент")}</dt>
                <dd>{modes[project.mode]}</dd>
              </dl>
            )}
          </div>
          <MenuItems
            close={close}
            items={[
              ...(project && !host
                ? [
                    {
                      label: t("Show in Explorer", "Показать в Проводнике"),
                      icon: "folder",
                      onSelect: () =>
                        void codeApi
                          .reveal(project.id)
                          .catch((error: unknown) =>
                            notify(explain(error), { tone: "error" }),
                          ),
                    } satisfies MenuEntry,
                  ]
                : []),
              {
                label: project
                  ? t("Another folder…", "Другая папка…")
                  : t("Choose a folder…", "Выбрать папку…"),
                icon: project ? "retry" : "folder",
                onSelect: onOpen,
              },
              ...(project && onLeave
                ? [
                    {
                      label: t("Disconnect the folder", "Отключить папку"),
                      icon: "noFolder",
                      onSelect: onLeave,
                    } satisfies MenuEntry,
                  ]
                : []),
            ]}
          />
        </>
      )}
    </Popover>
  );
}

export function ChatHeader({
  chat,
  side,
  project,
  problem,
  onOpen,
  onLeave,
  code,
}: {
  chat: Chat;
  side: boolean;
  project: CodeProject | null;
  problem: string | null;
  onOpen: () => void;
  onLeave?: () => void;
  code: boolean;
}) {
  const { t } = usePreferences();
  const { conversations, changeConversation } = useWorkspace();
  const pane = useSyncExternalStore(
    sides.subscribe,
    () => sides.at(chat.key).pane,
  );
  const [editing, setEditing] = useState(false);
  const id = chat.conversationId;
  const listed = conversations?.find((item) => item.id === id);
  const title =
    listed?.title ||
    chat.title ||
    (code ? t("New task", "Новая задача") : t("New chat", "Новый чат"));
  const target: MenuChat | null = id
    ? {
        id,
        title: listed?.title || chat.title,
        projectId: listed?.projectId ?? chat.projectId,
        pinned: listed?.pinned ?? false,
        archived: listed?.archived ?? false,
        unread: listed?.unread ?? false,
        section: listed?.section ?? null,
      }
    : null;
  return (
    <header className="gx-bar">
      {!side && <h1 className="gx-hidden">{title}</h1>}
      {target ? (
        <Title
          value={title}
          editing={editing}
          onEdit={setEditing}
          onSave={(next) => void changeConversation(target.id, { title: next })}
        />
      ) : (
        <span className="gx-title">
          <span>{title}</span>
        </span>
      )}
      {target && !editing && (
        <ChatMenu
          chat={target}
          className="gx-icon-button"
          label={t("Chat actions", "Действия с чатом")}
          trigger={<Icon name="more" />}
          onRename={() => setEditing(true)}
        />
      )}
      {!side && (
        <Device
          project={project}
          problem={problem}
          onOpen={onOpen}
          onLeave={onLeave}
        />
      )}
      <span className="gx-grow" />
      {!side && <PhoneBadge chatKey={chat.key} title={title} />}
      {target && !side && (
        <Popover
          role="dialog"
          className="gx-share-button"
          popupClassName="gx-share-popover"
          label={t("Share chat", "Поделиться чатом")}
          trigger={
            <>
              <Icon name="share" />
              <span>{t("Share", "Поделиться")}</span>
            </>
          }
        >
          {() => (
            <>
              <h2>{t("Share chat", "Поделиться чатом")}</h2>
              <ShareChat id={target.id} />
            </>
          )}
        </Popover>
      )}
      {!side && (
        <IconButton
          icon="activity"
          label={t(`Activity (${activityKey})`, `Активность (${activityKey})`)}
          aria-pressed={pane}
          onClick={() => signal("activity")}
        />
      )}
    </header>
  );
}
