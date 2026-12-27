import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { signal } from "./signals";
import { artifacts, useWorkspace } from "./app-context";
import { useArtifactKinds } from "./artifact-kinds";
import { artifactKinds, kindOf } from "./artifact-types";
import type { AppCommands } from "./AppMenu";
import { includesText } from "./catalog-filters";
import type { DiskHit } from "./disk-files";
import { codeTaskOf } from "./chat-actions";
import { codeApi } from "./code-api";
import { openedProject } from "./code-project";
import type { Conversation, LibraryItem, Plugin, Task } from "./contracts";
import { useTimeAgo } from "./Moment";
import { usePreferences } from "./preferences-context";
import {
  findSections,
  findSettings,
  tabs as sections,
} from "./settings/catalog";
import {
  Dialog,
  Icon,
  type IconName,
  Loading,
  Problem,
  ProjectGlyph,
  useFeedback,
} from "./ui";
import { keyText } from "./platform";
import { isMainWindow } from "./windows";

const tabs = [
  "all",
  "chats",
  "code",
  "projects",
  "library",
  "scheduled",
  "plugins",
  "files",
  "settings",
  "actions",
] as const;
type Tab = (typeof tabs)[number];
type Entry = Readonly<{
  id: string;
  group: Exclude<Tab, "all"> | "recent" | "quick";
  icon: IconName;
  label: string;
  note?: string;
  meta?: string;
  keys?: string;
  glyph?: Readonly<{ icon: string | null; color: string | null }>;
  run: () => void;
}>;
type Found = Readonly<{
  query: string;
  chats: readonly Conversation[];
  library: readonly LibraryItem[];
  files: readonly string[];
  disk: readonly DiskHit[];
  error: string | null;
}>;
const nothing: Found = {
  query: "",
  chats: [],
  library: [],
  files: [],
  disk: [],
  error: null,
};

export function Palette({
  initial,
  onClose,
  onFile,
  run,
}: {
  initial: Tab;
  onClose: () => void;
  onFile: (path: string) => void;
  run: AppCommands["run"];
}) {
  const { t, explain } = usePreferences();
  const { report } = useFeedback();
  const ago = useTimeAgo();
  const {
    chats: store,
    conversations,
    projects,
    openConversation,
    newChat,
    createFile,
    navigate,
    openSettings,
  } = useWorkspace();
  const [tab, setTab] = useState<Tab>(initial);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found>(nothing);
  const [tasks, setTasks] = useState<readonly Task[] | null>(null);
  const [plugins, setPlugins] = useState<readonly Plugin[] | null>(null);
  const [active, setActive] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const needle = query.trim();
  const folder = openedProject();
  const shows = (kind: Tab) => tab === kind || (tab === "all" && needle !== "");
  const wanted = {
    chats: (shows("chats") || shows("code")) && needle !== "",
    library: shows("library"),
    files: shows("files") && needle !== "",
  };
  const remote = wanted.chats || wanted.library || wanted.files;
  const request = `${tab}:${needle}`;

  useEffect(() => {
    if (!remote) return;
    let current = true;
    const timer = setTimeout(
      () => {
        Promise.all([
          wanted.chats
            ? Promise.all([
                api.conversations({ search: needle }),
                api.conversations({ search: needle, archived: true }),
              ]).then(([open, archived]) => [...open.items, ...archived.items])
            : [],
          wanted.library
            ? api
                .library(needle ? { search: needle } : {})
                .then((page) => page.items)
            : [],
          wanted.files && folder
            ? codeApi
                .search(folder.id, needle)
                .then((rows) => [...new Set(rows.map((row) => row.path))])
                .catch(() => [])
            : [],
          wanted.files ? api.disk.find(needle, 12).catch(() => []) : [],
        ]).then(
          ([chats, library, files, disk]) =>
            current &&
            setFound({
              query: request,
              chats,
              library,
              files,
              disk,
              error: null,
            }),
          (error: unknown) =>
            current &&
            setFound({ ...nothing, query: request, error: explain(error) }),
        );
      },
      needle ? 180 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [
    attempt,
    explain,
    folder,
    needle,
    remote,
    request,
    wanted.chats,
    wanted.files,
    wanted.library,
  ]);

  const needsTasks = shows("scheduled") && !tasks;
  useEffect(() => {
    if (!needsTasks) return;
    let current = true;
    api.tasks().then(
      (page) => current && setTasks(page.items),
      () => current && setTasks([]),
    );
    return () => {
      current = false;
    };
  }, [needsTasks]);
  const needsPlugins = shows("plugins") && !plugins;
  useEffect(() => {
    if (!needsPlugins) return;
    let current = true;
    api.plugins().then(
      (result) => current && setPlugins(result.items),
      () => current && setPlugins([]),
    );
    return () => {
      current = false;
    };
  }, [needsPlugins]);

  const names: Readonly<Record<Tab | "recent" | "quick", string>> = {
    all: t("All", "Всё"),
    chats: t("Chats", "Чаты"),
    code: t("Code", "Код"),
    projects: t("Projects", "Проекты"),
    library: t("Library", "Библиотека"),
    scheduled: t("Scheduled", "Расписание"),
    plugins: t("Plugins", "Плагины"),
    files: t("Files", "Файлы"),
    settings: t("Settings", "Настройки"),
    actions: t("Actions", "Действия"),
    recent: t("Recents", "Недавние"),
    quick: t("Quick actions", "Быстрые действия"),
  };

  const projectNames = useMemo(
    () => new Map(projects?.map((item) => [item.id, item.name])),
    [projects],
  );
  const pick = (next: Tab) => {
    setTab(next);
    setActive(0);
    document
      .getElementById(`gx-palette-tab-${next}`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const kinds = useArtifactKinds();
  const actions: readonly Entry[] = (
    [
      ["new", "compose", t("New chat", "Новый чат"), "Ctrl N", () => newChat()],
      [
        "task",
        "code",
        t("New code task", "Новая задача с кодом"),
        "",
        () => navigate({ page: "code", task: store.create(null, "code-") }),
      ],
      ...(isMainWindow
        ? ([
            [
              "meeting",
              "record",
              t("Record a meeting", "Записать встречу"),
              "",
              () => signal("meeting"),
            ],
          ] as const)
        : []),
      [
        "folder",
        "folder",
        t("Open folder", "Открыть папку"),
        "Ctrl O",
        () => run("open-folder"),
      ],
      [
        "projects",
        "folder",
        t("Open projects", "Открыть проекты"),
        "",
        () => navigate({ page: "projects" }),
      ],
      [
        "library",
        "library",
        t("Open library", "Открыть библиотеку"),
        "",
        () => navigate({ page: "library" }),
      ],
      ...artifactKinds.map(
        (kind) =>
          [
            `new-${kind}`,
            kinds[kind].icon,
            kinds[kind].create,
            "",
            () => createFile(kind),
          ] as const,
      ),
      [
        "scheduled",
        "clock",
        t("Open schedule", "Открыть расписание"),
        "",
        () => navigate({ page: "scheduled" }),
      ],
      [
        "plugins",
        "plugin",
        t("Open plugins", "Открыть плагины"),
        "",
        () => navigate({ page: "plugins" }),
      ],
      [
        "skills",
        "spark",
        t("Open skills", "Открыть навыки"),
        "",
        () => navigate({ page: "plugins", tab: "skills" }),
      ],
      [
        "settings",
        "settings",
        t("Open settings", "Открыть настройки"),
        "Ctrl ,",
        () => openSettings("general"),
      ],
    ] satisfies readonly (readonly [
      string,
      IconName,
      string,
      string,
      () => void,
    ])[]
  ).map(([id, icon, label, keys, action]) => ({
    id: `action-${id}`,
    group: "actions",
    icon,
    label,
    keys,
    run: action,
  }));

  const conversation = (item: Conversation, group: Entry["group"]): Entry => {
    const code = codeTaskOf(item.id) !== null;
    return {
      id: `chat-${item.id}`,
      group,
      icon: item.archived ? "archive" : code ? "code" : "chat",
      label: item.title || t("New chat", "Новый чат"),
      note: needle ? (item.snippet ?? undefined) : undefined,
      meta:
        (item.projectId && projectNames.get(item.projectId)) ||
        (item.lastActivityAt ? ago(item.lastActivityAt) : undefined),
      run: () =>
        code
          ? navigate({ page: "code", task: store.open(item) })
          : openConversation(item),
    };
  };

  const fresh = found.query === request;
  const known = conversations ?? [];
  const chats = needle
    ? fresh
      ? found.chats
      : known.filter((item) => includesText(needle, item.title))
    : known;
  const talk = chats.filter((item) => codeTaskOf(item.id) === null);
  const work = chats.filter((item) => codeTaskOf(item.id) !== null);
  const lists: Readonly<Record<Exclude<Tab, "all">, readonly Entry[]>> = {
    chats: talk.map((item) => conversation(item, "chats")),
    code: work.map((item) => conversation(item, "code")),
    projects: (projects ?? [])
      .filter((item) => !item.archived && includesText(needle, item.name))
      .map((item) => ({
        id: `project-${item.id}`,
        group: "projects",
        icon: "folder",
        glyph: { icon: item.icon, color: item.color },
        label: item.name,
        run: () => navigate({ page: "project", id: item.id }),
      })),
    library: (fresh ? found.library : []).map((item) => ({
      id: `library-${item.id}`,
      group: "library",
      icon:
        item.type === "image"
          ? "image"
          : item.type === "video"
            ? "video"
            : "file",
      label: item.name,
      run: () =>
        item.artifactId
          ? signal(
              "artifact",
              artifacts.open(item.artifactId, kindOf(item.url), item.name),
            )
          : navigate({ page: "library", find: item.name }),
    })),
    scheduled: (tasks ?? [])
      .filter((item) => includesText(needle, item.title, item.prompt))
      .map((item) => ({
        id: `task-${item.id}`,
        group: "scheduled",
        icon: "clock",
        label: item.title,
        meta: item.time,
        run: () => navigate({ page: "scheduled", find: item.title }),
      })),
    plugins: (plugins ?? [])
      .filter((item) => includesText(needle, item.name, item.description))
      .map((item) => ({
        id: `plugin-${item.id}`,
        group: "plugins",
        icon: "plugin",
        label: item.name,
        meta:
          item.status === "connected" ? t("Connected", "Подключён") : undefined,
        run: () => navigate({ page: "plugins", plugin: item.id }),
      })),
    files: [
      ...(fresh ? found.disk : []).map((item): Entry => ({
        id: `disk-${item.id}`,
        group: "files",
        icon: "drive",
        label: item.name,
        note: item.passages[0]?.text.slice(0, 160),
        meta: item.place.split(/[\\/]/).at(-1),
        run: () => void api.disk.open(item.id).catch(report),
      })),
      ...(fresh ? found.files : []).slice(0, 40).map((path): Entry => ({
        id: `file-${path}`,
        group: "files",
        icon: "file",
        label: path.slice(path.lastIndexOf("/") + 1),
        note: path,
        run: () => onFile(path),
      })),
    ],
    settings: [
      ...findSections(needle, t).map((item): Entry => ({
        id: `settings-${item.id}`,
        group: "settings",
        icon: item.icon,
        label: t(...item.label),
        run: () => openSettings(item.id),
      })),
      ...findSettings(needle, t).map((item): Entry => {
        const section = sections.find(({ id }) => id === item.tab);
        return {
          id: `settings-${item.tab}-${item.id}`,
          group: "settings",
          icon: section?.icon ?? "settings",
          label: t(...item.label),
          meta: section && t(...section.label),
          run: () => openSettings(item.tab, { id: item.id, sub: item.sub }),
        };
      }),
    ],
    actions: actions.filter((item) => includesText(needle, item.label)),
  };
  const entries: readonly Entry[] =
    tab !== "all"
      ? lists[tab].slice(0, 60)
      : needle
        ? [
            ...lists.actions.slice(0, 4),
            ...lists.settings.slice(0, 5),
            ...lists.chats.slice(0, 6),
            ...lists.code.slice(0, 5),
            ...lists.projects.slice(0, 4),
            ...lists.files.slice(0, 5),
            ...lists.library.slice(0, 4),
            ...lists.scheduled.slice(0, 3),
            ...lists.plugins.slice(0, 4),
          ]
        : [
            ...actions.slice(0, 3).map((item) => ({
              ...item,
              group: "quick" as const,
            })),
            ...known.slice(0, 8).map((item) => conversation(item, "recent")),
          ];
  const index = Math.min(active, Math.max(0, entries.length - 1));
  const waiting =
    (remote && !fresh) ||
    needsTasks ||
    needsPlugins ||
    (tab === "projects" && projects === null) ||
    ((tab === "chats" || tab === "code") && conversations === null);
  const hint =
    tab === "all"
      ? t(
          "Search chats, projects, files and settings",
          "Поиск чатов, проектов, файлов и настроек",
        )
      : t(`Search in “${names[tab]}”`, `Поиск: ${names[tab].toLowerCase()}`);
  const empty =
    tab === "files" && !needle
      ? t(
          "Type a name or words from the file.",
          "Введите название или слова из файла.",
        )
      : needle
        ? t("Nothing found", "Ничего не найдено")
        : t("Nothing here yet", "Здесь пока пусто");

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
              id="gx-palette-input"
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
                const field = event.currentTarget;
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
                  (event.key === "ArrowRight" || event.key === "ArrowLeft") &&
                  !event.shiftKey &&
                  !event.ctrlKey &&
                  !event.altKey &&
                  field.selectionStart === field.selectionEnd &&
                  field.selectionStart ===
                    (event.key === "ArrowRight" ? query.length : 0)
                ) {
                  event.preventDefault();
                  const step = event.key === "ArrowRight" ? 1 : -1;
                  pick(
                    tabs[
                      (tabs.indexOf(tab) + step + tabs.length) % tabs.length
                    ],
                  );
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
            {query && (
              <button
                type="button"
                className="gx-icon-button"
                aria-label={t("Clear", "Очистить")}
                onClick={() => {
                  setQuery("");
                  setActive(0);
                  document.getElementById("gx-palette-input")?.focus();
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
          <div
            className="gx-palette-tabs"
            role="tablist"
            aria-label={t("Type", "Тип")}
          >
            {tabs.map((item) => (
              <button
                key={item}
                id={`gx-palette-tab-${item}`}
                type="button"
                role="tab"
                tabIndex={-1}
                aria-selected={item === tab}
                aria-controls="gx-palette-list"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(item)}
              >
                {names[item]}
              </button>
            ))}
          </div>
          <div
            id="gx-palette-list"
            role="listbox"
            aria-label={t("Results", "Результаты")}
            aria-busy={waiting}
          >
            {entries.map((entry, position) => (
              <div key={entry.id} role="presentation">
                {tab === "all" &&
                  entry.group !== entries[position - 1]?.group && (
                    <p className="gx-palette-group">{names[entry.group]}</p>
                  )}
                <button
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
                  {entry.glyph ? (
                    <ProjectGlyph {...entry.glyph} />
                  ) : (
                    <Icon name={entry.icon} />
                  )}
                  <span className="gx-item-label">
                    {entry.label}
                    {entry.note && <small>{entry.note}</small>}
                  </span>
                  {entry.meta && (
                    <span className="gx-palette-meta">{entry.meta}</span>
                  )}
                  {entry.keys
                    ?.split(" ")
                    .filter(Boolean)
                    .map((part) => (
                      <kbd key={part}>{keyText(part)}</kbd>
                    ))}
                  <span className="gx-palette-enter" aria-hidden="true">
                    ↵
                  </span>
                </button>
              </div>
            ))}
            {waiting && (
              <Loading rows={entries.length ? 2 : 6} shape="picker" />
            )}
            {found.error && fresh && remote && (
              <Problem
                className="gx-popover-empty"
                text={found.error}
                onRetry={() => {
                  setFound(nothing);
                  setAttempt((value) => value + 1);
                }}
              />
            )}
            {!entries.length && !waiting && !(found.error && fresh) && (
              <p className="gx-popover-empty">{empty}</p>
            )}
          </div>
          <footer className="gx-palette-hints" aria-hidden="true">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd>
              {t("Navigate", "Выбор")}
            </span>
            <span>
              <kbd>←</kbd>
              <kbd>→</kbd>
              {t("Type", "Тип")}
            </span>
            <span>
              <kbd>↵</kbd>
              {t("Open", "Открыть")}
            </span>
            <span>
              <kbd>Esc</kbd>
              {t("Close", "Закрыть")}
            </span>
          </footer>
        </>
      )}
    </Dialog>
  );
}
