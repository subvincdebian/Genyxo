import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { LibraryItem } from "./contracts";
import { Markdown, openExternal, RemoteImage } from "./Markdown";
import { NameDialog } from "./NameDialog";
import { usePreferences } from "./preferences-context";
import {
  Button,
  Dialog,
  Empty,
  Icon,
  Loading,
  Menu,
  Page,
  SearchField,
  Segments,
  useFeedback,
  type IconName,
} from "./ui";
import { useRemote } from "./use-remote";

const icons: Readonly<Record<string, IconName>> = {
  image: "image",
  video: "video",
  audio: "play",
  document: "file",
};

function Preview({ item }: { item: LibraryItem }) {
  const host = useRef<HTMLSpanElement>(null);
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
    <span ref={host} className="gx-thumb">
      {item.type === "image" && item.url && visible ? (
        <RemoteImage url={item.url} alt="" />
      ) : (
        <Icon name={icons[item.type] ?? "file"} />
      )}
    </span>
  );
}

function Viewer({ item, onClose }: { item: LibraryItem; onClose: () => void }) {
  const { t, explain } = usePreferences();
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
              <Loading rows={4} />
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
            <Button tone="primary" onClick={close}>
              {t("Done", "Готово")}
            </Button>
          </footer>
        </>
      )}
    </Dialog>
  );
}

export function LibraryView() {
  const { t, explain } = usePreferences();
  const { report, confirm } = useFeedback();
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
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
        ...(offset ? { offset } : {}),
      }),
    [search, tab],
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

  return (
    <Page
      title={t("Library", "Библиотека")}
      action={
        <SearchField
          value={query}
          label={t("Search files", "Поиск файлов")}
          onChange={setQuery}
        />
      }
    >
      <Segments
        label={t("Type", "Тип")}
        value={tab}
        onChange={setTab}
        options={[
          { id: "all", label: t("All", "Все") },
          { id: "images", label: t("Images", "Изображения") },
          { id: "videos", label: t("Videos", "Видео") },
          { id: "documents", label: t("Documents", "Документы") },
          { id: "favorites", label: t("Favorites", "Избранное") },
        ]}
      />
      {loading && !data && <Loading />}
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
                  "Images, videos and documents from your chats appear here.",
                  "Сюда попадают изображения, видео и документы из чатов.",
                )
          }
        />
      )}
      {error === null && data && data.items.length > 0 && (
        <ul className="gx-grid" aria-busy={loading}>
          {data.items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="gx-tile"
                onClick={() => setOpened(item)}
              >
                <Preview item={item} />
                <span className="gx-tile-name" title={item.name}>
                  {item.favorite && <Icon name="heart" />}
                  {item.name}
                </span>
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
                            .then(() =>
                              change((page) => ({
                                ...page,
                                items: page.items.filter(
                                  (row) => row.id !== item.id,
                                ),
                              })),
                            )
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
      {opened && <Viewer item={opened} onClose={() => setOpened(null)} />}
      {renaming && (
        <NameDialog
          title={t("Rename file", "Переименовать файл")}
          value={renaming.name}
          onClose={() => setRenaming(null)}
          onSave={function save(name) {
            patch(renaming, { name });
            void api.updateLibrary(renaming.id, { name }).catch(failed(() => save(name)));
          }}
        />
      )}
    </Page>
  );
}
