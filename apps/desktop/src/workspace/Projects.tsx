import { useCallback, useRef, useState } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import { readAttachment } from "./attachments";
import type { Project } from "./contracts";
import { usePreferences } from "./preferences-context";
import { useSignal } from "./signals";
import {
  Button,
  Dialog,
  Empty,
  Icon,
  Loading,
  Menu,
  Page,
  Problem,
  useFeedback,
} from "./ui";
import { useRemote } from "./use-remote";

function useDate() {
  const { locale } = usePreferences();
  return (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleDateString(locale, { day: "numeric", month: "short" });
  };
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
  const { refreshProjects } = useWorkspace();
  const [name, setName] = useState(project?.name ?? "");
  const [instructions, setInstructions] = useState(project?.instructions ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || saving) return;
            setSaving(true);
            setError(null);
            api
              .saveProject({
                ...(project ? { id: project.id } : {}),
                name: name.trim(),
                instructions: instructions.trim(),
              })
              .then(async (saved) => {
                await refreshProjects().catch(() => {});
                close();
                onSaved(saved);
              })
              .catch((failure: unknown) => {
                setError(explain(failure));
                setSaving(false);
              });
          }}
        >
          <label className="gx-field">
            <span>{t("Name", "Название")}</span>
            <input
              className="gx-input"
              data-autofocus
              value={name}
              maxLength={100}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="gx-field">
            <span>{t("Instructions", "Инструкции")}</span>
            <textarea
              className="gx-input"
              rows={6}
              value={instructions}
              maxLength={8_000}
              placeholder={t(
                "What Genyxo should know in every chat of this project",
                "Что Genyxo учитывать в каждом чате проекта",
              )}
              onChange={(event) => setInstructions(event.target.value)}
            />
          </label>
          {error && (
            <p className="gx-field-error" role="alert">
              {error}
            </p>
          )}
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button
              tone="primary"
              type="submit"
              busy={saving}
              disabled={!name.trim()}
            >
              {project ? t("Save", "Сохранить") : t("Create", "Создать")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

export function ProjectsView() {
  const { t } = usePreferences();
  const { projects, projectsFailed, refreshProjects, navigate } =
    useWorkspace();
  const [creating, setCreating] = useState(false);
  useSignal("project", () => setCreating(true));
  const date = useDate();
  return (
    <Page
      title={t("Projects", "Проекты")}
      action={
        <Button tone="primary" icon="plus" onClick={() => setCreating(true)}>
          {t("New project", "Новый проект")}
        </Button>
      }
    >
      {projects === null && !projectsFailed && <Loading />}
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
      {projects?.length === 0 && (
        <Empty
          title={t("No projects yet", "Проектов пока нет")}
          text={t(
            "A project keeps chats, files and instructions on one topic together.",
            "Проект держит вместе чаты, файлы и инструкции по одной теме.",
          )}
        />
      )}
      {projects && projects.length > 0 && (
        <ul className="gx-list">
          {projects.map((project) => (
            <li key={project.id}>
              <button
                type="button"
                className="gx-list-main"
                onClick={() => navigate({ page: "project", id: project.id })}
              >
                <Icon name="folder" />
                <span>
                  <strong>{project.name}</strong>
                  {project.instructions && <small>{project.instructions}</small>}
                </span>
                <time>{date(project.updatedAt)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
      {creating && (
        <ProjectForm
          project={null}
          onClose={() => setCreating(false)}
          onSaved={(project) => navigate({ page: "project", id: project.id })}
        />
      )}
    </Page>
  );
}

export function ProjectView({ id }: { id: number }) {
  const { t, explain } = usePreferences();
  const { notify, report, confirm } = useFeedback();
  const { projects, refreshProjects, navigate, newChat, openConversation } =
    useWorkspace();
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const date = useDate();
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

  if (projects === null) return <Page title=""><Loading /></Page>;
  if (!project)
    return (
      <Page title={t("Project", "Проект")}>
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

  async function upload(source: FileList | null) {
    if (!project || !source?.length) return;
    setUploading(true);
    try {
      const files = [];
      for (const file of source) {
        const read = await readAttachment(file);
        if (typeof read === "string") {
          notify(
            read === "large"
              ? t(
                  `“${file.name}” is larger than 1.4 MB.`,
                  `«${file.name}» больше 1,4 МБ.`,
                )
              : t(
                  `“${file.name}” cannot be read as text.`,
                  `«${file.name}» не читается как текст.`,
                ),
            { tone: "error" },
          );
          return;
        }
        files.push(read);
      }
      await api.saveProject({ id, name: project.name, files });
      await refreshProjects();
    } catch (error) {
      report(error);
    } finally {
      setUploading(false);
    }
  }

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
          .saveProject({ id, name: project.name, removeFileIds: [name] })
          .then(refreshProjects)
          .catch((error: unknown) => report(error, remove));
      },
    });

  return (
    <Page
      title={project.name}
      action={
        <div className="gx-actions">
          <Menu
            className="gx-icon-button"
            label={t("Project actions", "Действия с проектом")}
            trigger={<Icon name="more" />}
            items={[
              {
                label: t("Settings", "Настройки"),
                icon: "settings",
                onSelect: () => setEditing(true),
              },
              "-",
              {
                label: t("Delete project", "Удалить проект"),
                icon: "trash",
                danger: true,
                onSelect: () =>
                  confirm({
                    title: t("Delete project?", "Удалить проект?"),
                    text: t(
                      `“${project.name}”, its files and instructions will be deleted permanently. Chats stay in the history.`,
                      `«${project.name}», его файлы и инструкции удалятся без возможности восстановления. Чаты останутся в истории.`,
                    ),
                    action: t("Delete", "Удалить"),
                    onConfirm: function remove() {
                      void api
                        .deleteProject(id)
                        .then(refreshProjects)
                        .then(() => navigate({ page: "projects" }))
                        .catch((error: unknown) => report(error, remove));
                    },
                  }),
              },
            ]}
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
          {project.instructions ||
            t("Not set.", "Не заданы.")}
        </p>
      </section>
      <section className="gx-block">
        <header>
          <h2>{t("Files", "Файлы")}</h2>
          <Button
            tone="plain"
            busy={uploading}
            onClick={() => picker.current?.click()}
          >
            {t("Add", "Добавить")}
          </Button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              void upload(event.target.files).finally(() => {
                if (picker.current) picker.current.value = "";
              });
            }}
          />
        </header>
        {project.files.length ? (
          <ul className="gx-chips">
            {project.files.map((name) => (
              <li key={name}>
                <Icon name="file" />
                <span>{name}</span>
                <button
                  type="button"
                  aria-label={t(`Remove ${name}`, `Убрать ${name}`)}
                  onClick={() => removeFile(name)}
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="gx-block-text">
            {t(
              "Up to 5 documents that Genyxo reads in every chat.",
              "До 5 документов, которые Genyxo читает в каждом чате.",
            )}
          </p>
        )}
      </section>
      <section className="gx-block">
        <header>
          <h2>{t("Chats", "Чаты")}</h2>
        </header>
        {chats.loading && !chats.data && <Loading rows={3} />}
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
                  <time>{date(chat.lastActivityAt)}</time>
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
