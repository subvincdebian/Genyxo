import { useEffect, useState } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import { codeTaskOf } from "./Code";
import type { Conversation } from "./contracts";
import { usePreferences } from "./preferences-context";
import { Dialog, Icon, type IconName, Problem, Spinner } from "./ui";

type Entry = Readonly<{
  id: string;
  icon: IconName;
  label: string;
  note?: string;
  run: () => void;
}>;

export function Palette({
  chatsOnly,
  onClose,
}: {
  chatsOnly: boolean;
  onClose: () => void;
}) {
  const { t, explain } = usePreferences();
  const {
    chats: store,
    conversations,
    openConversation,
    newChat,
    navigate,
    openSettings,
  } = useWorkspace();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{
    query: string;
    items: readonly Conversation[];
    error: string | null;
  }>({ query: "", items: [], error: null });
  const [active, setActive] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const needle = query.trim();

  useEffect(() => {
    if (!needle) return;
    let current = true;
    const timer = setTimeout(() => {
      Promise.all([
        api.conversations({ search: needle }),
        api.conversations({ search: needle, archived: true }),
      ]).then(
        ([open, archived]) =>
          current &&
          setFound({
            query: needle,
            items: [...open.items, ...archived.items],
            error: null,
          }),
        (error: unknown) =>
          current &&
          setFound({ query: needle, items: [], error: explain(error) }),
      );
    }, 180);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [attempt, explain, needle]);

  const commands: readonly Entry[] = [
    {
      id: "new",
      icon: "compose",
      label: t("New chat", "Новый чат"),
      run: () => newChat(),
    },
    {
      id: "code",
      icon: "code",
      label: t("Code", "Код"),
      run: () => navigate({ page: "code" }),
    },
    {
      id: "projects",
      icon: "folder",
      label: t("Projects", "Проекты"),
      run: () => navigate({ page: "projects" }),
    },
    {
      id: "library",
      icon: "library",
      label: t("Library", "Библиотека"),
      run: () => navigate({ page: "library" }),
    },
    {
      id: "scheduled",
      icon: "clock",
      label: t("Scheduled", "По расписанию"),
      run: () => navigate({ page: "scheduled" }),
    },
    {
      id: "plugins",
      icon: "plugin",
      label: t("Plugins", "Плагины"),
      run: () => navigate({ page: "plugins" }),
    },
    {
      id: "settings",
      icon: "settings",
      label: t("Settings", "Настройки"),
      run: () => openSettings("general"),
    },
  ];
  const hint = chatsOnly
    ? t("Search chats", "Поиск чатов")
    : t("Search chats and actions", "Поиск чатов и действий");
  const lower = needle.toLowerCase();
  const chats = needle
    ? found.items.length || found.query === needle
      ? found.items
      : (conversations?.filter((item) =>
          item.title.toLowerCase().includes(lower),
        ) ?? [])
    : (conversations?.slice(0, 8) ?? []);
  const entries: readonly Entry[] = [
    ...chats.map((item) => ({
      id: `chat-${item.id}`,
      icon: item.archived ? ("archive" as const) : ("chat" as const),
      label: item.title || t("New chat", "Новый чат"),
      note: needle ? (item.snippet ?? undefined) : undefined,
      run: () =>
        codeTaskOf(item.id)
          ? navigate({ page: "code", task: store.open(item) })
          : openConversation(item),
    })),
    ...(chatsOnly
      ? []
      : commands.filter((item) => item.label.toLowerCase().includes(lower))),
  ];
  const index = Math.min(active, Math.max(0, entries.length - 1));
  const searching = needle !== "" && found.query !== needle;

  return (
    <Dialog
      bare
      title={t("Search", "Поиск")}
      className="gx-palette"
      onClose={onClose}
    >
      {(close) => (
        <>
          <div className="gx-palette-field">
            <Icon name="search" />
            <input
              data-autofocus
              role="combobox"
              aria-expanded="true"
              aria-controls="gx-palette-list"
              aria-activedescendant={
                entries[index] ? `gx-palette-${entries[index].id}` : undefined
              }
              value={query}
              maxLength={200}
              placeholder={hint}
              aria-label={hint}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  if (!entries.length) return;
                  const next =
                    (index +
                      (event.key === "ArrowDown" ? 1 : -1) +
                      entries.length) %
                    entries.length;
                  setActive(next);
                  document
                    .getElementById(`gx-palette-${entries[next].id}`)
                    ?.scrollIntoView({ block: "nearest" });
                } else if (
                  event.key === "Enter" &&
                  !event.nativeEvent.isComposing &&
                  entries[index]
                ) {
                  event.preventDefault();
                  close();
                  entries[index].run();
                }
              }}
            />
            {searching && <Spinner />}
          </div>
          <div
            id="gx-palette-list"
            role="listbox"
            aria-label={t("Results", "Результаты")}
          >
            {entries.map((entry, position) => (
              <button
                key={entry.id}
                id={`gx-palette-${entry.id}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={position === index}
                className="gx-item"
                onPointerMove={() => setActive(position)}
                onClick={() => {
                  close();
                  entry.run();
                }}
              >
                <Icon name={entry.icon} />
                <span className="gx-item-label">
                  {entry.label}
                  {entry.note && <small>{entry.note}</small>}
                </span>
              </button>
            ))}
            {found.error && found.query === needle && (
              <Problem
                className="gx-popover-empty"
                text={found.error}
                onRetry={() => {
                  setFound({ query: "", items: [], error: null });
                  setAttempt((value) => value + 1);
                }}
              />
            )}
            {!entries.length && !searching && !found.error && (
              <p className="gx-popover-empty">
                {t("Nothing found", "Ничего не найдено")}
              </p>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}
