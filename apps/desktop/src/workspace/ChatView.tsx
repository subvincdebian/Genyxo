import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { useChat, useWorkspace } from "./app-context";
import type { Chat, Message } from "./chat-state";
import type { Conversation } from "./contracts";
import { Composer, type ComposerHandle } from "./Composer";
import { Markdown } from "./Markdown";
import { NameDialog } from "./NameDialog";
import { usePreferences } from "./preferences-context";
import {
  Button,
  CopyButton,
  Icon,
  IconButton,
  Loading,
  Menu,
  useFeedback,
  type MenuEntry,
} from "./ui";

export function useConversationMenu(
  conversation: Pick<
    Conversation,
    "id" | "title" | "projectId" | "pinned" | "archived"
  > | null,
  rename: () => void,
): readonly MenuEntry[] {
  const { t } = usePreferences();
  const { changeConversation, deleteConversation, projects } = useWorkspace();
  if (!conversation) return [];
  const { id, projectId } = conversation;
  return [
    {
      label: conversation.pinned
        ? t("Unpin", "Открепить")
        : t("Pin", "Закрепить"),
      icon: "pin",
      onSelect: () =>
        void changeConversation(id, { pinned: !conversation.pinned }),
    },
    {
      label: t("Rename", "Переименовать"),
      icon: "pencil",
      onSelect: rename,
    },
    ...(projectId
      ? [
          {
            label: t("Remove from project", "Убрать из проекта"),
            icon: "folder",
            onSelect: () => void changeConversation(id, { projectId: null }),
          } satisfies MenuEntry,
        ]
      : (projects ?? []).filter((item) => !item.archived).slice(0, 5).map(
          (project) =>
            ({
              label: t(`Move to “${project.name}”`, `В проект «${project.name}»`),
              icon: "folder",
              onSelect: () =>
                void changeConversation(id, { projectId: project.id }),
            }) satisfies MenuEntry,
        )),
    "-",
    {
      label: t("Archive", "В архив"),
      icon: "archive",
      onSelect: () => void changeConversation(id, { archived: true }),
    },
    {
      label: t("Delete", "Удалить"),
      icon: "trash",
      danger: true,
      onSelect: () => deleteConversation(conversation),
    },
  ];
}

const UserMessage = memo(function UserMessage({ message }: { message: Message }) {
  return (
    <article className="gx-message is-user">
      {message.files.length > 0 && (
        <ul className="gx-files">
          {message.files.map((file, index) => (
            <li key={`${file.name}-${index}`}>
              <Icon
                name={file.mimeType.startsWith("image/") ? "image" : "file"}
              />
              <span>{file.name}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="gx-bubble">{message.text}</div>
      <div className="gx-message-actions">
        <CopyButton value={() => message.text} />
      </div>
    </article>
  );
});

const Answer = memo(function Answer({
  message,
  last,
  onRetry,
  onAgain,
  onSuggestion,
}: {
  message: Message;
  last: boolean;
  onRetry: () => void;
  onAgain: () => void;
  onSuggestion: (text: string) => void;
}) {
  const { t, explain } = usePreferences();
  const { models } = useWorkspace();
  const working =
    message.status === "waiting" || message.status === "streaming";
  const label = models?.items.find((item) => item.id === message.model)?.label;
  return (
    <article className="gx-message is-answer" aria-busy={working}>
      {message.thought && (
        <details className="gx-details">
          <summary>
            {t("Reasoning", "Ход мыслей")}
            <Icon name="down" />
          </summary>
          <Markdown source={message.thought} />
        </details>
      )}
      {message.text && <Markdown source={message.text} />}
      {working && (message.status === "waiting" || message.step) && (
        <p className="gx-working">
          {message.step && message.step !== "Generating response"
            ? message.step
            : t("Thinking", "Думаю")}
        </p>
      )}
      {message.status === "stopped" && (
        <p className="gx-note">{t("Stopped", "Остановлено")}</p>
      )}
      {message.error && (
        <div className="gx-error" role="alert">
          <p>{explain({ code: message.error.code, message: message.error.detail })}</p>
          {last && (
            <Button icon="retry" onClick={onRetry}>
              {t("Try again", "Повторить")}
            </Button>
          )}
        </div>
      )}
      {!working && (message.text || message.status === "stopped") && (
        <div className="gx-message-actions">
          {message.text && <CopyButton value={() => message.text} />}
          {last && !message.error && (
            <IconButton
              icon="retry"
              label={t("Ask again", "Спросить ещё раз")}
              onClick={onAgain}
            />
          )}
          {label && <span>{label}</span>}
        </div>
      )}
      {last && message.status === "done" && message.suggestions.length > 0 && (
        <div className="gx-suggestions">
          {message.suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => onSuggestion(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}
    </article>
  );
});

function Greeting({ projectId }: { projectId: number | null }) {
  const { t } = usePreferences();
  const { projects } = useWorkspace();
  const project = projects?.find((item) => item.id === projectId);
  return (
    <h1 className="gx-greeting">
      {project ? project.name : t("What are we working on?", "Чем займёмся?")}
    </h1>
  );
}

export function ChatView({
  chatKey,
  onMissing,
}: {
  chatKey: string;
  onMissing?: () => void;
}) {
  const chat = useChat(chatKey);
  const { chats, openConversation, newChat } = useWorkspace();
  useEffect(() => {
    if (chats.get(chatKey)) return;
    if (onMissing) {
      onMissing();
      return;
    }
    const id = /^c(\d+)$/.exec(chatKey);
    if (id) openConversation({ id: Number(id[1]), title: "", projectId: null });
    else newChat();
  }, [chat, chatKey, chats, newChat, onMissing, openConversation]);
  return chat ? <OpenChat key={chatKey} chat={chat} /> : null;
}

function OpenChat({ chat }: { chat: Chat }) {
  const { t, appearance } = usePreferences();
  const { chats, conversations, model, changeConversation } = useWorkspace();
  const { report } = useFeedback();
  const [renaming, setRenaming] = useState(false);
  const [away, setAway] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [older, setOlder] = useState(false);
  const composer = useRef<ComposerHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const { key } = chat;
  const empty = !chat.conversationId && !chat.messages.length;
  const running = chat.active !== null;

  const listed = conversations?.find((item) => item.id === chat.conversationId);
  const menu = useConversationMenu(
    chat.conversationId
      ? {
          id: chat.conversationId,
          title: listed?.title || chat.title,
          projectId: listed?.projectId ?? chat.projectId,
          pinned: listed?.pinned ?? false,
          archived: false,
        }
      : null,
    () => setRenaming(true),
  );

  const last = chat.messages.at(-1);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && pinned.current && appearance.scroll === "on")
      element.scrollTop = element.scrollHeight;
  }, [appearance.scroll, chat.messages, last]);

  useEffect(() => {
    if (!running) return;
    const stop = (event: globalThis.KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open], :popover-open")
      )
        void chats.stop(key);
    };
    window.addEventListener("keydown", stop);
    return () => window.removeEventListener("keydown", stop);
  }, [chats, key, running]);

  const toBottom = (smooth: boolean) => {
    const element = scroller.current;
    pinned.current = true;
    setAway(false);
    element?.scrollTo({
      top: element.scrollHeight,
      behavior: smooth ? "smooth" : "instant",
    });
  };

  const send = useCallback(
    (text: string) => {
      pinned.current = true;
      chats.send(key, { message: text, model });
    },
    [chats, key, model],
  );
  const retry = useCallback(() => {
    pinned.current = true;
    chats.retry(key);
  }, [chats, key]);
  const again = useCallback(() => {
    const question = chats
      .get(key)
      ?.messages.filter((message) => message.role === "user")
      .at(-1);
    if (question) send(question.text);
  }, [chats, key, send]);

  async function loadOlder() {
    const element = scroller.current;
    if (!element || older) return;
    const fromBottom = element.scrollHeight - element.scrollTop;
    setOlder(true);
    try {
      await chats.loadOlder(key);
      requestAnimationFrame(() => {
        element.scrollTop = element.scrollHeight - fromBottom;
      });
    } catch (error) {
      report(error, () => void loadOlder());
    }
    setOlder(false);
  }

  const drag = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragging(event.type !== "dragleave");
  };

  return (
    <section
      className={empty ? "gx-chat is-empty" : "gx-chat"}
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
      {!empty && (
        <header className="gx-bar">
          {menu.length ? (
            <Menu
              className="gx-title"
              label={t("Chat actions", "Действия с чатом")}
              trigger={
                <>
                  <span>
                    {listed?.title || chat.title || t("New chat", "Новый чат")}
                  </span>
                  <Icon name="down" />
                </>
              }
              items={menu}
            />
          ) : (
            <span className="gx-title">{t("New chat", "Новый чат")}</span>
          )}
        </header>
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
            pinned.current = distance < 60;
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
            {chat.load === "loading" && !chat.messages.length && (
              <Loading rows={3} shape="chat" />
            )}
            {chat.load === "failed" && (
              <div className="gx-error" role="alert">
                <p>
                  {t("Could not load the chat.", "Не удалось загрузить чат.")}
                </p>
                <Button icon="retry" onClick={() => void chats.load(key)}>
                  {t("Try again", "Повторить")}
                </Button>
              </div>
            )}
            {chat.messages.map((message) =>
              message.role === "user" ? (
                <UserMessage key={message.key} message={message} />
              ) : (
                <Answer
                  key={message.key}
                  message={message}
                  last={message === last}
                  onRetry={retry}
                  onAgain={again}
                  onSuggestion={send}
                />
              ),
            )}
          </div>
        </div>
      )}
      <div className="gx-dock">
        {empty && <Greeting projectId={chat.projectId} />}
        {!empty && (
          <button
            type="button"
            className="gx-to-bottom"
            data-visible={away}
            tabIndex={away ? 0 : -1}
            aria-label={t("To the latest message", "К последнему сообщению")}
            onClick={() => toBottom(true)}
          >
            <Icon name="arrowDown" />
          </button>
        )}
        <Composer
          ref={composer}
          chatKey={key}
          draft={chats.draft(key)}
          placeholder={
            empty
              ? t("Ask anything", "Спросите что угодно")
              : t("Reply", "Продолжите диалог")
          }
          running={running}
          stopping={chat.stopping}
          blocked={chat.load === "loading" || chat.load === "failed"}
          onDraft={(draft) => chats.saveDraft(key, draft)}
          onStop={() => void chats.stop(key)}
          onSend={(draft) => {
            pinned.current = true;
            return chats.send(key, {
              message: draft.text,
              model,
              files: draft.files,
              mode: draft.mode,
              skillId: draft.skill?.id,
            });
          }}
        />
      </div>
      {dragging && (
        <div className="gx-drop">
          {t("Drop files here", "Отпустите файлы здесь")}
        </div>
      )}
      {renaming && chat.conversationId && (
        <NameDialog
          title={t("Rename chat", "Переименовать чат")}
          value={listed?.title || chat.title}
          onClose={() => setRenaming(false)}
          onSave={(title) =>
            void changeConversation(chat.conversationId!, { title })
          }
        />
      )}
    </section>
  );
}
