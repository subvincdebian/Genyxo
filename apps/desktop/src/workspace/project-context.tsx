import { useCallback, useEffect, useRef, useState } from "react";
import { api, type TurnFile } from "./api";
import { useWorkspace } from "./app-context";
import { readAttachment } from "./attachments";
import { includesText } from "./catalog-filters";
import { codeApi, type CodeProject } from "./code-api";
import type { Conversation, LibraryItem } from "./contracts";
import { linkFolder } from "./local-marks";
import { usePreferences } from "./preferences-context";
import {
  chooseDocuments,
  inBatches,
  isSecret,
  PROJECT_FILES,
  repositoryName,
  uniqueName,
  type FoundFile,
} from "./project-documents";
import {
  Button,
  Dialog,
  Empty,
  Icon,
  Loading,
  Menu,
  Problem,
  SearchField,
  useFeedback,
  type MenuEntry,
} from "./ui";
import { useRemote } from "./use-remote";

type Picked = Readonly<{ id: number; name: string }>;
export type ProjectContext = Readonly<{
  files: readonly TurnFile[];
  library: readonly Picked[];
  chats: readonly Picked[];
  repository: string | null;
  folder: CodeProject | null;
}>;
export const emptyContext: ProjectContext = {
  files: [],
  library: [],
  chats: [],
  repository: null,
  folder: null,
};

export function useProjectFiles() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  return useCallback(
    async (
      found: readonly FoundFile[],
      folder: boolean,
      taken: readonly string[],
    ): Promise<readonly TurnFile[]> => {
      const room = PROJECT_FILES - taken.length;
      const chosen = folder
        ? chooseDocuments(found, room)
        : found.filter(({ path }) => !isSecret(path)).slice(0, Math.max(0, room));
      const names = new Set(taken);
      const files: TurnFile[] = [];
      for (const { path, file } of chosen) {
        const read = file.type.startsWith("image/")
          ? "unsupported"
          : await readAttachment(file).catch(() => "unsupported" as const);
        if (typeof read === "string") continue;
        const name = uniqueName(
          (folder ? path.split("/").slice(1).join("/") || path : read.name)
            .replaceAll("/", " › ")
            .slice(-200),
          names,
        );
        names.add(name);
        files.push({ ...read, name });
      }
      const skipped = found.length - files.length;
      if (skipped > 0)
        notify(
          t(
            `Added ${files.length} of ${found.length}. A project keeps up to ${PROJECT_FILES} text documents of up to 1.4 MB; images, archives, keys and service files are skipped.`,
            `Добавлено ${files.length} из ${found.length}. В проекте до ${PROJECT_FILES} текстовых документов до 1,4 МБ; картинки, архивы, ключи и служебные файлы пропускаются.`,
          ),
          { tone: files.length ? "info" : "error" },
        );
      return files;
    },
    [notify, t],
  );
}

export function useApplyContext() {
  const { changeConversation } = useWorkspace();
  return useCallback(
    async (id: number, context: ProjectContext) => {
      if (context.folder) linkFolder(id, context.folder.id);
      if (context.library.length || context.repository)
        await api.saveProject({
          id,
          ...(context.repository ? { repository: context.repository } : {}),
          ...(context.library.length
            ? { libraryIds: context.library.map((item) => item.id) }
            : {}),
        });
      for (const files of inBatches(context.files))
        await api.saveProject({ id, files });
      for (const chat of context.chats)
        await changeConversation(chat.id, { projectId: id });
    },
    [changeConversation],
  );
}

function Picker<T extends Picked>({
  title,
  empty,
  load,
  limit,
  onPick,
  onClose,
}: {
  title: string;
  empty: string;
  load: (query: string) => Promise<readonly T[]>;
  limit: number;
  onPick: (items: readonly T[]) => void;
  onClose: () => void;
}) {
  const { t, explain } = usePreferences();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 220);
    return () => clearTimeout(timer);
  }, [query]);
  const read = useCallback(() => load(search), [load, search]);
  const { data, error, reload } = useRemote(read);
  const [chosen, setChosen] = useState<ReadonlyMap<number, T>>(new Map());
  const toggle = (item: T) =>
    setChosen((now) => {
      const next = new Map(now);
      if (!next.delete(item.id) && next.size < limit) next.set(item.id, item);
      return next;
    });
  return (
    <Dialog title={title} className="is-picker" onClose={onClose}>
      {(close) => (
        <>
          <SearchField
            value={query}
            label={t("Search", "Поиск")}
            onChange={setQuery}
          />
          <div className="gx-picker-list">
            {!data && error === null && <Loading rows={6} shape="picker" />}
            {error !== null && (
              <Problem
                text={explain(error)}
                onRetry={() => void reload()}
              />
            )}
            {data?.length === 0 && error === null && (
              <Empty
                title={search ? t("Nothing found", "Ничего не найдено") : empty}
              />
            )}
            {error === null &&
              data?.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="checkbox"
                  className="gx-item"
                  aria-checked={chosen.has(item.id)}
                  onClick={() => toggle(item)}
                >
                  <span className="gx-check" aria-hidden="true">
                    <Icon name="check" />
                  </span>
                  <span className="gx-item-label">{item.name}</span>
                </button>
              ))}
          </div>
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button
              tone="primary"
              disabled={!chosen.size}
              onClick={() => {
                onPick([...chosen.values()]);
                close();
              }}
            >
              {t("Add", "Добавить")}
              {chosen.size > 0 && ` · ${chosen.size}`}
            </Button>
          </footer>
        </>
      )}
    </Dialog>
  );
}

export function RepositoryDialog({
  value,
  onSave,
  onClose,
}: {
  value: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [link, setLink] = useState(value);
  const name = repositoryName(link);
  return (
    <Dialog
      title={t("GitHub repository", "Репозиторий GitHub")}
      className="is-small"
      onClose={onClose}
    >
      {(close) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!name) return;
            onSave(name);
            close();
          }}
        >
          <label className="gx-field">
            <span>{t("Link", "Ссылка")}</span>
            <input
              className="gx-input"
              data-autofocus
              spellCheck={false}
              value={link}
              maxLength={300}
              placeholder="github.com/owner/repository"
              aria-invalid={link.trim() !== "" && !name}
              onChange={(event) => setLink(event.target.value)}
            />
          </label>
          <p className="gx-note">
            {t(
              "Genyxo reads the code through your own GitHub plugin. Connect it in Plugins first.",
              "Genyxo читает код через ваш плагин GitHub. Сначала подключите его в «Плагинах».",
            )}
          </p>
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button tone="primary" type="submit" disabled={!name}>
              {t("Add", "Добавить")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

export function AddContext({
  taken,
  repository,
  onAdd,
  busy = false,
}: {
  taken: readonly string[];
  repository: string | null;
  onAdd: (context: ProjectContext) => void;
  busy?: boolean;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const read = useProjectFiles();
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [dialog, setDialog] = useState<
    "repository" | "chats" | "library" | null
  >(null);
  const add = (part: Partial<ProjectContext>) =>
    onAdd({ ...emptyContext, ...part });
  const loadChats = useCallback(async (query: string) => {
    const found: Conversation[] = [];
    for (let offset = 0; offset < 200; offset += 50) {
      const page = await api.conversations({ offset });
      found.push(...page.items);
      if (!page.hasMore) break;
    }
    return found
      .filter((chat) => !chat.projectId && includesText(query, chat.title))
      .map((chat) => ({ id: chat.id, name: chat.title || "…" }));
  }, []);
  const loadLibrary = useCallback(
    async (search: string): Promise<readonly LibraryItem[]> =>
      (
        await api.library({ tab: "documents", ...(search ? { search } : {}) })
      ).items,
    [],
  );
  async function choose(list: FileList | null, whole: boolean) {
    if (!list?.length) return;
    const found = [...list].map((file) => ({
      path: file.webkitRelativePath || file.name,
      file,
    }));
    const next = await read(found, whole, taken);
    if (next.length) add({ files: next });
  }
  const items: readonly MenuEntry[] = [
    {
      label: repository
        ? t("Change repository", "Сменить репозиторий")
        : t("Add repository", "Добавить репозиторий"),
      icon: "branch",
      onSelect: () => setDialog("repository"),
    },
    {
      label: t("Add chats", "Добавить чаты"),
      icon: "chat",
      onSelect: () => setDialog("chats"),
    },
    "-",
    {
      label: t("Upload files", "Загрузить файлы"),
      icon: "attach",
      onSelect: () => files.current?.click(),
    },
    {
      label: t("Upload folder", "Загрузить папку"),
      icon: "folder",
      onSelect: () => folder.current?.click(),
    },
    {
      label: t("Link local folder", "Связать локальную папку"),
      hint: t("Files stay on this computer", "Файлы остаются на компьютере"),
      icon: "code",
      onSelect: () =>
        void codeApi.open().then(
          (item) => item && add({ folder: item }),
          () =>
            notify(
              t("The folder did not open.", "Папка не открылась."),
              { tone: "error" },
            ),
        ),
    },
    "-",
    {
      label: t("Add from library", "Добавить из библиотеки"),
      icon: "library",
      onSelect: () => setDialog("library"),
    },
  ];
  return (
    <>
      <Menu
        className="gx-icon-button"
        label={t("Add context", "Добавить контекст")}
        trigger={busy ? <span className="gx-spinner" /> : <Icon name="plus" />}
        disabled={busy}
        items={items}
      />
      <input
        ref={files}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const input = event.currentTarget;
          void choose(input.files, false).finally(() => (input.value = ""));
        }}
      />
      <input
        ref={(element) => {
          folder.current = element;
          if (element) element.webkitdirectory = true;
        }}
        type="file"
        hidden
        onChange={(event) => {
          const input = event.currentTarget;
          void choose(input.files, true).finally(() => (input.value = ""));
        }}
      />
      {dialog === "repository" && (
        <RepositoryDialog
          value={repository ?? ""}
          onSave={(name) => add({ repository: name })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "chats" && (
        <Picker
          title={t("Add chats", "Добавить чаты")}
          empty={t("No free chats", "Свободных чатов нет")}
          load={loadChats}
          limit={50}
          onPick={(chats) => add({ chats })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "library" && (
        <Picker
          title={t("Add from library", "Добавить из библиотеки")}
          empty={t("No documents yet", "Документов пока нет")}
          load={loadLibrary}
          limit={Math.max(0, PROJECT_FILES - taken.length)}
          onPick={(library) => add({ library })}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
