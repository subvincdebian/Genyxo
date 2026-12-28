import { useCallback, useEffect, useState, type DragEvent } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import { byName, filterGroup, includesText } from "./catalog-filters";
import { codeApi } from "./code-api";
import { saveProject } from "./code-project";
import type { Project } from "./contracts";
import { linkFolder, useLinkedFolder } from "./local-marks";
import { openExternal } from "./Markdown";
import { Moment, useTimeAgo } from "./Moment";
import { usePreferences } from "./preferences-context";
import {
  AddContext,
  emptyContext,
  useApplyContext,
  useProjectFiles,
  type ProjectContext,
} from "./project-context";
import { droppedFiles, PROJECT_FILES } from "./project-documents";
import { SelectBox, SelectionBar, useSelection } from "./selection";
import { useSignal } from "./signals";
import {
  Button,
  Card,
  Dialog,
  Empty,
  FilterMenu,
  GlyphPicker,
  Icon,
  IconButton,
  Loading,
  Menu,
  NoMatches,
  Page,
  Problem,
  ProjectGlyph,
  SearchButton,
  useFeedback,
  type IconName,
  type MenuEntry,
} from "./ui";
import { useKept } from "./use-kept";
import { useRemote } from "./use-remote";

const site = (id: number) => `https://genyxo.com/projects?id=${id}`;

export function useProjectMenu() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const { changeProject, deleteProject } = useWorkspace();
  return (project: Project, settings: () => void): readonly MenuEntry[] => [
    {
      label: t("Open in browser", "Открыть в браузере"),
      icon: "external",
      onSelect: () => openExternal(site(project.id)),
    },
    "-",
    {
      label: project.pinned ? t("Unpin", "Открепить") : t("Pin", "Закрепить"),
      icon: "pin",
      hotkey: "P",
      onSelect: () => void changeProject(project, { pinned: !project.pinned }),
    },
    {
      label: project.unread
        ? t("Mark as read", "Отметить прочитанным")
        : t("Mark as unread", "Отметить непрочитанным"),
      icon: "unread",
      hotkey: "U",
      onSelect: () => void changeProject(project, { unread: !project.unread }),
    },
    {
      label: t("Copy link", "Скопировать ссылку"),
      icon: "link",
      hotkey: "C",
      onSelect: () =>
        void navigator.clipboard.writeText(site(project.id)).then(
          () =>
            notify(
              t(
                "Link copied. It opens only in your account.",
                "Ссылка скопирована. Она открывается только в вашем аккаунте.",
              ),
            ),
          () =>
            notify(
              t("The link was not copied.", "Ссылка не скопировалась."),
              { tone: "error" },
            ),
        ),
    },
    "-",
    {
      label: project.muted
        ? t("Turn on notifications", "Включить уведомления")
        : t("Turn off notifications", "Выключить уведомления"),
      icon: "bell",
      onSelect: () => void changeProject(project, { muted: !project.muted }),
    },
    {
      label: t("Settings", "Настройки"),
      icon: "settings",
      hotkey: "S",
      onSelect: settings,
    },
    "-",
    {
      label: project.archived
        ? t("Restore from archive", "Вернуть из архива")
        : t("Archive", "В архив"),
      icon: "archive",
      hotkey: "A",
      onSelect: () =>
        void changeProject(project, { archived: !project.archived }),
    },
    {
      label: t("Delete", "Удалить"),
      icon: "trash",
      hotkey: "Backspace",
      danger: true,
      onSelect: () => deleteProject(project),
    },
  ];
}

function useDropZone(
  taken: readonly string[],
  onAdd: (context: ProjectContext) => void,
) {
  const read = useProjectFiles();
  const [over, setOver] = useState(false);
  const hover = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    setOver(true);
  };
  return {
    "data-over": over || undefined,
    onDragEnter: hover,
    onDragOver: hover,
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null))
        setOver(false);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setOver(false);
      void droppedFiles(event.dataTransfer)
        .then(({ files, folder }) => read(files, folder, taken))
        .then((files) => {
          if (files.length) onAdd({ ...emptyContext, files });
        })
        .catch(() => {});
    },
  };
}

type Chip = Readonly<{
  key: string;
  icon: IconName;
  label: string;
  remove: () => void;
  open?: () => void;
}>;
function Chips({ items }: { items: readonly Chip[] }) {
  const { t } = usePreferences();
  return (
    <ul className="gx-chips">
      {items.map((item) => (
        <li key={item.key}>
          <Icon name={item.icon} />
          {item.open ? (
            <button
              type="button"
              className="gx-chip-open"
              title={item.label}
              onClick={item.open}
            >
              {item.label}
            </button>
          ) : (
            <span title={item.label}>{item.label}</span>
          )}
          <button
            type="button"
            aria-label={t(`Remove ${item.label}`, `Убрать ${item.label}`)}
            onClick={item.remove}
          >
            <Icon name="close" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function ProjectForm({
  project,
  onClose,
  onSaved,
}: {
  project: Project | null;
  onClose: () => void;
  onSaved: (project: Project) => void;
}) {
  const { t, explain } = usePreferences();
  const { report } = useFeedback();
  const { refreshProjects } = useWorkspace();
  const apply = useApplyContext();
  const [name, setName] = useState(project?.name ?? "");
  const [look, setLook] = useState({
    icon: project?.icon ?? null,
    color: project?.color ?? null,
  });
  const [instructions, setInstructions] = useState(project?.instructions ?? "");
  const [context, setContext] = useState(emptyContext);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const taken = [...context.files, ...context.library].map((file) => file.name);
  const add = (part: ProjectContext) =>
    setContext((now) => ({
      files: [...now.files, ...part.files],
      library: [
        ...now.library,
        ...part.library.filter(
          (item) => !now.library.some((old) => old.id === item.id),
        ),
      ],
      chats: [
        ...now.chats,
        ...part.chats.filter(
          (item) => !now.chats.some((old) => old.id === item.id),
        ),
      ],
      repository: part.repository ?? now.repository,
      folder: part.folder ?? now.folder,
    }));
  const drop = useDropZone(taken, add);
  const { folder, repository } = context;
  const chips: readonly Chip[] = [
    ...(repository
      ? [
          {
            key: "repository",
            icon: "branch" as const,
            label: repository,
            remove: () => setContext((now) => ({ ...now, repository: null })),
          },
        ]
      : []),
    ...(folder
      ? [
          {
            key: "folder",
            icon: "code" as const,
            label: folder.name,
            remove: () => setContext((now) => ({ ...now, folder: null })),
          },
        ]
      : []),
    ...context.files.map((file) => ({
      key: `file-${file.name}`,
      icon: "file" as const,
      label: file.name,
      remove: () =>
        setContext((now) => ({
          ...now,
          files: now.files.filter((item) => item !== file),
        })),
    })),
    ...context.library.map((item) => ({
      key: `library-${item.id}`,
      icon: "library" as const,
      label: item.name,
      remove: () =>
        setContext((now) => ({
          ...now,
          library: now.library.filter((old) => old !== item),
        })),
    })),
    ...context.chats.map((item) => ({
      key: `chat-${item.id}`,
      icon: "chat" as const,
      label: item.name,
      remove: () =>
        setContext((now) => ({
          ...now,
          chats: now.chats.filter((old) => old !== item),
        })),
    })),
  ];

  async function save(close: () => void) {
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    let saved: Project;
    try {
      saved = await api.saveProject({
        ...(project ? { id: project.id } : {}),
        name: name.trim(),
        instructions: instructions.trim(),
        ...look,
      });
    } catch (failure) {
      setError(explain(failure));
      setSaving(false);
      return;
    }
    if (!project)
      await apply(saved.id, context).catch((failure: unknown) =>
        report(failure),
      );
    await refreshProjects().catch(() => {});
    close();
    onSaved(saved);
  }

  return (
    <Dialog
      title={
        project
          ? t("Project settings", "Настройки проекта")
          : t("New project", "Новый проект")
      }
      onClose={onClose}
    >
      {(close) => (
        <>
          <div className="gx-field">
            <label htmlFor="project-name">{t("Name", "Название")}</label>
            <div className="gx-named">
              <GlyphPicker {...look} onChange={setLook} />
              <input
                id="project-name"
                data-autofocus
                value={name}
                maxLength={100}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing)
                    void save(close);
                }}
              />
            </div>
          </div>
          <label className="gx-field">
            <span>
              {project
                ? t("Instructions", "Инструкции")
                : t(
                    "What do you want to work on? (optional)",
                    "Над чем работаете? (необязательно)",
                  )}
            </span>
            <textarea
              className="gx-input"
              rows={project ? 6 : 3}
              value={instructions}
              maxLength={8_000}
              placeholder={t(
                "Genyxo will keep this in mind in every chat of the project",
                "Genyxo учтёт это в каждом чате проекта",
              )}
              onChange={(event) => setInstructions(event.target.value)}
            />
          </label>
          {!project && (
            <div className="gx-field">
              <span>{t("Context (optional)", "Контекст (необязательно)")}</span>
              <div className="gx-context" {...drop}>
                {chips.length > 0 ? (
                  <Chips items={chips} />
                ) : (
                  <p>
                    {t(
                      "Drop files or a folder here, or add…",
                      "Перетащите файлы или папку либо добавьте…",
                    )}
                  </p>
                )}
                <AddContext
                  taken={taken}
                  repository={repository}
                  onAdd={add}
                  busy={saving}
                />
              </div>
            </div>
          )}
          {error && (
            <p className="gx-field-error" role="alert">
              {error}
            </p>
          )}
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button
              tone="primary"
              busy={saving}
              disabled={!name.trim()}
              onClick={() => void save(close)}
            >
              {project
                ? t("Save", "Сохранить")
                : t("Create project", "Создать проект")}
            </Button>
          </footer>
        </>
      )}
    </Dialog>
  );
}

export function ProjectsView() {
  const { t } = usePreferences();
  const {
    projects,
    projectsFailed,
    refreshProjects,
    navigate,
    changeProject,
    deleteProjects,
  } = useWorkspace();
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  const [query, setQuery] = useKept("projects.query", "");
  const [state, setState] = useKept<"active" | "archived">("projects.state", "active");
  const [sort, setSort] = useKept<"updated" | "created" | "name">("projects.sort", "updated");
  const shown = (projects ?? [])
    .filter(
      (project) =>
        project.archived === (state === "archived") &&
        includesText(query, project.name, project.instructions),
    )
    .sort(
      sort === "name"
        ? byName((project) => project.name)
        : (first, second) =>
            sort === "created"
              ? second.createdAt.localeCompare(first.createdAt)
              : second.updatedAt.localeCompare(first.updatedAt),
    );
  const pinned = shown.filter((project) => project.pinned);
  const others = shown.filter((project) => !project.pinned);
  useSignal("project", () => setEditing("new"));
  const selection = useSelection(shown);
  const ago = useTimeAgo();
  const menu = useProjectMenu();
  const cards = (items: readonly Project[]) => (
    <ul
      className="gx-cards is-picking"
      data-selecting={selection.selecting || undefined}
    >
      {items.map((project) => (
        <Card
          key={project.id}
          glyph={<ProjectGlyph icon={project.icon} color={project.color} />}
          title={project.name}
          note={ago(sort === "created" ? project.createdAt : project.updatedAt)}
          hint={project.instructions || undefined}
          unread={project.unread}
          pinned={project.pinned}
          items={menu(project, () => setEditing(project))}
          selected={selection.has(project.id)}
          mark={
            <SelectBox
              id={project.id}
              name={project.name}
              selection={selection}
            />
          }
          onOpen={() =>
            selection.selecting
              ? selection.toggle(project.id)
              : navigate({ page: "project", id: project.id })
          }
          onPin={() => void changeProject(project, { pinned: !project.pinned })}
        />
      ))}
    </ul>
  );
  const changeAll = (patch: Readonly<{ pinned?: boolean; archived?: boolean }>) => {
    for (const project of selection.chosen) void changeProject(project, patch);
    selection.clear();
  };
  return (
    <Page
      keep="projects"
      ready={projects !== null}
      title={t("Projects", "Проекты")}
      action={
        <div className="gx-tools">
          <SearchButton
            value={query}
            label={t("Search projects", "Поиск проектов")}
            onChange={setQuery}
          />
          <FilterMenu
            groups={[
              filterGroup(
                t("Sort by", "Сортировать по"),
                sort,
                [
                  ["updated", t("Last updated", "Дате изменения")],
                  ["created", t("Created", "Дате создания")],
                  ["name", t("A to Z", "Названию")],
                ],
                setSort,
              ),
              filterGroup(
                t("Show", "Показать"),
                state,
                [
                  ["active", t("Active", "Активные")],
                  ["archived", t("Archive", "Архив")],
                ],
                setState,
              ),
            ]}
          />
          <Button tone="primary" onClick={() => setEditing("new")}>
            {t("New project", "Новый проект")}
          </Button>
        </div>
      }
    >
      {projects === null && !projectsFailed && <Loading rows={6} shape="cards" />}
      {projects === null && projectsFailed && (
        <Empty
          title={t("Projects did not load", "Проекты не загрузились")}
          action={
            <Button onClick={() => void refreshProjects().catch(() => {})}>
              {t("Try again", "Повторить")}
            </Button>
          }
        />
      )}
      {projects !== null && shown.length === 0 && query !== "" && (
        <NoMatches onReset={() => setQuery("")} />
      )}
      {projects !== null &&
        shown.length === 0 &&
        query === "" &&
        (state === "archived" ? (
          <Empty title={t("The archive is empty", "В архиве пусто")} />
        ) : (
          <Empty
            title={t("No projects yet", "Проектов пока нет")}
            text={t(
              "A project keeps chats, files and instructions on one topic together.",
              "Проект держит вместе чаты, файлы и инструкции по одной теме.",
            )}
          />
        ))}
      {pinned.length > 0 && (
        <section className="gx-card-group">
          <h2>{t("Pinned", "Закреплённые")}</h2>
          {cards(pinned)}
        </section>
      )}
      {others.length > 0 && (
        <section className="gx-card-group">
          {pinned.length > 0 && <h2>{t("All projects", "Все проекты")}</h2>}
          {cards(others)}
        </section>
      )}
      <SelectionBar selection={selection}>
        <IconButton
          icon="pin"
          label={
            selection.chosen.every((project) => project.pinned)
              ? t("Unpin", "Открепить")
              : t("Pin", "Закрепить")
          }
          onClick={() => {
            const pinned = !selection.chosen.every((item) => item.pinned);
            changeAll({ pinned });
          }}
        />
        <IconButton
          icon="archive"
          label={
            state === "archived"
              ? t("Restore from archive", "Вернуть из архива")
              : t("Archive", "В архив")
          }
          onClick={() => changeAll({ archived: state !== "archived" })}
        />
        <IconButton
          icon="trash"
          label={t("Delete", "Удалить")}
          onClick={() => {
            deleteProjects(selection.chosen);
            selection.clear();
          }}
        />
      </SelectionBar>
      {editing && (
        <ProjectForm
          key={editing === "new" ? "new" : editing.id}
          project={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(project) => {
            if (editing === "new") navigate({ page: "project", id: project.id });
          }}
        />
      )}
    </Page>
  );
}

export function ProjectView({ id }: { id: number }) {
  const { t, explain } = usePreferences();
  const { notify, report, confirm } = useFeedback();
  const { back: goBack,
    projects,
    refreshProjects,
    navigate,
    newChat,
    openConversation,
    changeProject,
  } = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const menu = useProjectMenu();
  const apply = useApplyContext();
  const folderId = useLinkedFolder(id);
  const loadFolder = useCallback(
    async () =>
      folderId
        ? ((await codeApi.projects()).find((item) => item.id === folderId) ??
          null)
        : null,
    [folderId],
  );
  const folder = useRemote(loadFolder).data;
  const project = projects?.find((item) => item.id === id);
  const load = useCallback(async () => {
    const found = [];
    for (let offset = 0; offset < 200; offset += 50) {
      const page = await api.conversations({ offset });
      found.push(...page.items.filter((item) => item.projectId === id));
      if (!page.hasMore) break;
    }
    return found;
  }, [id]);
  const chats = useRemote(load);
  const unread = project?.unread ?? false;
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !project) return;
    setSeen(true);
    if (unread) void changeProject(project, { unread: false });
  }, [changeProject, project, seen, unread]);
  const add = (context: ProjectContext) => {
    setAdding(true);
    void apply(id, context)
      .catch((error: unknown) => report(error))
      .then(refreshProjects)
      .then(() => (context.chats.length ? chats.reload() : undefined))
      .catch(() => {})
      .finally(() => setAdding(false));
  };
  const drop = useDropZone(project?.files ?? [], add);

  const back = {
    label: t("Back", "Назад"),
    onClick: () => (goBack ? goBack() : navigate({ page: "projects" })),
  };
  if (projects === null)
    return (
      <Page title="" back={back}>
        <Loading rows={3} shape="project" />
      </Page>
    );
  if (!project)
    return (
      <Page title={t("Project", "Проект")} back={back}>
        <Empty
          title={t("Project not found", "Проект не найден")}
          action={
            <Button onClick={() => navigate({ page: "projects" })}>
              {t("All projects", "Все проекты")}
            </Button>
          }
        />
      </Page>
    );

  const removeFile = (name: string) =>
    confirm({
      title: t("Remove file?", "Убрать файл?"),
      text: t(
        `“${name}” will no longer be used in this project.`,
        `«${name}» больше не будет использоваться в проекте.`,
      ),
      action: t("Remove", "Убрать"),
      onConfirm: function remove() {
        void api
          .saveProject({ id, removeFileIds: [name] })
          .then(refreshProjects)
          .catch((error: unknown) => report(error, remove));
      },
    });
  const { repository } = project;
  const chips: readonly Chip[] = [
    ...(repository
      ? [
          {
            key: "repository",
            icon: "branch" as const,
            label: repository,
            open: () => openExternal(`https://github.com/${repository}`),
            remove: () => void changeProject(project, { repository: null }),
          },
        ]
      : []),
    ...(folder
      ? [
          {
            key: "folder",
            icon: "code" as const,
            label: folder.name,
            open: () => {
              saveProject(folder.id);
              navigate({ page: "code" });
            },
            remove: () => linkFolder(id, null),
          },
        ]
      : []),
    ...project.files.map((name) => ({
      key: `file-${name}`,
      icon: "file" as const,
      label: name,
      remove: () => removeFile(name),
    })),
  ];

  return (
    <Page
      title={project.name}
      back={back}
      glyph={<ProjectGlyph icon={project.icon} color={project.color} />}
      action={
        <div className="gx-actions">
          <Menu
            className="gx-icon-button"
            label={t("Project actions", "Действия с проектом")}
            trigger={<Icon name="more" />}
            items={menu(project, () => setEditing(true))}
          />
          <Button tone="primary" icon="compose" onClick={() => newChat(id)}>
            {t("New chat", "Новый чат")}
          </Button>
        </div>
      }
    >
      <section className="gx-block">
        <header>
          <h2>{t("Instructions", "Инструкции")}</h2>
          <Button tone="plain" onClick={() => setEditing(true)}>
            {project.instructions
              ? t("Edit", "Изменить")
              : t("Add", "Добавить")}
          </Button>
        </header>
        <p className="gx-block-text">
          {project.instructions || t("Not set.", "Не заданы.")}
        </p>
      </section>
      <section className="gx-block">
        <header>
          <h2>
            {t("Context", "Контекст")}
            {project.files.length > 0 && (
              <small>
                {project.files.length}/{PROJECT_FILES}
              </small>
            )}
          </h2>
        </header>
        <div className="gx-context" {...drop}>
          {chips.length > 0 ? (
            <Chips items={chips} />
          ) : (
            <p>
              {t(
                "Drop files or a folder here, or add…",
                "Перетащите файлы или папку либо добавьте…",
              )}
            </p>
          )}
          <AddContext
            taken={project.files}
            repository={repository}
            onAdd={add}
            busy={adding}
          />
        </div>
      </section>
      <section className="gx-block">
        <header>
          <h2>{t("Chats", "Чаты")}</h2>
        </header>
        {chats.loading && !chats.data && <Loading rows={4} shape="tasks" />}
        {chats.error !== null && (
          <Problem
            text={explain(chats.error)}
            onRetry={() => void chats.reload()}
          />
        )}
        {chats.data?.length === 0 && (
          <p className="gx-block-text">
            {t("No chats here yet.", "Здесь пока нет чатов.")}
          </p>
        )}
        {chats.data && chats.data.length > 0 && (
          <ul className="gx-list">
            {chats.data.map((chat) => (
              <li key={chat.id}>
                <button
                  type="button"
                  className="gx-list-main"
                  onClick={() => openConversation(chat)}
                >
                  <span>
                    <strong>{chat.title}</strong>
                  </span>
                  <Moment at={chat.lastActivityAt} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {editing && (
        <ProjectForm
          project={project}
          onClose={() => setEditing(false)}
          onSaved={() => notify(t("Saved", "Сохранено"))}
        />
      )}
    </Page>
  );
}
