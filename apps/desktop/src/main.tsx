import {
  useEffect,
  useRef,
  useReducer,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import type { DesktopVersion } from "./contract";
import { initial, navigate, type Action, type History } from "./history";
import {
  PROMPT_BYTES,
  validPrompt,
  type LabRuntime,
} from "./native-lab/contract";
import { LabAccount, LabResponses } from "./native-lab/Views";
import { useLab } from "./native-lab/useLab";
import {
  CatalogChooser,
  OfficialWeb,
  ProductionAccount,
} from "./production-account/Views";
import { useAccount } from "./production-account/useAccount";
import { AnchoredPicker } from "./parity/AnchoredPicker";
import {
  ResizeRail,
  readRail,
  saveRail,
  readExpandedRail,
  saveExpandedRail,
} from "./parity/ResizeRail";
import { WebOrb } from "./parity/WebOrb";
import {
  useWebWorkspace,
  WebWorkspaceButton,
  WebWorkspaceStatus,
} from "./parity/WebWorkspace";
import { getDesktopVersion, onNavigation } from "./native";
import { emptyQueue, queueReducer, type QueueState } from "./queue/workspace";
import { Icon, IconButton, Menu, Modal, type IconName } from "./p02/controls";
import { Manager } from "./p02/Manager";
import { OfflineOrders } from "./offline-orders/OfflineOrders";
import { OfflinePatch } from "./offline-patch/OfflinePatch";
import { Settings } from "./p02/Settings";
import {
  present,
  isSendShortcut,
  readPreferences,
  savePreferences,
  type Appearance,
  type Text,
} from "./p02/preferences";
import type { demoWorkspace } from "./p02/demo-workspace";
import logo from "../../web/public/images/logo.svg";
import orb from "../../../docs/desktop/preview/orb.png";
import "./style.css";
import "./parity/web-parity.css";

type Demo = typeof demoWorkspace;
type Mode = "home" | "code";
type Panel = "" | "activity" | "files";
type Session = {
  draft: string;
  title: string;
  messages: string[];
  project: string;
  branch: string;
  model: string;
  effort: number;
  permission: number;
  attached: string[];
  tab: string;
  tabs: string[];
  panel: Panel;
};
const fresh = (): Session => ({
  draft: "",
  title: "",
  messages: [],
  project: "",
  branch: "",
  model: "",
  effort: 1,
  permission: 0,
  attached: [],
  tab: "",
  tabs: [],
  panel: "",
});
function useNarrow(browserGeometry: boolean) {
  const query = browserGeometry ? "(max-width:767px)" : "(max-width:960px)";
  const [n, setN] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query),
      update = () => setN(m.matches);
    m.addEventListener("change", update);
    update();
    return () => m.removeEventListener("change", update);
  }, [query]);
  return n;
}
function accountHistory(history: History, action: Action | "clear-account") {
  if (action !== "clear-account") return navigate(history, action);
  return history.pages[history.index] === "desktop"
    ? navigate(initial, "desktop")
    : initial;
}
function App({
  demo,
  seed,
  runtime = null,
}: {
  demo: Demo | null;
  seed: QueueState;
  runtime?: LabRuntime | null;
}) {
  const [history, go] = useReducer(accountHistory, initial),
    [queue, dispatch] = useReducer(queueReducer, seed);
  const [info, setInfo] = useState<DesktopVersion | null | undefined>(
      undefined,
    ),
    [menuError, setMenuError] = useState(false);
  const [sessions, setSessions] = useState({ home: fresh(), code: fresh() });
  const [prefs, setPrefs] = useState(readPreferences),
    [rail, setRail] = useState(() =>
      runtime || demo ? true : readExpandedRail(),
    ),
    [railWidth, setRailWidth] = useState(readRail),
    [drawer, setDrawer] = useState(false),
    [manager, setManager] = useState(false);
  const [start, setStart] = useState("Desktop app"),
    [overlay, setOverlay] = useState(""),
    [query, setQuery] = useState(""),
    [message, notify] = useState("");
  const prompt = useRef<HTMLTextAreaElement>(null),
    sectionTitle = useRef<HTMLHeadingElement>(null),
    lastMode = useRef<Mode>("home");
  const isProduction = !runtime && !demo;
  const narrow = useNarrow(isProduction);
  const compact = isProduction && !rail && !narrow;
  const page = history.pages[history.index];
  const mode: Mode = page === "desktop" ? lastMode.current : page;
  const code = mode === "code",
    s = sessions[mode];
  const focusedPanel = useRef<HTMLElement | null>(null);
  const t: Text = (en, ru) => (prefs.lang === "ru" ? ru : en);
  const unavailable = t("Not connected", "Не подключено");
  function resetAccountState() {
    setSessions({ home: fresh(), code: fresh() });
    lastMode.current = "home";
    focusedPanel.current = null;
    go("clear-account");
    setDrawer(false);
    setManager(false);
    setOverlay("");
    setQuery("");
    notify("");
  }
  const lab = useLab(runtime, resetAccountState);
  const account = useAccount(
    isProduction,
    info?.platform === "windows" || info?.platform === "macos",
    resetAccountState,
  );
  const web = useWebWorkspace(isProduction && account.canOpen);
  useEffect(() => {
    if (isProduction) saveExpandedRail(rail);
  }, [isProduction, rail]);
  const labMode = !!runtime && !code;
  const labSigned = labMode && lab.auth?.state === "signed-in";
  const canSendLab =
    labSigned && lab.ready && !lab.busy && validPrompt(s.draft);
  // Account model-catalog v1 grants no stream or stop operation. Never send via a guessed endpoint.
  const sendable = labMode ? canSendLab : !!demo && !!s.draft.trim();
  useEffect(() => {
    if (page !== "desktop") lastMode.current = page;
  }, [page]);
  useEffect(() => {
    document.documentElement.lang = prefs.lang;
    present(prefs.appearance);
  }, [prefs]);
  useEffect(() => {
    let active = true,
      stop: (() => void) | undefined;
    void getDesktopVersion().then(
      (v) => {
        if (active) setInfo(v);
      },
      () => {
        if (active) setInfo(null);
      },
    );
    void onNavigation((action) => {
      if (action === "desktop") setStart("Desktop app");
      go(action);
    }).then(
      (fn) => {
        if (active) stop = fn;
        else fn();
      },
      () => {
        if (active) setMenuError(true);
      },
    );
    return () => {
      active = false;
      stop?.();
    };
  }, []);
  function patch(changes: Partial<Session>, target: Mode = mode) {
    setSessions((all) => ({
      ...all,
      [target]: { ...all[target], ...changes },
    }));
  }
  function chooseMode(next: Mode) {
    setOverlay("");
    setDrawer(false);
    go(next);
  }
  function settings(section: string) {
    setStart(section);
    go("desktop");
  }
  function closeSettings() {
    if (history.index > 0) go("back");
    else go(mode);
  }
  function panel(next: Panel) {
    if (!s.panel)
      focusedPanel.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    const target = s.panel === next ? "" : next;
    patch({ panel: target });
    if (!target) requestAnimationFrame(() => focusedPanel.current?.focus());
    else if (!narrow)
      requestAnimationFrame(() => sectionTitle.current?.focus());
  }
  function show(id: string) {
    setQuery("");
    setOverlay(id);
  }
  useEffect(() => {
    if (!message || prefs.appearance.popups === "keep") return;
    const id = window.setTimeout(() => notify(""), 4000);
    return () => window.clearTimeout(id);
  }, [message, prefs.appearance.popups]);
  useEffect(() => {
    if (s.messages.length && prefs.appearance.scroll === "on")
      prompt.current?.scrollIntoView({ block: "nearest" });
  }, [s.messages.length, prefs.appearance.scroll]);
  function setAppearance(a: Appearance) {
    const next = { ...prefs, appearance: a };
    setPrefs(next);
    notify(t("Appearance saved.", "Оформление сохранено."));
    if (!savePreferences(a, prefs.lang, prefs.sendKey))
      notify(
        t(
          "Preferences apply to this window only.",
          "Настройки применены только в этом окне.",
        ),
      );
  }
  function startSession(target: Mode, title: string, project: string) {
    chooseMode(target);
    patch({ title, project, panel: "", messages: [] }, target);
  }
  function openFile(file: string) {
    setOverlay("");
    patch({ panel: "files", tab: file, tabs: [...new Set([...s.tabs, file])] });
  }
  function send() {
    if (!s.draft.trim()) return;
    if (labMode) {
      if (canSendLab && lab.submit(s.draft.trim())) {
        patch({
          title: s.title || t("Local test chat", "Локальный тестовый чат"),
          draft: "",
        });
        prompt.current?.focus();
      }
      return;
    }
    if (!demo) {
      show("offline");
      return;
    }
    const text = s.draft.trim();
    patch({
      messages: [...s.messages, text],
      title: s.title || text.slice(0, 60),
      draft: "",
    });
    prompt.current?.focus();
  }
  const shortcuts = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcuts.current = (e) => {
    if (
      e.isComposing ||
      document.querySelector("dialog[open]") ||
      e.defaultPrevented
    )
      return;
    const mod = e.ctrlKey || e.metaKey,
      key = e.key.toLowerCase();
    if (!mod) {
      if (
        prefs.appearance.single === "on" &&
        !e.altKey &&
        !(
          e.target instanceof HTMLElement &&
          e.target.closest(
            "textarea,input,select,[contenteditable], [role=menu]",
          )
        ) &&
        (key === "[" || key === "]")
      ) {
        e.preventDefault();
        panel(key === "[" ? "activity" : "files");
        return;
      }
      if (key === "escape" && s.panel) {
        e.preventDefault();
        panel("");
      }
      return;
    }
    const action =
      key === ","
        ? () => settings("Desktop app")
        : key === "k"
          ? () => show("search")
          : key === "b" && !e.shiftKey
            ? () => (narrow ? setDrawer((x) => !x) : setRail((x) => !x))
            : e.shiftKey && key === "a"
              ? () => panel("activity")
              : e.shiftKey && key === "f"
                ? () => panel("files")
                : null;
    if (action) {
      e.preventDefault();
      action();
    }
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => shortcuts.current(e);
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, []);
  const navButton = (icon: IconName, label: string, run: () => void) => (
    <button
      onClick={run}
      className="navbutton"
      aria-label={label}
      title={label}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
  const choose = (
    items: string[],
    selected: string,
    run: (v: string) => void,
  ) =>
    items.length
      ? items.map((v) => ({
          label: v,
          selected: selected === v,
          run: () => run(v),
        }))
      : [{ label: unavailable, run: () => show("offline") }];
  const options = (
    labels: string[],
    index: number,
    apply: (n: number) => void,
  ) =>
    labels.map((label, i) => ({
      label,
      selected: i === index,
      run: () => apply(i),
    }));
  const modeButtons = (
    <div
      className="modes"
      role="group"
      aria-label={t("Workspace mode", "Режим рабочего пространства")}
    >
      {(["home", "code"] as const).map((v, i) => (
        <button
          key={v}
          aria-pressed={mode === v}
          aria-label={i ? "Code" : "Genyxo"}
          title={i ? "Code" : "Genyxo"}
          onClick={() => chooseMode(v)}
        >
          {i ? (
            <Icon name="code" />
          ) : (
            <img className="brandlogo" src={logo} alt="" />
          )}
          <span>{i ? "Code" : "Genyxo"}</span>
        </button>
      ))}
    </div>
  );
  const sidebar = (
    <>
      {isProduction && (
        <div className="web-brand-row">
          <div className="web-brand">
            <img src={logo} alt="" />
            <strong>Genyxo</strong>
          </div>
          <div className="bar">
            {!compact && (
              <IconButton
                icon="search"
                label={t("Search", "Поиск")}
                onClick={() => show("search")}
              />
            )}
            <IconButton
              icon="rail"
              label={
                compact
                  ? t("Expand sidebar", "Развернуть боковую панель")
                  : t("Collapse sidebar", "Свернуть боковую панель")
              }
              onClick={() => (narrow ? setDrawer(false) : setRail((x) => !x))}
            />
          </div>
        </div>
      )}
      <div className={isProduction ? "bar web-history" : "bar"}>
        <Menu
          compact
          icon="menu"
          label={t("Menu", "Меню")}
          items={[
            {
              label: t("Settings", "Настройки"),
              run: () => settings("Desktop app"),
            },
            {
              label: t("Agent manager", "Диспетчер агентов"),
              run: () => setManager(true),
            },
          ]}
        />
        {!isProduction && (
          <IconButton
            icon="rail"
            label={t("Collapse sidebar", "Свернуть боковую панель")}
            onClick={() => (narrow ? setDrawer(false) : setRail(false))}
          />
        )}
        <IconButton
          icon="back"
          label={t("Back", "Назад")}
          disabled={history.index === 0}
          onClick={() => go("back")}
        />
        <IconButton
          icon="forward"
          label={t("Forward", "Вперёд")}
          disabled={history.index + 1 >= history.pages.length}
          onClick={() => go("forward")}
        />
        <span className="grow" />
        {!isProduction && (
          <IconButton
            icon="search"
            label={t("Search", "Поиск")}
            onClick={() => show("search")}
          />
        )}
      </div>
      {!isProduction && modeButtons}
      <nav
        className="railbody"
        aria-label={t("Workspace", "Рабочее пространство")}
      >
        {isProduction && web.available && (
          <>
            {navButton(
              "new",
              t("New chat in Genyxo Web", "Новый чат в Genyxo Web"),
              () => web.open(),
            )}
            {navButton("clock", t("Scheduled", "Запланировано"), () =>
              web.open("scheduled"),
            )}
            {navButton("book", t("Library", "Библиотека"), () =>
              web.open("library"),
            )}
            {navButton("plug", t("Plugins", "Плагины"), () =>
              web.open("plugins"),
            )}
            {navButton("spark", t("Agents", "Агенты"), () =>
              web.open("agents"),
            )}
          </>
        )}
        {isProduction && web.available && (
          <div className="web-sidebar-card">
            <span className="web-card-mark">
              <Icon name="spark" />
            </span>
            <strong>
              {t("Your full workspace", "Полное рабочее пространство")}
            </strong>
            <p>
              {t(
                "Chat, models, projects and account use your browser session.",
                "Чат, модели, проекты и аккаунт открываются в браузере.",
              )}
            </p>
            <WebWorkspaceButton
              workspace={web}
              t={t}
              label={t("Open workspace", "Открыть пространство")}
              primary
            />
          </div>
        )}
        {isProduction && (
          <>
            <div className="desktop-tools-label">
              {t("Local tools", "Локальные инструменты")}
            </div>
            {modeButtons}
          </>
        )}
        {navButton(
          "new",
          isProduction
            ? t("New local draft", "Новый локальный черновик")
            : code
              ? t("New session", "Новый сеанс")
              : t("New chat", "Новый чат"),
          () => {
            if (labMode && lab.busy) {
              notify(
                t(
                  "Stop the test response before starting a new chat.",
                  "Остановите тестовый ответ перед началом нового чата.",
                ),
              );
              return;
            }
            if (s.draft || s.messages.length || (labMode && lab.turns.length))
              show("confirmNew");
            else {
              patch(fresh());
              setDrawer(false);
              requestAnimationFrame(() => prompt.current?.focus());
            }
          },
        )}
        {isProduction ? (
          <>
            <div className="web-local-utilities">
              {navButton(
                "file",
                t("Analyze orders locally", "Проверить заказы локально"),
                () => show("orders"),
              )}
              {navButton(
                "code",
                t("Review local text", "Сравнить текст локально"),
                () => show("patchReview"),
              )}
            </div>
          </>
        ) : (
          <>
            {navButton("folder", t("Projects", "Проекты"), () =>
              show("projects"),
            )}
            {navButton("clock", t("Scheduled", "Запланировано"), () =>
              show("scheduled"),
            )}
            {navButton("spark", t("Agent manager", "Диспетчер агентов"), () =>
              setManager(true),
            )}
            {navButton("book", t("Library", "Библиотека"), () =>
              show("library"),
            )}
            {navButton("plug", t("Plugins", "Плагины"), () => show("plugins"))}
          </>
        )}
        {navButton("settings", t("Settings", "Настройки"), () =>
          settings("Desktop app"),
        )}
        {!isProduction && (
          <details open>
            <summary>{t("Pinned", "Закреплено")}</summary>
            {demo ? (
              <button
                onClick={() =>
                  startSession("home", demo.pinned, demo.projects[1])
                }
              >
                {demo.pinned}
              </button>
            ) : (
              <small>
                {t("No pinned sessions", "Нет закреплённых сеансов")}
              </small>
            )}
          </details>
        )}
        {!isProduction &&
          (demo ? demo.projects : [t("Folders", "Папки")]).map((p, i) => (
            <details open key={p}>
              <summary>{p}</summary>
              {demo ? (
                <button
                  onClick={() =>
                    startSession(
                      i ? "home" : "code",
                      i ? demo.pinned : demo.codeTask,
                      p,
                    )
                  }
                >
                  {i ? demo.pinned : demo.codeTask}
                </button>
              ) : (
                <small>{t("No folders selected", "Папки не выбраны")}</small>
              )}
            </details>
          ))}
      </nav>
      <button
        className="account"
        onClick={() => settings("Account")}
        aria-label={t("Desktop Account settings", "Настройки аккаунта Desktop")}
      >
        <span className="avatar">
          <Icon name="account" />
        </span>
        <span>
          <strong>
            {demo?.person ||
              (runtime
                ? t("Local account lab", "Локальный стенд аккаунта")
                : t("Genyxo Account", "Аккаунт Genyxo"))}
          </strong>
          <small>
            {demo
              ? demo.credits + " " + t("example credits", "демокредитов")
              : runtime
                ? t("Synthetic account only", "Только тестовая учётная запись")
                : account.status?.state === "signed-in"
                  ? t("Desktop session", "Сеанс Desktop")
                  : t("Web account and settings", "Веб-аккаунт и настройки")}
          </small>
        </span>
      </button>
    </>
  );
  const closeLabel = t("Close", "Закрыть");
  const panelTitle =
    s.panel === "activity" ? t("Activity", "Активность") : t("Files", "Файлы");
  const panelActions = (
    <>
      <IconButton
        icon="activity"
        label={t("Activity", "Активность")}
        pressed={s.panel === "activity"}
        onClick={() => panel("activity")}
      />
      <IconButton
        icon="files"
        label={t("Files", "Файлы")}
        pressed={s.panel === "files"}
        onClick={() => panel("files")}
      />
    </>
  );
  const sections = [
    t("Environment", "Окружение"),
    t("Connectors", "Подключения"),
    t("Outputs", "Результаты"),
    t("Changes", "Изменения"),
  ];
  const inspector =
    s.panel === "activity" ? (
      <div className="inspectorbody">
        {sections.map((v, i) => (
          <details open key={i}>
            <summary>{v}</summary>
            <p>
              {
                [
                  s.project || t("No folder selected", "Папка не выбрана"),
                  t("No connected services", "Нет подключений"),
                  s.attached.join(", ") || t("No outputs", "Результатов нет"),
                  t("No applied changes", "Применённых изменений нет"),
                ][i]
              }
            </p>
          </details>
        ))}
      </div>
    ) : (
      <div className="inspectorbody">
        <p>
          {t(
            "Files stay separate from the activity log.",
            "Файлы открываются отдельно от журнала действий.",
          )}
        </p>
        {demo &&
          demo.files.map((f) => (
            <button className="navbutton" key={f} onClick={() => openFile(f)}>
              <Icon name="file" />
              {f}
            </button>
          ))}
        {s.tabs.length > 0 ? (
          <>
            <div className="chips">
              {s.tabs.map((f) => (
                <button
                  key={f}
                  aria-pressed={f === s.tab}
                  onClick={() => patch({ tab: f })}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="bar">
              <strong>{s.tab}</strong>
              <IconButton
                icon="close"
                label={t("Close file", "Закрыть файл")}
                onClick={() => {
                  const tabs = s.tabs.filter((f) => f !== s.tab);
                  patch({ tabs, tab: tabs[tabs.length - 1] || "" });
                }}
              />
            </div>
            <pre>{demo?.contents[demo.files.indexOf(s.tab)]}</pre>
          </>
        ) : (
          <p className="muted">{t("No files open.", "Нет открытых файлов.")}</p>
        )}
      </div>
    );
  const fileList = demo?.files ?? [],
    efforts = [
      t("Low", "Низкий"),
      t("Medium", "Средний"),
      t("High", "Высокий"),
    ],
    permissions = [t("Manual", "Вручную"), t("Read only", "Только чтение")];
  const catalogNames: Record<string, string> = {
    search: t("Search workspace", "Поиск в рабочем пространстве"),
    models: t("Account model catalog", "Каталог моделей аккаунта"),
    projects: t("Projects", "Проекты"),
    library: t("Library", "Библиотека"),
    plugins: t("Plugins", "Плагины"),
    scheduled: t("Scheduled", "Запланировано"),
    orders: t("Analyze orders CSV", "Анализ CSV с заказами"),
    patchReview: t("Review patch offline", "Проверить патч локально"),
    offline: t("Not available offline", "Недоступно без подключения"),
    confirmNew: t("Start a new session?", "Начать новый сеанс?"),
  };
  const searchResults: { title: string; run: () => void }[] = demo
    ? [
        {
          title: demo.pinned,
          run: () => startSession("home", demo.pinned, demo.projects[1]),
        },
        {
          title: demo.codeTask,
          run: () => startSession("code", demo.codeTask, demo.projects[0]),
        },
        ...fileList.map((f) => ({ title: f, run: () => openFile(f) })),
      ]
    : [];
  function drawModal(): ReactNode {
    if (!overlay) return null;
    const results = searchResults.filter((x) =>
      x.title.toLowerCase().includes(query.toLowerCase()),
    );
    return (
      <Modal
        title={catalogNames[overlay]}
        close={() => setOverlay("")}
        closeLabel={closeLabel}
        large={overlay === "orders" || overlay === "patchReview"}
      >
        {overlay === "models" && isProduction ? (
          <CatalogChooser
            account={account}
            t={t}
            onSelect={(m) => {
              account.select(m.id);
              setOverlay("");
            }}
          />
        ) : overlay === "orders" ? (
          <OfflineOrders t={t} />
        ) : overlay === "patchReview" ? (
          <OfflinePatch language={prefs.lang === "ru" ? "ru" : "en"} />
        ) : overlay === "confirmNew" ? (
          <>
            <p>
              {t(
                "Discard this window’s current draft and conversation?",
                "Удалить текущий черновик и переписку этого окна?",
              )}
            </p>
            <div className="chips">
              <button data-initial onClick={() => setOverlay("")}>
                {t("Keep editing", "Продолжить работу")}
              </button>
              <button
                onClick={() => {
                  if (labMode) lab.resetStream();
                  patch(fresh());
                  setOverlay("");
                  setDrawer(false);
                }}
              >
                {t("Start new", "Начать новый")}
              </button>
            </div>
          </>
        ) : overlay === "search" ? (
          <>
            <input
              type="search"
              data-initial
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t(
                "Search sessions and files",
                "Искать сеансы и файлы",
              )}
              onKeyDown={(e) => {
                if (e.key === "Enter") results[0]?.run();
              }}
            />
            {results.length ? (
              results.map((x) => (
                <button className="catalogrow" key={x.title} onClick={x.run}>
                  {x.title}
                </button>
              ))
            ) : (
              <p role="status">
                {t(
                  "No matching sessions or files.",
                  "Подходящие сеансы и файлы не найдены.",
                )}
              </p>
            )}
          </>
        ) : overlay === "projects" && demo ? (
          demo.projects.map((p) => (
            <button
              className="catalogrow"
              key={p}
              onClick={() => {
                patch({ project: p });
                setOverlay("");
                setDrawer(false);
              }}
            >
              {p}
            </button>
          ))
        ) : overlay === "library" && fileList.length ? (
          fileList.map((f) => (
            <button
              className="catalogrow"
              key={f}
              onClick={() => {
                setDrawer(false);
                openFile(f);
              }}
            >
              {f}
            </button>
          ))
        ) : (
          <>
            <p>
              {t(
                "No source is connected. Your draft remains in this window; nothing was sent, charged or changed.",
                "Источник не подключён. Черновик остаётся в этом окне. Ничего не отправлено, не списано и не изменено.",
              )}
            </p>
            {isProduction && overlay === "offline" && (
              <div className="chips">
                <OfficialWeb account={account} t={t} destination="chat" />
              </div>
            )}
          </>
        )}
      </Modal>
    );
  }
  return (
    <div
      className={
        "shell" +
        (isProduction ? " web-parity" : "") +
        (compact ? " web-rail-compact" : "")
      }
      style={
        isProduction
          ? ({ "--desktop-rail": railWidth + "px" } as CSSProperties)
          : undefined
      }
    >
      {!narrow && (isProduction || rail) && (
        <aside className="sidebar" aria-label={t("Sidebar", "Боковая панель")}>
          {sidebar}
          {isProduction && !compact && (
            <ResizeRail
              width={railWidth}
              onWidth={(v) => {
                setRailWidth(v);
                saveRail(v);
              }}
              label={t("Resize sidebar", "Изменить ширину панели")}
            />
          )}
        </aside>
      )}
      {narrow && drawer && (
        <Modal
          title={t("Navigation", "Навигация")}
          appearance={isProduction ? "edge-drawer" : "surface"}
          close={() => setDrawer(false)}
          closeLabel={closeLabel}
        >
          <div className="drawer">{sidebar}</div>
        </Modal>
      )}
      <main>
        <header>
          <div className="bar">
            {(narrow || (!isProduction && !rail)) && (
              <IconButton
                icon="rail"
                label={t("Open navigation", "Открыть навигацию")}
                onClick={() => (narrow ? setDrawer(true) : setRail(true))}
              />
            )}
            {s.title ? (
              <strong className="threadtitle">{s.title}</strong>
            ) : labSigned ? (
              <span className="bar">
                <Icon name="model" />
                {t("Local fixture response", "Локальный тестовый ответ")}
              </span>
            ) : isProduction && !code ? (
              <AnchoredPicker
                title={t("Account model catalog", "Каталог моделей аккаунта")}
                label={
                  account.model?.label ?? t("Account models", "Модели аккаунта")
                }
              >
                {({ close }) =>
                  account.status?.state === "signed-in" ? (
                    <CatalogChooser
                      account={account}
                      t={t}
                      onSelect={(m) => {
                        account.select(m.id);
                        close();
                      }}
                    />
                  ) : (
                    <>
                      <p>
                        {t(
                          "No native Account catalog is connected.",
                          "Каталог моделей аккаунта не подключён.",
                        )}
                      </p>
                      {web.available && (
                        <p className="muted">
                          {t(
                            "See your models and prices in the full web workspace.",
                            "Ваши модели и цены доступны в полном веб-пространстве.",
                          )}
                        </p>
                      )}
                      <div className="chips">
                        <WebWorkspaceButton
                          workspace={web}
                          t={t}
                          primary
                          label={t(
                            "See models on the web",
                            "Открыть модели в вебе",
                          )}
                        />
                        {account.status?.canSignIn && (
                          <button
                            onClick={() => {
                              close();
                              settings("Account");
                            }}
                          >
                            {t(
                              "Connect Desktop Account",
                              "Подключить аккаунт Desktop",
                            )}
                          </button>
                        )}
                      </div>
                    </>
                  )
                }
              </AnchoredPicker>
            ) : (
              <Menu
                icon="model"
                label={
                  s.model ||
                  demo?.models[0] ||
                  t("Select model", "Выбрать модель")
                }
                items={choose(
                  demo?.models ?? [],
                  s.model || demo?.models[0] || "",
                  (model) => patch({ model }),
                )}
              />
            )}
          </div>
          <div className="bar web-header-right">
            {(!isProduction || !narrow) && panelActions}
            {isProduction && (
              <>
                <button
                  type="button"
                  className="web-credit"
                  title={t(
                    "Credits are shown on the official Account site",
                    "Баланс доступен на официальном сайте",
                  )}
                  onClick={() =>
                    account.canOpen
                      ? account.open("account")
                      : settings("Billing")
                  }
                >
                  <Icon name="gem" />
                  <span>{t("Credits on web", "Кредиты в вебе")}</span>
                </button>
                <button
                  type="button"
                  className="web-account-pill"
                  onClick={() =>
                    account.status?.canSignIn ||
                    account.status?.state === "signed-in" ||
                    !web.available
                      ? settings("Account")
                      : web.open("account")
                  }
                >
                  <Icon name="account" />
                  <span>
                    {account.status?.state === "signed-in"
                      ? t("Account", "Аккаунт")
                      : t("Sign in", "Войти")}
                  </span>
                </button>
              </>
            )}
          </div>
        </header>
        {runtime && (
          <div className="labnotice">
            <span>
              {t(
                "Local lab · Synthetic account and stream only · No charges",
                "Локальный стенд · Тестовый вход и поток · Без списаний",
              )}
            </span>
            <button onClick={() => settings("Account")}>
              {lab.auth?.state === "signed-in"
                ? t("Lab account", "Аккаунт стенда")
                : t("Open lab account", "Открыть аккаунт стенда")}
            </button>
          </div>
        )}
        <div className="workspace">
          <div className="column">
            <div className={"stage" + (s.title ? " active" : "")}>
              {!s.title ? (
                <section className="welcome">
                  {isProduction ? (
                    <WebOrb reduce={prefs.appearance.motion === "reduced"} />
                  ) : (
                    <div className="orb" aria-hidden="true">
                      <img className="sphere" src={orb} alt="" />
                      <img className="orbmark" src={logo} alt="" />
                    </div>
                  )}
                  {isProduction && !code ? (
                    <h1>
                      {t(
                        "What can we create together?",
                        "Что создадим вместе?",
                      )}
                    </h1>
                  ) : (
                    <h1>
                      {code
                        ? t("What are we ", "Что будем ")
                        : demo
                          ? t("Good evening, ", "Добрый вечер, ")
                          : t("Welcome to ", "Добро пожаловать в ")}
                      <em>
                        {code
                          ? t("building?", "создавать?")
                          : (demo?.person ?? "Genyxo")}
                      </em>
                    </h1>
                  )}
                  <p>
                    {code
                      ? isProduction
                        ? t(
                            "Compare texts and review patches locally. No repository is changed.",
                            "Сравнивайте тексты и проверяйте патчи локально. Репозиторий не меняется.",
                          )
                        : t(
                            "Choose a repository to explore, plan, or review changes.",
                            "Выберите репозиторий для анализа, планирования или проверки изменений.",
                          )
                      : demo
                        ? t(
                            "Every leading model, one credit balance. Ask anything or pick a starting point.",
                            "Ведущие модели, единый баланс. Задайте вопрос или выберите, с чего начать.",
                          )
                        : labMode
                          ? t(
                              "Sign in to the local lab for a test response. No real model is connected.",
                              "Войдите на локальный стенд для тестового ответа. Настоящая модель не подключена.",
                            )
                          : t(
                              "Full chat, your models and history are available in Genyxo Web.",
                              "Полный чат, ваши модели и история доступны в Genyxo Web.",
                            )}
                  </p>
                </section>
              ) : (
                <section className="conversation">
                  <small>
                    {demo
                      ? t("LOCAL PREVIEW", "ЛОКАЛЬНЫЙ ПРЕДПРОСМОТР")
                      : t("LOCAL WORKSPACE", "ЛОКАЛЬНОЕ ПРОСТРАНСТВО")}
                  </small>
                  <h1>{s.title}</h1>
                  {labMode ? (
                    <LabResponses turns={lab.turns} stop={lab.stop} t={t} />
                  ) : (
                    <>
                      {s.messages.map((v, i) => (
                        <p className="bubble" key={i}>
                          {v}
                        </p>
                      ))}
                      <p className="muted">
                        {t(
                          "No model response or external execution.",
                          "Без ответа модели и внешнего исполнения.",
                        )}
                      </p>
                    </>
                  )}
                </section>
              )}
              <div className="composer">
                {isProduction && (
                  <div className="web-composer-plus">
                    <Menu
                      compact
                      icon="plus"
                      label={t("Local tools", "Локальные инструменты")}
                      items={[
                        {
                          label: t(
                            "Analyze orders CSV",
                            "Анализ CSV с заказами",
                          ),
                          run: () => show("orders"),
                        },
                        {
                          label: t(
                            "Review patch offline",
                            "Проверить патч локально",
                          ),
                          run: () => show("patchReview"),
                        },
                      ]}
                    />
                  </div>
                )}
                <label className="sr" htmlFor="prompt">
                  {t("Message", "Сообщение")}
                </label>
                <textarea
                  id="prompt"
                  aria-describedby={labMode ? "lab-prompt-help" : undefined}
                  ref={prompt}
                  value={s.draft}
                  rows={isProduction ? 1 : 2}
                  maxLength={16000}
                  placeholder={
                    code
                      ? t("Describe a change…", "Опишите изменение…")
                      : isProduction
                        ? t("Local draft…", "Локальный черновик…")
                        : t("Message Genyxo…", "Напишите Genyxo…")
                  }
                  onChange={(e) => patch({ draft: e.target.value })}
                  onKeyDown={(e) => {
                    if (isSendShortcut(e.nativeEvent, prefs.sendKey)) {
                      e.preventDefault();
                      send();
                    }
                  }}
                />
                {labMode && (
                  <p className="muted" id="lab-prompt-help">
                    {!labSigned
                      ? t(
                          "Sign in to the local lab to send a test message.",
                          "Для отправки тестового сообщения войдите на локальный стенд.",
                        )
                      : !lab.ready
                        ? t(
                            "Native chat events unavailable. Nothing was sent.",
                            "Поток нативных событий недоступен. Ничего не отправлено.",
                          )
                        : s.draft.trim() && !validPrompt(s.draft)
                          ? t(
                              "Test message too long. Limit: ",
                              "Сообщение слишком длинное. Лимит: ",
                            ) +
                            PROMPT_BYTES +
                            t(" bytes.", " байт.")
                          : t(
                              "This message is only sent to the local lab. Do not enter private data.",
                              "Сообщение отправляется только на локальный стенд. Не вводите личные данные.",
                            )}
                  </p>
                )}
                {s.attached.length > 0 && (
                  <div className="chips">
                    {s.attached.map((f) => (
                      <button
                        key={f}
                        onClick={() =>
                          patch({ attached: s.attached.filter((a) => a !== f) })
                        }
                      >
                        {f} ×
                      </button>
                    ))}
                  </div>
                )}
                <div className="bar">
                  {!isProduction && (
                    <>
                      <Menu
                        compact
                        icon="plus"
                        label={t("Attach file", "Прикрепить файл")}
                        items={choose(fileList, "", (f) =>
                          patch({ attached: [...new Set([...s.attached, f])] }),
                        )}
                      />
                      <span className="grow" />
                      <IconButton
                        icon="mic"
                        label={t(
                          "Dictation unavailable",
                          "Диктовка недоступна",
                        )}
                        disabled
                      />
                    </>
                  )}
                  <button
                    className="send"
                    aria-label={
                      isProduction
                        ? t(
                            "Native chat unavailable",
                            "Настольный чат недоступен",
                          )
                        : s.draft.trim()
                          ? t("Send", "Отправить")
                          : t(
                              "Voice mode unavailable",
                              "Голосовой режим недоступен",
                            )
                    }
                    onClick={send}
                    disabled={!sendable}
                  >
                    <Icon name={s.draft.trim() ? "send" : "mic"} />
                  </button>
                </div>
              </div>
              {isProduction && (
                <div className="web-launch-block">
                  <div className="web-launch-actions">
                    <WebWorkspaceButton workspace={web} t={t} primary />
                    <button
                      type="button"
                      className="web-entry"
                      onClick={() => show(code ? "patchReview" : "orders")}
                    >
                      <Icon name={code ? "code" : "file"} />
                      {code
                        ? t("Review patch", "Проверить патч")
                        : t("Analyze CSV", "Анализ CSV")}
                    </button>
                    {narrow && (
                      <div
                        className="bar web-mobile-panels"
                        role="group"
                        aria-label={t(
                          "Local task panels",
                          "Локальные панели задачи",
                        )}
                      >
                        {panelActions}
                      </div>
                    )}
                  </div>
                  {web.available && (
                    <small>
                      {t(
                        "Uses your browser session. Local drafts are not sent.",
                        "Использует сессию браузера. Локальные черновики не отправляются.",
                      )}
                    </small>
                  )}
                  <WebWorkspaceStatus workspace={web} t={t} />
                </div>
              )}
              <div className="contexts">
                <Menu
                  icon="folder"
                  label={
                    s.project ||
                    (code
                      ? t("Select repository", "Выбрать репозиторий")
                      : t("Project or folder", "Проект или папка"))
                  }
                  items={choose(demo?.projects ?? [], s.project, (project) =>
                    patch({ project, branch: "" }),
                  )}
                />
                {code && (
                  <Menu
                    icon="branch"
                    label={s.branch || t("Branch", "Ветка")}
                    items={choose(
                      s.project ? (demo?.branches ?? []) : [],
                      s.branch,
                      (branch) => patch({ branch }),
                    )}
                  />
                )}
                <span className="grow" />
                <Menu
                  label={efforts[s.effort]}
                  items={options(efforts, s.effort, (effort) =>
                    patch({ effort }),
                  )}
                />
                <Menu
                  icon="shield"
                  label={permissions[s.permission]}
                  items={options(permissions, s.permission, (permission) =>
                    patch({ permission }),
                  )}
                />
              </div>
              <section className="recent">
                <div className="bar">
                  <h2>{t("Recent artifacts", "Недавние артефакты")}</h2>
                  <span className="grow" />
                  {code ? (
                    <button onClick={() => show("patchReview")}>
                      {t("Review patch offline", "Проверить патч локально")}
                    </button>
                  ) : (
                    <button onClick={() => show("orders")}>
                      {t("Analyze orders CSV", "Анализ CSV с заказами")}
                    </button>
                  )}
                  <button onClick={() => show("library")}>
                    {t("View all", "Все")}
                  </button>
                </div>
                {demo ? (
                  <div className="cards">
                    {(code ? [2, 1, 0] : [0, 1, 2]).map((i) => (
                      <button
                        className="card"
                        key={i}
                        onClick={() => openFile(fileList[i])}
                      >
                        <div className={"cover cover-" + i} aria-hidden="true">
                          {i === 0 ? (
                            <div className="paper">
                              <b>{demo.contents[i].split("\n")[0]}</b>
                              <i />
                              <i />
                              <i />
                              <small>{demo.contents[i].split("\n")[2]}</small>
                              <i />
                            </div>
                          ) : i === 1 ? (
                            <div className="sheet">
                              {demo.contents[i]
                                .split("\n")
                                .map((row, index) => (
                                  <div key={index}>
                                    {row.split(",").map((col, j) => (
                                      <span key={j}>{col}</span>
                                    ))}
                                  </div>
                                ))}
                            </div>
                          ) : (
                            <pre>{demo.contents[i]}</pre>
                          )}
                        </div>
                        <span>
                          <Icon name={i === 2 ? "code" : "file"} />
                          {fileList[i]}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="empty">
                    {t(
                      "No recent artifacts on this device.",
                      "На этом устройстве пока нет артефактов.",
                    )}
                  </p>
                )}
              </section>
              <p className="footnote">
                {demo
                  ? t(
                      "Fixture mode · In memory only",
                      "Демонстрационный режим · Только в памяти",
                    )
                  : runtime
                    ? t(
                        "Local lab · No production services",
                        "Локальный стенд · Без сервисов production",
                      )
                    : t(
                        "Offline · Drafts stay in this window",
                        "Автономно · Черновики остаются в этом окне",
                      )}
              </p>
            </div>
          </div>
          {s.panel && !narrow && (
            <aside className="inspector">
              <div className="bar">
                <h2 ref={sectionTitle} tabIndex={-1}>
                  {panelTitle}
                </h2>
                <span className="grow" />
                <IconButton
                  icon="close"
                  label={closeLabel}
                  onClick={() => panel("")}
                />
              </div>
              {inspector}
            </aside>
          )}
        </div>
      </main>
      {s.panel && narrow && (
        <Modal
          title={panelTitle}
          close={() => panel("")}
          closeLabel={closeLabel}
        >
          {inspector}
        </Modal>
      )}
      {drawModal()}
      {manager && (
        <Manager
          metrics={demo?.metrics}
          t={t}
          queue={queue}
          dispatch={dispatch}
          close={() => setManager(false)}
          performance={() => settings("Performance")}
        />
      )}
      {page === "desktop" && (
        <Settings
          outline={[
            s.title,
            ...s.messages,
            ...(labMode ? lab.turns.map((x) => x.prompt) : []),
          ].filter(Boolean)}
          accountPanel={
            runtime ? (
              <LabAccount
                auth={lab.auth}
                busy={lab.authBusy}
                error={lab.authError}
                action={lab.account}
                t={t}
              />
            ) : isProduction ? (
              <ProductionAccount account={account} t={t} />
            ) : undefined
          }
          officialAccount={
            isProduction && account.canOpen ? (
              <OfficialWeb account={account} t={t} destination="account" />
            ) : undefined
          }
          start={start}
          t={t}
          info={info}
          menuError={menuError}
          lang={prefs.lang}
          setLang={(lang) => {
            setPrefs({ ...prefs, lang });
            if (!savePreferences(prefs.appearance, lang, prefs.sendKey))
              notify(
                t(
                  "Language applies to this window only.",
                  "Язык изменён только для этого окна.",
                ),
              );
          }}
          sendKey={prefs.sendKey}
          setSendKey={(sendKey) => {
            setPrefs({ ...prefs, sendKey });
            if (!savePreferences(prefs.appearance, prefs.lang, sendKey))
              notify(
                t(
                  "Shortcut applies to this window only.",
                  "Сочетание клавиш действует только в этом окне.",
                ),
              );
          }}
          appearance={prefs.appearance}
          save={setAppearance}
          queue={queue}
          dispatch={dispatch}
          close={closeSettings}
        />
      )}
      {message && (
        <div role="status" className="toast">
          {message}
          <IconButton
            label={closeLabel}
            icon="close"
            onClick={() => notify("")}
          />
        </div>
      )}
    </div>
  );
}
async function boot() {
  // Vite folds this branch at build time. No query string or runtime preference can enable demo data.
  if (import.meta.env.MODE === "fixture") {
    const [{ demoWorkspace: demo }, { createDemoQueue }] = await Promise.all([
      import("./p02/demo-workspace"),
      import("./queue/demo"),
    ]);
    createRoot(document.getElementById("root")!).render(
      <App demo={demo} seed={createDemoQueue()} />,
    );
    return;
  }
  if (import.meta.env.MODE === "native-lab") {
    const { labRuntime } = await import("./native-lab/bridge");
    createRoot(document.getElementById("root")!).render(
      <App demo={null} seed={emptyQueue()} runtime={labRuntime} />,
    );
    return;
  }
  const { NativeWorkspace } =
    await import("./native-workspace/NativeWorkspace");
  createRoot(document.getElementById("root")!).render(<NativeWorkspace />);
}
void boot();
