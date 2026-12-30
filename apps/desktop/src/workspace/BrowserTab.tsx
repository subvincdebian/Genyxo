import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { api } from "./api";
import { encode } from "./attachments";
import {
  addressOf,
  dropVisits,
  frequent,
  hostOf,
  iconOf,
  isSafe,
  shownAddress,
  suggest,
  visits,
  type Visit,
} from "./browser-address";
import {
  browserApi,
  permitKinds,
  type DownloadFile,
  type Go,
  type Permit,
  type PermitKind,
} from "./browser-api";
import { DeviceBar, DeviceFrame, useRoom } from "./BrowserDevice";
import {
  deviceOf,
  devices,
  fitted,
  within,
  type Size,
} from "./browser-devices";
import { browserSettings, browserStore } from "./browser-instance";
import { MarksBar } from "./BrowserMarks";
import type { Keep } from "./browser-settings";
import { nextZoom } from "./browser-store";
import { usePreferences } from "./preferences-context";
import { isMac } from "./platform";
import { signal } from "./signals";
import { useTimeAgo } from "./Moment";
import {
  Button,
  Dialog,
  Empty,
  Icon,
  IconButton,
  Loading,
  MenuItems,
  Popover,
  SearchField,
  Spinner,
  useFeedback,
  type MenuEntry,
} from "./ui";
import { usePagePlace } from "./use-browser";
import "./browser.css";

type Panel = "history" | "downloads" | "sites" | null;
type View = "main" | "network" | "keep" | "more";
const useSettings = () =>
  useSyncExternalStore(browserSettings.subscribe, browserSettings.get);
const plainHost = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

function usePermitNames(): Readonly<Record<PermitKind, string>> {
  const { t } = usePreferences();
  return {
    camera: t("Camera", "Камера"),
    microphone: t("Microphone", "Микрофон"),
    location: t("Location", "Местоположение"),
    notifications: t("Notifications", "Уведомления"),
    clipboard: t("Clipboard", "Буфер обмена"),
    downloads: t("Several downloads", "Несколько загрузок"),
    autoplay: t("Sound on opening", "Звук при открытии"),
  };
}

function SiteIcon({ url, image }: { url: string; image?: string | null }) {
  const source = image ?? iconOf(url);
  return source ? (
    <img className="gx-site-icon" src={source} alt="" draggable={false} />
  ) : (
    <Icon name="globe" />
  );
}

function SiteMenu({ id, url }: { id: string; url: string }) {
  const { t, explain } = usePreferences();
  const { notify, confirm } = useFeedback();
  const names = usePermitNames();
  const [cookies, setCookies] = useState<number | null>(null);
  const [permits, setPermits] = useState<readonly Permit[]>([]);
  const origin = url.startsWith("http") ? new URL(url).origin : "";
  const permit = (kind: PermitKind, value: string) => {
    const allow = value === "ask" ? null : value === "allow";
    void browserApi
      .permit(id, origin, kind, allow)
      .then(() =>
        setPermits((list) => [
          ...list.filter((item) => item.kind !== kind),
          ...(allow === null ? [] : [{ origin, kind, allow }]),
        ]),
      )
      .catch((error: unknown) => notify(explain(error), { tone: "error" }));
  };
  const safe = isSafe(url);
  const file = url.startsWith("file:");
  return (
    <Popover
      role="dialog"
      className="gx-browser-site"
      popupClassName="gx-browser-about"
      label={t("About this site", "О сайте")}
      trigger={<Icon name={file ? "file" : safe ? "lock" : "warning"} />}
    >
      {(close) => (
        <SiteFacts
          onLoad={() =>
            void browserApi.site(id).then(
              (site) => {
                setCookies(site.cookies);
                setPermits(
                  site.permits.filter(
                    (item) => item.origin.replace(/\/$/, "") === origin,
                  ),
                );
              },
              () => setCookies(null),
            )
          }
        >
          <strong>
            {file
              ? decodeURIComponent(url.split("/").at(-1) ?? "")
              : hostOf(url)}
          </strong>
          <p>
            <Icon name={file ? "file" : safe ? "lock" : "warning"} />
            {file
              ? t("A file on this computer", "Файл на этом компьютере")
              : safe
                ? t("The connection is secure", "Соединение защищено")
                : t(
                    "The connection is not secure. Do not enter passwords here.",
                    "Соединение не защищено. Не вводите здесь пароли.",
                  )}
          </p>
          <p>
            <Icon name="memory" />
            {cookies === null
              ? t("Cookies", "Файлы cookie")
              : t(`Cookies: ${cookies}`, `Файлы cookie: ${cookies}`)}
          </p>
          {origin && !isMac && (
            <div className="gx-browser-permits">
              {permitKinds.map((kind) => {
                const known = permits.find((item) => item.kind === kind);
                return (
                  <label key={kind}>
                    <span>{names[kind]}</span>
                    <select
                      value={known ? (known.allow ? "allow" : "block") : "ask"}
                      onChange={(event) => permit(kind, event.target.value)}
                    >
                      <option value="ask">{t("By default", "Обычно")}</option>
                      <option value="allow">{t("Allow", "Разрешить")}</option>
                      <option value="block">{t("Block", "Запретить")}</option>
                    </select>
                  </label>
                );
              })}
            </div>
          )}
          <Button
            icon="trash"
            onClick={() => {
              close();
              confirm({
                title: t("Clear this site's data?", "Очистить данные сайта?"),
                text: t(
                  "You will be signed out of this site.",
                  "Вы выйдете из аккаунта на этом сайте.",
                ),
                action: t("Clear", "Очистить"),
                onConfirm: () =>
                  void browserApi
                    .forget(id, false)
                    .then(() => browserStore.go(id, { step: "reload" }))
                    .catch((error: unknown) =>
                      notify(explain(error), { tone: "error" }),
                    ),
              });
            }}
          >
            {t("Clear site data", "Очистить данные сайта")}
          </Button>
        </SiteFacts>
      )}
    </Popover>
  );
}

function SiteFacts({
  onLoad,
  children,
}: {
  onLoad: () => void;
  children: React.ReactNode;
}) {
  const load = useRef(onLoad);
  useEffect(() => load.current(), []);
  return <div className="gx-browser-facts">{children}</div>;
}

function Address({
  id,
  url,
  onGo,
}: {
  id: string;
  url: string;
  onGo: (url: string) => void;
}) {
  const { t } = usePreferences();
  const [typed, setTyped] = useState<string | null>(null);
  const [chosen, setChosen] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const found = typed === null ? [] : suggest(visits(), typed);
  const open = found.length > 0;
  const ask = useSyncExternalStore(browserStore.subscribe, browserStore.ask);
  useEffect(() => {
    if (ask?.tab !== id || ask.what !== "address") return;
    input.current?.focus();
    input.current?.select();
  }, [ask, id]);
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    if (open && !element.matches(":popover-open")) element.showPopover();
    if (!open && element.matches(":popover-open")) element.hidePopover();
  }, [open]);
  const go = (next: string | null) => {
    if (!next) return;
    setTyped(null);
    setChosen(-1);
    input.current?.blur();
    onGo(next);
  };
  return (
    <form
      className="gx-browser-address"
      role="search"
      data-calm={(typed === null && url !== "") || undefined}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        go(found[chosen]?.url ?? addressOf(typed ?? url));
      }}
    >
      {url && typed === null && <SiteMenu id={id} url={url} />}
      <input
        ref={input}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-sites`}
        aria-activedescendant={chosen >= 0 ? `${id}-site-${chosen}` : undefined}
        aria-label={t("Address or search", "Адрес или поиск")}
        placeholder={t("Address or search", "Адрес или поиск")}
        value={typed ?? shownAddress(url)}
        maxLength={2_000}
        spellCheck={false}
        autoComplete="off"
        onFocus={(event) => {
          setTyped(url);
          const element = event.currentTarget;
          requestAnimationFrame(() => element.select());
        }}
        onBlur={() => {
          setTyped(null);
          setChosen(-1);
        }}
        onChange={(event) => {
          setTyped(event.target.value);
          setChosen(-1);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            input.current?.blur();
          }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          setChosen(Math.max(-1, Math.min(found.length - 1, chosen + step)));
        }}
      />
      {url && typed === null && (
        <button
          type="button"
          className="gx-browser-site is-out"
          aria-label={t("Open in your browser", "Открыть в обычном браузере")}
          title={t("Open in your browser", "Открыть в обычном браузере")}
          disabled={!url.startsWith("http")}
          onClick={() => void api.openLink(url).catch(() => {})}
        >
          <Icon name="external" />
        </button>
      )}
      <ul
        ref={list}
        id={`${id}-sites`}
        popover="manual"
        role="listbox"
        aria-label={t("Visited pages", "Посещённые страницы")}
        className="gx-browser-sites"
      >
        {found.map((visit, index) => (
          <li
            key={visit.url}
            id={`${id}-site-${index}`}
            role="option"
            aria-selected={index === chosen}
            onPointerDown={(event) => {
              event.preventDefault();
              go(visit.url);
            }}
          >
            <SiteIcon url={visit.url} />
            <span>{visit.title || hostOf(visit.url)}</span>
            <small>{shownAddress(visit.url)}</small>
          </li>
        ))}
      </ul>
    </form>
  );
}

function FindBar({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = usePreferences();
  const [words, setWords] = useState("");
  const [missing, setMissing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const find = (text: string, back = false) =>
    void browserApi
      .find(id, text, back)
      .then((found) => setMissing(!found && text !== ""))
      .catch(() => setMissing(true));
  const close = () => {
    void browserApi.find(id, "", false).catch(() => {});
    onClose();
  };
  const ask = useSyncExternalStore(browserStore.subscribe, browserStore.ask);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [ask]);
  return (
    <form
      className="gx-browser-find"
      onSubmit={(event) => {
        event.preventDefault();
        find(words);
      }}
    >
      <Icon name="search" />
      <input
        ref={input}
        value={words}
        maxLength={200}
        placeholder={t("Find on page", "Найти на странице")}
        aria-label={t("Find on page", "Найти на странице")}
        onChange={(event) => {
          setWords(event.target.value);
          setMissing(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
          if (event.key === "Enter" && event.shiftKey) {
            event.preventDefault();
            find(words, true);
          }
        }}
      />
      <small role="status">
        {missing && t("Nothing found", "Ничего не найдено")}
      </small>
      <IconButton
        icon="down"
        className="is-up"
        label={t("Previous match", "Предыдущее совпадение")}
        disabled={!words}
        onClick={() => find(words, true)}
      />
      <IconButton
        icon="down"
        label={t("Next match", "Следующее совпадение")}
        disabled={!words}
        type="submit"
      />
      <IconButton icon="close" label={t("Close", "Закрыть")} onClick={close} />
    </form>
  );
}

function StartPage({ onGo }: { onGo: (url: string) => void }) {
  const { t } = usePreferences();
  const [sites] = useState<readonly Visit[]>(() => frequent(visits()));
  return (
    <div className="gx-browser-start">
      <Icon name="globe" />
      <h2>{t("Where to?", "Куда идём?")}</h2>
      <p>
        {t(
          "Type an address above, or ask Genyxo in the chat to do something on a site.",
          "Введите адрес сверху или попросите Genyxo в чате сделать что-нибудь на сайте.",
        )}
      </p>
      {sites.length > 0 && (
        <ul>
          {sites.map((site) => (
            <li key={site.url}>
              <button
                type="button"
                title={shownAddress(site.url)}
                onClick={() => onGo(new URL(site.url).origin)}
              >
                <SiteIcon url={site.url} />
                <span>{hostOf(site.url)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BrowserMenu({
  menus,
  close,
}: {
  menus: (
    show: (view: View) => void,
  ) => Readonly<Record<View, readonly MenuEntry[]>>;
  close: () => void;
}) {
  const { t } = usePreferences();
  const [view, setView] = useState<View>("main");
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<View>("main");
  useEffect(() => {
    if (view === "main" && from.current === "main") return;
    const items = [
      ...(box.current?.querySelectorAll<HTMLElement>(
        "[data-item]:not(:disabled)",
      ) ?? []),
    ];
    const target =
      view === "main"
        ? items.filter((item) => item.ariaHasPopup === "menu")[
            (isMac ? ["keep", "more"] : ["network", "keep", "more"]).indexOf(
              from.current,
            )
          ]
        : items[1];
    target?.focus();
  }, [view]);
  const show = (next: View) => {
    from.current = view;
    setView(next);
  };
  const list = menus(show)[view];
  return (
    <div
      ref={box}
      className="gx-browser-view"
      onKeyDown={(event) => {
        if (view === "main" || event.key !== "ArrowLeft") return;
        event.preventDefault();
        show("main");
      }}
    >
      {view !== "main" && (
        <>
          <button
            type="button"
            className="gx-item"
            role="menuitem"
            data-item
            onClick={() => show("main")}
          >
            <Icon name="back" />
            <span className="gx-item-label">
              {
                {
                  network: t("Local network", "Локальная сеть"),
                  keep: t("Keep sign-ins", "Хранить входы"),
                  more: t("More settings", "Другие настройки"),
                }[view]
              }
            </span>
          </button>
          <hr />
        </>
      )}
      <MenuItems items={list} close={close} />
    </div>
  );
}

function SiteList({ id }: { id: string }) {
  const { t, explain } = usePreferences();
  const { notify } = useFeedback();
  const names = usePermitNames();
  const { trusted } = useSettings();
  const [permits, setPermits] = useState<readonly Permit[] | null>(null);
  useEffect(() => {
    let over = false;
    void browserApi.site(id).then(
      (site) => over || setPermits(site.permits),
      () => over || setPermits([]),
    );
    return () => {
      over = true;
    };
  }, [id]);
  if (!permits) return <Loading />;
  const rows = [
    ...trusted.map((host) => ({
      key: `network ${host}`,
      site: host,
      note: t("Local network: allowed", "Локальная сеть: разрешена"),
      drop: () => browserSettings.trust(host, false),
    })),
    ...permits.map((permit) => ({
      key: `${permit.kind} ${permit.origin}`,
      site: hostOf(permit.origin),
      note: `${names[permit.kind]}: ${permit.allow ? t("allowed", "разрешено") : t("blocked", "запрещено")}`,
      drop: () =>
        void browserApi
          .permit(id, permit.origin, permit.kind, null)
          .then(() => setPermits(permits.filter((item) => item !== permit)))
          .catch((error: unknown) => notify(explain(error), { tone: "error" })),
    })),
  ];
  if (!rows.length)
    return (
      <Empty
        title={t("No saved permissions", "Сохранённых разрешений нет")}
        text={t(
          "When you allow or block something for a site, it appears here.",
          "Когда вы разрешите или запретите что-то сайту, это появится здесь.",
        )}
      />
    );
  return (
    <ul className="gx-browser-list">
      {rows.map(({ key, site, note, drop }) => (
        <li key={key}>
          <div>
            <SiteIcon url={`https://${site}`} />
            <span>
              {site}
              <small>{note}</small>
            </span>
          </div>
          <IconButton
            icon="close"
            label={t("Reset", "Сбросить")}
            onClick={drop}
          />
        </li>
      ))}
    </ul>
  );
}

function HistoryList({ onGo }: { onGo: (url: string) => void }) {
  const { t } = usePreferences();
  const { confirm } = useFeedback();
  const ago = useTimeAgo();
  const [list, setList] = useState(() => visits());
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const found = list.filter((visit) =>
    `${visit.title} ${visit.url}`.toLowerCase().includes(wanted),
  );
  if (!list.length)
    return (
      <Empty
        title={t("No history yet", "Истории пока нет")}
        text={t(
          "Pages you open appear here.",
          "Здесь появятся открытые страницы.",
        )}
      />
    );
  return (
    <>
      <SearchField
        value={search}
        label={t("Search history", "Поиск в истории")}
        onChange={setSearch}
      />
      <ul className="gx-browser-list">
        {found.slice(0, 120).map((visit) => (
          <li key={`${visit.at}:${visit.url}`}>
            <button type="button" onClick={() => onGo(visit.url)}>
              <SiteIcon url={visit.url} />
              <span>
                {visit.title || hostOf(visit.url)}
                <small>{shownAddress(visit.url)}</small>
              </span>
              <time dateTime={new Date(visit.at).toISOString()}>
                {ago(new Date(visit.at).toISOString())}
              </time>
            </button>
            <IconButton
              icon="close"
              label={t("Remove from history", "Убрать из истории")}
              onClick={() => {
                dropVisits(visit.url);
                setList(visits());
              }}
            />
          </li>
        ))}
      </ul>
      {!found.length && (
        <p className="gx-dialog-text">
          {t("Nothing found", "Ничего не найдено")}
        </p>
      )}
      <footer className="gx-dialog-actions">
        <Button
          icon="trash"
          onClick={() =>
            confirm({
              title: t("Clear history?", "Очистить историю?"),
              text: t(
                "The list of opened pages will be deleted. Sign-ins stay.",
                "Список открытых страниц удалится. Входы на сайты останутся.",
              ),
              action: t("Clear", "Очистить"),
              onConfirm: () => {
                dropVisits();
                setList([]);
              },
            })
          }
        >
          {t("Clear history", "Очистить историю")}
        </Button>
      </footer>
    </>
  );
}

function DownloadList() {
  const { t, explain } = usePreferences();
  const { notify } = useFeedback();
  const [list, setList] = useState<readonly DownloadFile[] | null>(null);
  useEffect(() => {
    const load = () =>
      void browserApi.downloads().then(setList, () => setList([]));
    load();
    return browserStore.watch((event) => {
      if (event.kind === "download") load();
    });
  }, []);
  const show = (id: number | null) =>
    void browserApi
      .folder(id)
      .catch((error: unknown) => notify(explain(error), { tone: "error" }));
  if (!list) return <Loading rows={3} />;
  return (
    <>
      {list.length ? (
        <ul className="gx-browser-list">
          {list.map((file) => (
            <li key={file.id}>
              <button
                type="button"
                disabled={file.state !== "done"}
                title={t("Show in folder", "Показать в папке")}
                onClick={() => show(file.id)}
              >
                {file.state === "running" ? (
                  <Spinner />
                ) : (
                  <Icon name={file.state === "done" ? "file" : "warning"} />
                )}
                <span>
                  {file.name}
                  <small>
                    {file.state === "running"
                      ? t("Downloading", "Скачивается")
                      : file.state === "done"
                        ? t("Show in folder", "Показать в папке")
                        : t("Not downloaded", "Не скачалось")}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          title={t("No downloads yet", "Загрузок пока нет")}
          text={t(
            "Files from sites appear here.",
            "Здесь появятся файлы с сайтов.",
          )}
        />
      )}
      <footer className="gx-dialog-actions">
        <Button icon="folder" onClick={() => show(null)}>
          {t("Open folder", "Открыть папку")}
        </Button>
      </footer>
    </>
  );
}

export function BrowserTab({ id, shown }: { id: string; shown: boolean }) {
  const { t, explain } = usePreferences();
  const { notify, confirm } = useFeedback();
  const tab = useSyncExternalStore(browserStore.subscribe, () =>
    browserStore.get(id),
  );
  const [finding, setFinding] = useState(false);
  const [wanted, setSize] = useState<Size | null>(null);
  const [marking, setMarking] = useState(false);
  const settings = useSettings();
  const mini = useSyncExternalStore(browserStore.subscribe, browserStore.mini);
  const working = useSyncExternalStore(browserStore.subscribe, () =>
    browserStore.working(id),
  );
  const stage = useRef<HTMLDivElement>(null);
  const room = useRoom(stage);
  const size = wanted && room ? within(wanted, room) : wanted;
  const [panel, setPanel] = useState<Panel>(null);
  const frame = useRef<HTMLDivElement>(null);
  const page = tab.url !== "" || tab.loading;
  const here = mini !== id && !tab.away;
  const scale = size && room ? fitted(size, room).scale : 1;
  const still = usePagePlace(id, shown && here, tab.live && page, frame, scale);
  const canMark = page && here && !working && !tab.failed;
  if (marking && !canMark) setMarking(false);
  const ask = useSyncExternalStore(browserStore.subscribe, browserStore.ask);
  const [seen, setSeen] = useState(ask);
  if (seen !== ask) {
    setSeen(ask);
    if (ask?.tab === id && ask.what === "find" && page) setFinding(true);
  }
  useEffect(() => {
    if (shown && !browserStore.get(id).url && !browserStore.working(id))
      browserStore.want(id, "address");
  }, [id, shown]);

  useEffect(() => {
    if (shown) void browserStore.wake(id).catch(() => {});
  }, [id, shown, tab.live]);

  const fail = (error: unknown) => notify(explain(error), { tone: "error" });
  const go = (step: Go) => void browserStore.go(id, step).catch(fail);
  const load = (url: string) => void browserStore.load(id, url).catch(fail);
  const save = async () => {
    const bytes = await browserStore.picture(id);
    const name = `${hostOf(tab.url) || "page"}.jpg`;
    const saved = await api.saveBytes(name, encode(bytes));
    if (saved) notify(t("Screenshot saved", "Снимок сохранён"));
  };
  const openFile = async () => {
    await browserStore.ensure(id);
    try {
      await browserApi.file(id);
    } catch (error) {
      if (error !== "kind") throw error;
      notify(
        t(
          "Choose a page, PDF, SVG or text file on this computer.",
          "Выберите страницу, PDF, SVG или текстовый файл на этом компьютере.",
        ),
        { tone: "error" },
      );
    }
  };
  const host = plainHost(tab.url);
  const trusted = settings.trusted.includes(host);
  const percent = `${Math.round(tab.zoom * 100)}%`;
  const keeps: Readonly<Record<Keep, string>> = {
    always: t("Always", "Всегда"),
    quit: t("Until quit", "До выхода"),
    tab: t("Each tab apart", "Отдельно в каждой вкладке"),
  };
  const menus = (show: (view: View) => void) =>
    ({
      main: [
        {
          label: t("Copy link", "Скопировать ссылку"),
          icon: "link",
          disabled: !tab.url,
          onSelect: () =>
            void navigator.clipboard
              .writeText(tab.url)
              .then(() => notify(t("Link copied", "Ссылка скопирована")))
              .catch(fail),
        },
        {
          label: t("Find on page", "Найти на странице"),
          icon: "search",
          disabled: !page,
          onSelect: () => browserStore.want(id, "find"),
        },
        {
          label: t("Save a screenshot", "Сохранить снимок"),
          icon: "image",
          disabled: !page,
          onSelect: () => void save().catch(fail),
        },
        {
          label: t("Print", "Печать"),
          icon: "page",
          disabled: !page,
          onSelect: () => go({ step: "print" }),
        },
        {
          label: t("Open a file…", "Открыть файл…"),
          icon: "file",
          onSelect: () => void openFile().catch(fail),
        },
        ...(isMac
          ? []
          : [
              {
                label: tab.muted
                  ? t("Turn the sound on", "Включить звук")
                  : t("Mute the tab", "Выключить звук вкладки"),
                icon: tab.muted ? ("sound" as const) : ("soundOff" as const),
                disabled: !page,
                onSelect: () => go({ step: "mute", on: !tab.muted }),
              },
            ]),
        "-",
        {
          label: t("Zoom in", "Крупнее"),
          value: percent,
          icon: "plus",
          disabled: !page,
          onSelect: () => go({ step: "zoom", factor: nextZoom(tab.zoom, 1) }),
        },
        {
          label: t("Zoom out", "Мельче"),
          icon: "minus",
          disabled: !page,
          onSelect: () => go({ step: "zoom", factor: nextZoom(tab.zoom, -1) }),
        },
        {
          label: t("Device size", "Размер устройства"),
          value: size
            ? (deviceOf(size)?.name ?? `${size.width} × ${size.height}`)
            : t("Full width", "Во всю ширину"),
          icon: "phone",
          disabled: !page || !here,
          onSelect: () =>
            setSize(
              size
                ? null
                : (devices.find(({ name }) => name === "iPhone 15 Pro") ??
                    null),
            ),
        },
        {
          label: tab.away
            ? t("Return to the panel", "Вернуть в панель")
            : t("Move to a new window", "Перенести в новое окно"),
          icon: "window",
          disabled: !page,
          onSelect: () => void browserApi.window(id, !tab.away).catch(fail),
        },
        "-",
        {
          label: t("Downloads", "Загрузки"),
          icon: "download",
          onSelect: () => setPanel("downloads"),
        },
        {
          label: t("History", "История"),
          icon: "clock",
          onSelect: () => setPanel("history"),
        },
        "-",
        ...(isMac
          ? []
          : [
              {
                label: t("Local network", "Локальная сеть"),
                value: trusted
                  ? t("Allowed", "Разрешена")
                  : t("Blocked", "Закрыта"),
                icon: "server" as const,
                deeper: true,
                disabled: !host,
                onSelect: () => show("network"),
              },
            ]),
        {
          label: t("Keep sign-ins", "Хранить входы"),
          value: keeps[settings.keep],
          icon: "memory",
          deeper: true,
          onSelect: () => show("keep"),
        },
        {
          label: t("More settings", "Другие настройки"),
          icon: "settings",
          deeper: true,
          onSelect: () => show("more"),
        },
        {
          label: t("Clear browser data", "Очистить данные браузера"),
          icon: "trash",
          danger: true,
          disabled: !tab.live,
          onSelect: () =>
            confirm({
              title: t("Clear browser data?", "Очистить данные браузера?"),
              text: t(
                "History, cookies and saved files of all sites will be deleted. You will be signed out everywhere in this browser.",
                "Удалятся история, файлы cookie и сохранённые файлы всех сайтов. Вы выйдете из всех аккаунтов в этом браузере.",
              ),
              action: t("Clear", "Очистить"),
              onConfirm: () =>
                void browserApi
                  .forget(id, true)
                  .then(() => {
                    dropVisits();
                    notify(
                      t("Browser data cleared", "Данные браузера очищены"),
                    );
                  })
                  .catch(fail),
            }),
        },
      ],
      network: [
        {
          label: t("Blocked", "Закрыта"),
          hint: t(
            "The site cannot reach devices around you",
            "Сайт не видит устройства рядом с вами",
          ),
          checked: !trusted,
          onSelect: () => browserSettings.trust(host, false),
        },
        {
          label: t(`Allow for ${host}`, `Разрешить для ${host}`),
          hint: t(
            "Local servers, printers, routers",
            "Локальные серверы, принтеры, роутеры",
          ),
          checked: trusted,
          onSelect: () => browserSettings.trust(host, true),
        },
      ],
      keep: (Object.keys(keeps) as Keep[]).map((keep) => ({
        label: keeps[keep],
        hint: {
          always: t(
            "You stay signed in to sites",
            "Вы остаётесь в аккаунтах на сайтах",
          ),
          quit: t(
            "Deleted when Genyxo closes",
            "Удаляются при закрытии Genyxo",
          ),
          tab: t(
            "Deleted when the tab closes",
            "Удаляются при закрытии вкладки",
          ),
        }[keep],
        checked: settings.keep === keep,
        onSelect: () => {
          if (settings.keep === keep) return;
          browserSettings.set({ keep });
          notify(
            t(
              "This will apply to new tabs.",
              "Это подействует на новые вкладки.",
            ),
          );
        },
      })),
      more: [
        {
          label: t("Open links here", "Открывать ссылки здесь"),
          hint: t(
            "Links from chats and the terminal",
            "Ссылки из чатов и терминала",
          ),
          checked: settings.inside,
          onSelect: () => browserSettings.set({ inside: !settings.inside }),
        },
        {
          label: t("Site permissions…", "Разрешения сайтов…"),
          icon: "shield",
          disabled: !tab.live,
          onSelect: () => setPanel("sites"),
        },
      ],
    }) satisfies Readonly<Record<View, readonly MenuEntry[]>>;
  return (
    <div className="gx-browser">
      <header className="gx-browser-bar">
        <IconButton
          icon="back"
          label={t("Back", "Назад")}
          disabled={!tab.back}
          onClick={() => go({ step: "back" })}
        />
        <IconButton
          icon="forward"
          label={t("Forward", "Вперёд")}
          disabled={!tab.forward}
          onClick={() => go({ step: "forward" })}
        />
        <IconButton
          icon={tab.loading ? "close" : "retry"}
          label={
            tab.loading
              ? t("Stop loading", "Остановить загрузку")
              : t("Reload", "Обновить")
          }
          disabled={!page}
          onClick={() => go({ step: tab.loading ? "stop" : "reload" })}
        />
        <Address id={id} url={tab.url} onGo={load} />
        {tab.muted && (
          <IconButton
            icon="soundOff"
            label={t("Turn the sound on", "Включить звук")}
            onClick={() => go({ step: "mute", on: false })}
          />
        )}
        <IconButton
          icon="brush"
          label={t("Mark up the page", "Сделать пометки на странице")}
          aria-pressed={marking}
          disabled={!canMark}
          onClick={() => setMarking(!marking)}
        />
        <IconButton
          icon="mini"
          label={t("Mini window", "Мини-окно")}
          disabled={!page || !here}
          onClick={() => signal("browser-small", id)}
        />
        <Popover
          className="gx-icon-button"
          popupClassName="gx-browser-menu"
          label={t("Browser menu", "Меню браузера")}
          trigger={<Icon name="more" />}
        >
          {(close) => <BrowserMenu menus={menus} close={close} />}
        </Popover>
        <i className="gx-browser-load" data-on={tab.loading || undefined} />
      </header>
      {finding && page && <FindBar id={id} onClose={() => setFinding(false)} />}
      {size && page && here && (
        <DeviceBar
          size={size}
          room={room}
          scale={scale * tab.zoom}
          onSize={setSize}
        />
      )}
      <div
        ref={stage}
        className="gx-browser-stage"
        data-sized={(size !== null && here) || undefined}
      >
        {tab.broken || (tab.failed && !tab.live) ? (
          <div className="gx-side-empty">
            <Icon name="warning" />
            <p>{t("The page did not open.", "Страница не открылась.")}</p>
            <Button icon="retry" onClick={() => load(tab.url)}>
              {t("Try again", "Повторить")}
            </Button>
          </div>
        ) : !here ? (
          <div className="gx-side-empty">
            <Icon name={tab.away ? "window" : "mini"} />
            <p>
              {tab.away
                ? t(
                    "The page is open in its own window.",
                    "Страница открыта в отдельном окне.",
                  )
                : t(
                    "The page is in the mini window.",
                    "Страница сейчас в мини-окне.",
                  )}
            </p>
            <Button
              icon="back"
              onClick={() =>
                tab.away
                  ? void browserApi.window(id, false).catch(fail)
                  : browserStore.shrink(null)
              }
            >
              {t("Return here", "Вернуть сюда")}
            </Button>
          </div>
        ) : page ? (
          <DeviceFrame size={size} room={room} onSize={setSize}>
            <div ref={frame} className="gx-browser-page">
              {still && <img src={still} alt="" draggable={false} />}
            </div>
          </DeviceFrame>
        ) : (
          <StartPage onGo={load} />
        )}
      </div>
      {marking && <MarksBar id={id} onClose={() => setMarking(false)} />}
      {panel && (
        <Dialog
          className="gx-browser-dialog"
          title={
            panel === "history"
              ? t("History", "История")
              : panel === "sites"
                ? t("Site permissions", "Разрешения сайтов")
                : t("Downloads", "Загрузки")
          }
          onClose={() => setPanel(null)}
        >
          {(close) =>
            panel === "history" ? (
              <HistoryList
                onGo={(url) => {
                  close();
                  load(url);
                }}
              />
            ) : panel === "sites" ? (
              <SiteList id={id} />
            ) : (
              <DownloadList />
            )
          }
        </Dialog>
      )}
    </div>
  );
}
