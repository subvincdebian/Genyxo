import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { useChatActions } from "./chat-actions";
import { filterGroup } from "./catalog-filters";
import { readUpload } from "./library-upload";
import { setLibraryLayout, useLibraryLayout } from "./local-marks";
import type { LibraryItem } from "./contracts";
import { Markdown, openExternal, RemoteImage } from "./Markdown";
import { NameDialog } from "./NameDialog";
import { artifacts, useWorkspace } from "./app-context";
import { useArtifactKinds } from "./artifact-kinds";
import { kindOf } from "./artifact-types";
import { CreateMenu } from "./CreateMenu";
import { signal } from "./signals";
import { usePreferences } from "./preferences-context";
import {
  Button,
  Dialog,
  Empty,
  FilterMenu,
  Icon,
  IconButton,
  Loading,
  Menu,
  Page,
  SearchButton,
  Segments,
  useFeedback,
  type IconName,
} from "./ui";
import { download } from "./download-item";
import { useKept } from "./use-kept";
import { useRemote } from "./use-remote";

const icons: Readonly<Record<string, IconName>> = {
  image: "image",
  video: "video",
  audio: "sound",
  document: "file",
};

function Preview({ item }: { item: LibraryItem }) {
  const host = useRef<HTMLSpanElement>(null);
  const kinds = useArtifactKinds();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisible(true);
        observer.disconnect();
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <span
      ref={host}
      className="gx-thumb"
      data-tint={item.artifactId ? kinds[kindOf(item.url)].tint : undefined}
    >
      {item.type === "image" && item.url && visible ? (
        <RemoteImage url={item.url} alt="" />
      ) : (
        <Icon
          name={
            item.artifactId
              ? kinds[kindOf(item.url)].icon
              : (icons[item.type] ?? "file")
          }
        />
      )}
    </span>
  );
}

export function Viewer({
  item,
  onClose,
}: {
  item: LibraryItem;
  onClose: () => void;
}) {
  const { t, explain } = usePreferences();
  const { report } = useFeedback();
  const load = useCallback(() => api.libraryItem(item.id), [item.id]);
  const { data, error } = useRemote(load);
  const url = data?.url ?? item.url;
  return (
    <Dialog title={item.name} className="is-wide" onClose={onClose}>
      {(close) => (
        <>
          <div className="gx-viewer">
            {item.type === "image" && url ? (
              <RemoteImage url={url} alt={item.name} />
            ) : data?.content ? (
              <Markdown source={data.content} />
            ) : error === null && !data ? (
              <Loading rows={7} shape="document" />
            ) : (
              <p className="gx-block-text">
                {error === null
                  ? t(
                      "This file opens in the browser.",
                      "Этот файл открывается в браузере.",
                    )
                  : explain(error)}
              </p>
            )}
          </div>
          <footer className="gx-dialog-actions">
            {url?.startsWith("https://") && (
              <Button icon="external" onClick={() => openExternal(url)}>
                {t("Open in the browser", "Открыть в браузере")}
              </Button>
            )}
            {(data?.content || (item.type === "image" && url)) && (
              <Button onClick={() => void download(data ?? item).catch(report)}>
                {t("Download", "Скачать")}
              </Button>
            )}
            <Button tone="primary" onClick={close}>
              {t("Done", "Готово")}
            </Button>
          </footer>
        </>
      )}
    </Dialog>
  );
}

export function LibraryView({ initial }: { initial?: string }) {
  const { t, explain, locale } = usePreferences();
  const { notify, report, confirm } = useFeedback();
  const { projects, refreshProjects, conversations } = useWorkspace();
  const show = (item: LibraryItem) => {
    if (item.artifactId)
      signal(
        "artifact",
        artifacts.open(item.artifactId, kindOf(item.url), item.name),
      );
    else setOpened(item);
  };
  const { open } = useChatActions();
  const goToChat = (id: number | null) => {
    if (!id) return;
    const chat = conversations?.find((row) => row.id === id);
    open({
      id,
      title: chat?.title ?? "",
      projectId: chat?.projectId ?? null,
    });
  };
  const layout = useLibraryLayout();
  const picker = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [tab, setTab] = useKept("library.tab", "all");
  const [query, setQuery] = useKept("library.query", "", initial);
  const [search, setSearch] = useState(query.trim());
  const [sort, setSort] = useKept<"date" | "name">("library.sort", "date");
  const [opened, setOpened] = useState<LibraryItem | null>(null);
  const [renaming, setRenaming] = useState<LibraryItem | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 220);
    return () => clearTimeout(timer);
  }, [query]);
  const fetchPage = useCallback(
    (offset: number) =>
      api.library({
        ...(tab === "all" ? {} : { tab }),
        ...(search ? { search } : {}),
        ...(sort === "name" ? { sort } : {}),
        ...(offset ? { offset } : {}),
      }),
    [search, sort, tab],
  );
  const first = useCallback(() => fetchPage(0), [fetchPage]);
  const { data, error, loading, reload, change } = useRemote(first);

  const failed = (retry: () => void) => (reason: unknown) => {
    report(reason, retry);
    void reload();
  };
  const patch = (item: LibraryItem, values: Partial<LibraryItem>) =>
    change((page) => ({
      ...page,
      items: page.items
        .map((row) => (row.id === item.id ? { ...row, ...values } : row))
        .filter((row) => tab !== "favorites" || row.favorite),
    }));

  const chosen = (data?.items ?? []).filter((item) => selected.has(item.id));
  const select = (id: number) =>
    setSelected((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const clear = () => setSelected(new Set());
  const selecting = selected.size > 0;
  useEffect(() => {
    if (!selecting) return;
    const leave = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        document.querySelector("dialog[open], :popover-open")
      )
        return;
      event.preventDefault();
      setSelected(new Set());
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [selecting]);
  const documents = chosen.filter((item) => item.type === "document");
  const drop = (ids: ReadonlySet<number>) =>
    change((page) => ({
      ...page,
      items: page.items.filter((row) => !ids.has(row.id)),
    }));

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setUploading(true);
    let added = 0;
    try {
      for (const file of list) {
        const input = await readUpload(file);
        if (!input) continue;
        await api.createLibrary(input);
        added += 1;
      }
      if (added < list.length)
        notify(
          t(
            `Added ${added} of ${list.length}. Images, audio, video and text files of up to 1.4 MB fit here.`,
            `Добавлено ${added} из ${list.length}. Подходят картинки, аудио, видео и текстовые файлы до 1,4 МБ.`,
          ),
          { tone: added ? "info" : "error" },
        );
    } catch (reason) {
      report(reason);
    } finally {
      setUploading(false);
      if (added) await reload();
    }
  }
  const favorite = () => {
    const value = !chosen.every((item) => item.favorite);
    for (const item of chosen) patch(item, { favorite: value });
    void Promise.all(
      chosen.map((item) => api.updateLibrary(item.id, { isFavorite: value })),
    ).catch(failed(favorite));
    clear();
  };
  const removeChosen = () =>
    confirm({
      title: t(
        `Delete ${chosen.length} files?`,
        `Удалить файлы: ${chosen.length}?`,
      ),
      text: t(
        "They will be deleted permanently.",
        "Они удалятся без возможности восстановления.",
      ),
      action: t("Delete", "Удалить"),
      onConfirm: () =>
        void (async () => {
          const gone = new Set<number>();
          try {
            for (const item of chosen) {
              await api.deleteLibrary(item.id);
              if (item.artifactId) artifacts.forget(item.artifactId);
              gone.add(item.id);
            }
          } catch (reason) {
            report(reason);
          }
          drop(gone);
          clear();
        })(),
    });
  const addToProject = (id: number, name: string) =>
    void api
      .saveProject({ id, libraryIds: documents.map((item) => item.id) })
      .then(() => {
        notify(t(`Added to “${name}”`, `Добавлено в «${name}»`));
        clear();
        return refreshProjects().catch(() => {});
      })
      .catch((reason: unknown) => report(reason));

  return (
    <Page
      keep="library"
      ready={data !== null}
      title={t("Library", "Библиотека")}
      action={
        <div className="gx-tools">
          <SearchButton
            value={query}
            label={t("Search files", "Поиск файлов")}
            onChange={setQuery}
          />
          <FilterMenu
            groups={[
              filterGroup(
                t("Sort", "Сортировка"),
                sort,
                [
                  ["date", t("Newest first", "Сначала новые")],
                  ["name", t("Name", "По названию")],
                ],
                setSort,
              ),
            ]}
          />
          <IconButton
            className="gx-filter"
            icon={layout === "grid" ? "list" : "grid"}
            label={
              layout === "grid"
                ? t("Show as a list", "Показать списком")
                : t("Show as a grid", "Показать плиткой")
            }
            onClick={() =>
              setLibraryLayout(layout === "grid" ? "list" : "grid")
            }
          />
          <CreateMenu className="gx-button" named />
          <Button
            tone="primary"
            busy={uploading}
            onClick={() => picker.current?.click()}
          >
            {t("Upload", "Загрузить")}
          </Button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              const input = event.currentTarget;
              void upload(input.files).finally(() => (input.value = ""));
            }}
          />
        </div>
      }
    >
      <Segments
        label={t("Type", "Тип")}
        value={tab}
        onChange={(value) => {
          setTab(value);
          clear();
        }}
        options={[
          { id: "all", label: t("All", "Все") },
          { id: "images", label: t("Images", "Изображения") },
          { id: "videos", label: t("Videos", "Видео") },
          { id: "audio", label: t("Audio", "Аудио") },
          { id: "documents", label: t("Documents", "Документы") },
          { id: "favorites", label: t("Favorites", "Избранное") },
        ]}
      />
      {loading && !data && (
        <Loading
          rows={layout === "grid" ? 12 : 9}
          shape={layout === "grid" ? "grid" : "tiles"}
        />
      )}
      {error !== null && (
        <Empty
          title={t("The library did not load", "Библиотека не загрузилась")}
          text={explain(error)}
          action={
            <Button onClick={() => void reload()}>
              {t("Try again", "Повторить")}
            </Button>
          }
        />
      )}
      {error === null && data?.items.length === 0 && (
        <Empty
          title={
            search
              ? t("Nothing found", "Ничего не найдено")
              : t("Nothing here yet", "Здесь пока пусто")
          }
          text={
            search
              ? undefined
              : t(
                  "Everything you make with AI appears here: images, videos, audio and documents.",
                  "Сюда попадает всё, что вы создали с ИИ: изображения, видео, аудио и документы.",
                )
          }
        />
      )}
      {error === null && data && data.items.length > 0 && (
        <ul
          className={layout === "grid" ? "gx-grid" : "gx-grid is-list"}
          data-selecting={chosen.length > 0 || undefined}
          aria-busy={loading}
        >
          {data.items.map((item) => (
            <li
              key={item.id}
              data-selected={selected.has(item.id) || undefined}
            >
              <button
                type="button"
                className="gx-tile"
                onClick={() => (chosen.length ? select(item.id) : show(item))}
              >
                <Preview item={item} />
                <span className="gx-tile-name" title={item.name}>
                  {item.favorite && <Icon name="heart" />}
                  {item.name}
                </span>
                {layout === "list" && (
                  <time>
                    {new Date(item.createdAt).toLocaleDateString(locale, {
                      day: "numeric",
                      month: "short",
                    })}
                  </time>
                )}
              </button>
              <button
                type="button"
                role="checkbox"
                className="gx-check gx-tile-check"
                aria-checked={selected.has(item.id)}
                aria-label={t(`Select ${item.name}`, `Выбрать ${item.name}`)}
                onClick={() => select(item.id)}
              >
                <Icon name="check" />
              </button>
              <Menu
                className="gx-row-more"
                label={t(`Actions: ${item.name}`, `Действия: ${item.name}`)}
                title={t("Actions", "Действия")}
                trigger={<Icon name="more" />}
                items={[
                  {
                    label: item.favorite
                      ? t("Remove from favorites", "Убрать из избранного")
                      : t("Add to favorites", "В избранное"),
                    icon: "heart",
                    onSelect: function select() {
                      patch(item, { favorite: !item.favorite });
                      void api
                        .updateLibrary(item.id, { isFavorite: !item.favorite })
                        .catch(failed(select));
                    },
                  },
                  {
                    label: t("Rename", "Переименовать"),
                    icon: "pencil",
                    onSelect: () => setRenaming(item),
                  },
                  {
                    label: t("Download", "Скачать"),
                    icon: "external",
                    onSelect: () => void download(item).catch(report),
                  },
                  ...(item.conversationId
                    ? [
                        {
                          label: t("Go to the chat", "Перейти в чат"),
                          icon: "chat" as const,
                          onSelect: () => goToChat(item.conversationId),
                        },
                      ]
                    : []),
                  "-",
                  {
                    label: t("Delete", "Удалить"),
                    icon: "trash",
                    danger: true,
                    onSelect: () =>
                      confirm({
                        title: t("Delete file?", "Удалить файл?"),
                        text: t(
                          `“${item.name}” will be deleted permanently.`,
                          `«${item.name}» удалится без возможности восстановления.`,
                        ),
                        action: t("Delete", "Удалить"),
                        onConfirm: function remove() {
                          void api
                            .deleteLibrary(item.id)
                            .then(() => {
                              if (item.artifactId)
                                artifacts.forget(item.artifactId);
                              change((page) => ({
                                ...page,
                                items: page.items.filter(
                                  (row) => row.id !== item.id,
                                ),
                              }));
                            })
                            .catch(failed(remove));
                        },
                      }),
                  },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
      {error === null && data?.hasMore && (
        <Button
          className="gx-more"
          busy={more}
          onClick={function next() {
            setMore(true);
            void fetchPage(data.items.length)
              .then((page) =>
                change((current) => ({
                  hasMore: page.hasMore,
                  items: [...current.items, ...page.items],
                })),
              )
              .catch(failed(next))
              .finally(() => setMore(false));
          }}
        >
          {t("Show more", "Показать ещё")}
        </Button>
      )}
      {chosen.length > 0 && (
        <div className="gx-selection" role="toolbar">
          <span>
            {t(`Selected: ${chosen.length}`, `Выбрано: ${chosen.length}`)}
          </span>
          {chosen.length < (data?.items.length ?? 0) && (
            <Button
              tone="plain"
              onClick={() =>
                setSelected(new Set(data?.items.map((item) => item.id)))
              }
            >
              {t("Select all", "Выбрать все")}
            </Button>
          )}
          <IconButton
            icon="heart"
            label={
              chosen.every((item) => item.favorite)
                ? t("Remove from favorites", "Убрать из избранного")
                : t("Add to favorites", "В избранное")
            }
            onClick={favorite}
          />
          <Menu
            className="gx-icon-button"
            label={
              documents.length === chosen.length
                ? t("Add to a project", "Добавить в проект")
                : t(
                    "Only documents can be added to a project",
                    "В проект можно добавить только документы",
                  )
            }
            disabled={documents.length !== chosen.length || !projects?.length}
            trigger={<Icon name="folder" />}
            items={(projects ?? [])
              .filter((item) => !item.archived)
              .map((item) => ({
                label: item.name,
                icon: "folder" as const,
                onSelect: () => addToProject(item.id, item.name),
              }))}
          />
          <IconButton
            icon="trash"
            label={t("Delete", "Удалить")}
            onClick={removeChosen}
          />
          <IconButton
            icon="close"
            label={t("Clear selection", "Снять выделение")}
            onClick={clear}
          />
        </div>
      )}
      {opened && <Viewer item={opened} onClose={() => setOpened(null)} />}
      {renaming && (
        <NameDialog
          title={t("Rename file", "Переименовать файл")}
          value={renaming.name}
          onClose={() => setRenaming(null)}
          onSave={function save(name) {
            patch(renaming, { name });
            void api
              .updateLibrary(renaming.id, { name })
              .then(() => {
                if (renaming.artifactId) artifacts.refresh(renaming.artifactId);
              })
              .catch(failed(() => save(name)));
          }}
        />
      )}
    </Page>
  );
}
