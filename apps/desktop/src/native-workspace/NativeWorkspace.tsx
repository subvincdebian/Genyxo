import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getDesktopVersion, onNavigation } from "../native";
import type { DesktopVersion } from "../contract";
import { Icon, IconButton, Modal, type IconName } from "../p02/controls";
import {
  isSendShortcut,
  present,
  readPreferences,
  savePreferences,
  sendKeys,
  type Appearance,
  type Text,
} from "../p02/preferences";
import { AnchoredPicker } from "../parity/AnchoredPicker";
import { OfflineOrders } from "../offline-orders/OfflineOrders";
import { OfflinePatch } from "../offline-patch/OfflinePatch";
import brand from "../../../web/public/images/logo.svg";
import orb from "../../../../docs/desktop/preview/orb.png";
import {
  canBegin,
  PROMPT_MAX,
  validPrompt,
  unavailable,
  type Turn,
} from "./contracts";
import { useWorkspace } from "./useWorkspace";
import {
  NativePrototypeSettings,
  PrototypeThemeSamples,
} from "./NativePrototypeSettings";
import { ApplicationMenu } from "./ApplicationMenu";
import { WorkspaceBreakReminder } from "./WellbeingSettings";
import { DeviceTypography } from "./DeviceTypography";
import { DesktopCapabilities } from "./DesktopCapabilities";
import { WorkspaceSkeleton } from "./WorkspaceSkeleton";
import { type Command } from "./menu-items";
import { MenuInfo, MenuPalette } from "./MenuContent";
import { ProfileCard, UsagePanel } from "./AccountOverview";
import { AccountTranscript } from "./AccountTranscript";
import { LocalBrowser } from "./LocalBrowser";
import { ProductHelp } from "./ProductHelp";
import {
  CHAT_BOOK_LIMIT,
  adjacentChat,
  appendChat,
  dirtyScene,
  emptyChatBook,
  type ChatBook,
  type ChatScene,
} from "./chat-book";
import { LocalProjects } from "../local-projects/LocalProjects";
import { clearProjectSession } from "../local-projects/store";
import { readMenuFile, type LocalFile } from "./menu-local";
import {
  desktopMenuError,
  desktopMenuWindow,
  isCodeMenuWindow,
  isDesktopMenuHost,
  openManualTerminal,
  pickMenuFolder,
  moveMenuPreview,
  receiveMenuPreview,
  confirmMenuPreview,
} from "../menu-os";
import "./native-workspace.css";

type Surface =
  | "account-transcript"
  | ""
  | "settings"
  | "search"
  | "tools"
  | "orders"
  | "patch"
  | "discard"
  | "palette"
  | "local-file"
  | "local-folder"
  | "find"
  | "help"
  | "shortcuts"
  | "release-notes"
  | "troubleshoot"
  | "about"
  | "menu-confirm"
  | "menu-error"
  | "new-project"
  | "projects"
  | "find-files"
  | "support"
  | "feedback"
  | "policy"
  | "privacy"
  | "terms"
  | "update";
type Config = ReturnType<typeof readPreferences>;
type Session = ReturnType<typeof useWorkspace>;
function Action({
  icon,
  children,
  onClick,
  disabled = false,
}: {
  icon: IconName;
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="native-action"
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} />
      <span>{children}</span>
    </button>
  );
}
function useMobile() {
  const [mobile, change] = useState(
    () => matchMedia("(max-width: 960px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(max-width: 960px)"),
      check = () => change(media.matches);
    media.addEventListener("change", check);
    check();
    return () => media.removeEventListener("change", check);
  }, []);
  return mobile;
}
function AccountState({ session, t }: { session: Session; t: Text }) {
  const a = session.account;
  const name =
    a.state === "signed-in"
      ? t("Signed in on this device", "Вход выполнен на этом устройстве")
      : a.state === "awaiting-browser"
        ? t("Waiting for browser approval", "Ожидаем подтверждение в браузере")
        : a.state === "signed-out" || canBegin(a)
          ? t("Not signed in", "Вход не выполнен")
          : session.connected === null
            ? t("Checking this installation…", "Проверяем приложение…")
            : t("Native Account is unavailable", "Аккаунт Desktop недоступен");
  return (
    <section
      className="native-preferences-section"
      aria-label={t("Account", "Аккаунт")}
    >
      <h3>{t("Account", "Аккаунт")}</h3>
      <p role="status" data-testid="native-account-state">
        {name}
      </p>
      {session.connected === null && <WorkspaceSkeleton shape="account" />}
      {a.state === "awaiting-browser" && a.verificationCode && (
        <p className="native-verification">
          {t(
            "Verify that this code matches the one in your browser:",
            "Убедитесь, что код совпадает с кодом в браузере:",
          )}{" "}
          <strong>{a.verificationCode}</strong>
        </p>
      )}
      {canBegin(a) && (
        <p className="muted">
          {t(
            "Your system browser opens for sign-in approval. Chat stays in Desktop.",
            "Системный браузер откроется для подтверждения входа. Чат останется в Desktop.",
          )}
        </p>
      )}
      {a.state === "unavailable" &&
        !canBegin(a) &&
        session.connected !== null && (
          <p className="muted">
            {t(
              "This installation cannot confirm a native session. You can still use local tools.",
              "Это приложение не может подтвердить нативный сеанс. Локальные инструменты доступны.",
            )}
          </p>
        )}
      <div className="native-button-row">
        {canBegin(a) && (
          <button
            className="native-primary"
            disabled={session.accountBusy}
            onClick={() => session.auth("begin")}
          >
            {t("Sign in", "Войти")}
          </button>
        )}
        {a.state === "awaiting-browser" && (
          <button
            className="native-secondary"
            disabled={session.accountBusy}
            onClick={() => session.auth("cancel")}
          >
            {t("Cancel sign-in", "Отменить вход")}
          </button>
        )}
        {a.state === "signed-in" && (
          <button
            className="native-secondary"
            disabled={session.accountBusy}
            onClick={() => session.auth("logout")}
          >
            {t("Sign out", "Выйти")}
          </button>
        )}
        {a.state === "unavailable" &&
          session.connected === true &&
          !canBegin(a) && (
            <button
              className="native-secondary"
              disabled={session.accountBusy}
              onClick={() => session.auth("status")}
            >
              {t("Check connection", "Проверить подключение")}
            </button>
          )}
      </div>
      {session.accountError && (
        <p role="alert">
          {t(
            "The Account action could not be confirmed.",
            "Не удалось подтвердить действие с аккаунтом.",
          )}
        </p>
      )}
    </section>
  );
}
function DevicePreferences({
  prefs,
  change,
  t,
  version,
  section,
}: {
  prefs: Config;
  change: (next: Config) => void;
  t: Text;
  version: DesktopVersion | null;
  section: "appearance" | "desktop";
}) {
  const { appearance, lang, sendKey } = prefs;
  function field(key: keyof Appearance, value: string) {
    change({ ...prefs, appearance: { ...appearance, [key]: value } });
  }
  if (section === "appearance")
    return (
      <section
        className="native-preferences-section"
        aria-label={t("General", "Общие")}
      >
        <h3>{t("General", "Общие")}</h3>
        <label className="native-setting">
          {t("Theme", "Тема")}
          <select
            value={appearance.theme}
            onChange={(e) => field("theme", e.currentTarget.value)}
          >
            <option value="dark">{t("Dark", "Тёмная")}</option>
            <option value="light">{t("Light", "Светлая")}</option>
            <option value="system">{t("System", "Системная")}</option>
          </select>
        </label>
        <label className="native-setting">
          {t("Interface scale", "Масштаб интерфейса")}
          <select
            value={appearance.zoom}
            onChange={(e) => field("zoom", e.currentTarget.value)}
          >
            {["90", "100", "110", "125", "150", "200"].map((x) => (
              <option key={x} value={x}>
                {x}%
              </option>
            ))}
          </select>
        </label>
        <PrototypeThemeSamples
          theme={appearance.theme}
          change={(theme) => field("theme", theme)}
          t={t}
        />
        <DeviceTypography appearance={appearance} change={field} t={t} />
      </section>
    );
  return (
    <section
      className="native-preferences-section"
      aria-label={t("This device", "Это устройство")}
    >
      <h3>{t("This device", "Это устройство")}</h3>
      <label className="native-setting">
        {t("Language", "Язык")}
        <select
          value={lang}
          onChange={(e) =>
            change({
              ...prefs,
              lang: e.currentTarget.value === "en" ? "en" : "ru",
            })
          }
        >
          <option value="ru">Русский</option>
          <option value="en">English</option>
        </select>
      </label>
      <label className="native-setting">
        {t("Send key combination", "Клавиши отправки")}
        <select
          value={sendKey}
          onChange={(e) => {
            const value = sendKeys.find((k) => k === e.currentTarget.value);
            if (value) change({ ...prefs, sendKey: value });
          }}
        >
          {sendKeys.map((x, i) => (
            <option key={x} value={x}>
              {
                [
                  "Enter",
                  version?.platform === "macos" ? "⌘+Enter" : "Ctrl+Enter",
                  "Shift+Enter",
                  "Alt+Enter",
                  t("Send button only", "Только кнопка"),
                ][i]
              }
            </option>
          ))}
        </select>
      </label>
      {version && <p className="muted">Genyxo Desktop {version.version}</p>}
    </section>
  );
}
function ReadHistory({
  session,
  t,
  filter = "",
  onRead,
}: {
  onRead: (id: string) => void;
  session: Session;
  t: Text;
  filter?: string;
}) {
  const data = session.history.phase === "ready" ? session.history.data : null;
  const waiting = session.history.phase === "waiting";
  const matches = data?.conversations.filter((r) =>
    r.title.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );
  const format = new Intl.DateTimeFormat(t("en", "ru"), {
    month: "short",
    day: "numeric",
  });
  return (
    <section
      className="native-history"
      aria-label={t("Recent chats", "Недавние чаты")}
    >
      <div className="native-history-label">
        <h2>{t("Recent chats", "Недавние чаты")}</h2>
        {session.history.phase === "error" && (
          <button className="native-secondary" onClick={session.loadHistory}>
            {t("Retry", "Повторить")}
          </button>
        )}
      </div>
      {(!matches?.length || data?.hasMore) && (
        <p className="muted" role="status" data-testid="native-history-state">
          {waiting
            ? t("Reading recent chats…", "Загружаем недавние чаты…")
            : session.history.phase === "error"
              ? t(
                  "Recent chats couldn’t be loaded.",
                  "Не удалось загрузить недавние чаты.",
                )
              : session.history.phase === "off"
                ? t(
                    "Recent chats aren’t available in this session.",
                    "Недавние чаты недоступны в этом сеансе.",
                  )
                : !matches?.length
                  ? filter.trim()
                    ? t("No matching chats.", "Нет совпадений.")
                    : t("No recent chats.", "Недавних чатов нет.")
                  : t(
                      "Showing the most recent conversations.",
                      "Показаны последние диалоги.",
                    )}
        </p>
      )}
      {waiting && <WorkspaceSkeleton shape="history" />}
      {!!matches?.length && (
        <ul>
          {matches.map((r) => (
            <li key={r.publicId}>
              <button
                type="button"
                className="native-recent-open"
                onClick={() => onRead(r.publicId)}
              >
                {r.title}
              </button>
              <time dateTime={r.lastActivityAt}>
                {format.format(new Date(r.lastActivityAt))}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
function ReadModels({
  session,
  t,
  onPick,
}: {
  session: Session;
  t: Text;
  onPick: (id: string) => void;
}) {
  const [query, change] = useState("");
  const catalog =
    session.catalog.phase === "ready" ? session.catalog.data : null;
  const waiting = session.catalog.phase === "waiting";
  const models = catalog?.models
    .filter((row) =>
      row.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    )
    .slice(0, 30);
  return (
    <>
      {catalog && (
        <input
          type="search"
          data-initial
          aria-label={t("Search models", "Искать модели")}
          placeholder={t("Search models", "Искать модели")}
          value={query}
          onChange={(e) => change(e.currentTarget.value)}
        />
      )}
      {catalog && !session.verified && (
        <p className="muted">
          {t(
            "Catalog prices only. Sending is unavailable.",
            "Цены из каталога. Отправка недоступна.",
          )}
        </p>
      )}
      {(!models?.length || !catalog) && (
        <p role="status" className="muted" data-testid="native-catalog-state">
          {waiting
            ? t("Loading models…", "Загружаем модели…")
            : session.catalog.phase === "error"
              ? t(
                  "The model catalog couldn’t be loaded.",
                  "Не удалось загрузить каталог моделей.",
                )
              : !catalog
                ? t(
                    "The Account catalog is unavailable.",
                    "Каталог аккаунта недоступен.",
                  )
                : query
                  ? t("No matching models.", "Нет подходящих моделей.")
                  : t(
                      "Your account has no available models.",
                      "Для аккаунта нет доступных моделей.",
                    )}
        </p>
      )}
      <div className="native-model-list" aria-busy={waiting}>
        {waiting && <WorkspaceSkeleton shape="models" />}
        {models?.map((row) => (
          <button
            key={row.id}
            type="button"
            className="native-model-row"
            disabled={
              !session.verified || row.creditCost !== 0 || !!session.active
            }
            aria-pressed={session.verified && session.model?.id === row.id}
            onClick={() => onPick(row.id)}
          >
            <span>{row.label}</span>
            <small>
              {row.creditCost === 0
                ? t("0 credits", "0 кредитов")
                : t(
                    `${row.creditCost} credits · not available for native chat`,
                    `${row.creditCost} кредитов · недоступно для нативного чата`,
                  )}
            </small>
          </button>
        ))}
      </div>
      {!!catalog && models?.length === 30 && (
        <small>
          {t(
            "Search to see all matches.",
            "Уточните поиск, чтобы увидеть остальные результаты.",
          )}
        </small>
      )}
      {session.catalog.phase === "error" && (
        <button className="native-secondary" onClick={session.loadCatalog}>
          {t("Retry", "Повторить")}
        </button>
      )}
    </>
  );
}
function SelectableText({ text, label }: { text: string; label: string }) {
  return (
    <textarea
      className="native-caret-text"
      aria-label={label}
      readOnly
      spellCheck={false}
      value={text}
      rows={Math.min(
        12,
        Math.max(3, text.split("\n").length, Math.ceil(text.length / 78)),
      )}
    />
  );
}
function Transcript({
  turn,
  t,
  last,
  caret,
}: {
  turn: Turn;
  t: Text;
  last: boolean;
  caret: boolean;
}) {
  const state = {
    sending: t("Sending…", "Отправляем…"),
    streaming: t("Receiving response…", "Получаем ответ…"),
    stopping: t(
      "Stop requested. Awaiting confirmation…",
      "Остановка запрошена. Ждём подтверждения…",
    ),
    done: t("Response complete.", "Ответ получен."),
    error: t(
      "The server did not complete this response.",
      "Сервер не завершил ответ.",
    ),
    unknown: t(
      "The outcome is unknown. Nothing was retried automatically.",
      "Результат неизвестен. Автоматического повтора не было.",
    ),
    stopped: t("Response stopped.", "Ответ остановлен."),
  }[turn.state];
  return (
    <article className="native-turn">
      {caret ? (
        <SelectableText
          text={turn.request.message}
          label={t("Your message", "Ваше сообщение")}
        />
      ) : (
        <p className="native-user-message">{turn.request.message}</p>
      )}
      {turn.answer &&
        (caret ? (
          <SelectableText
            text={turn.answer}
            label={t("Model answer", "Ответ модели")}
          />
        ) : (
          <p className="native-assistant-message" data-testid="native-response">
            {turn.answer}
          </p>
        ))}
      {turn.truncated && (
        <p className="muted">
          {t(
            "Part of this long response is not displayed.",
            "Часть длинного ответа не отображается.",
          )}
        </p>
      )}
      <p
        className="native-response-state muted"
        data-testid="native-stream-status"
        role={last ? "status" : undefined}
      >
        {state}
      </p>
    </article>
  );
}
function PrototypeArtifacts({
  t,
  code,
  show,
}: {
  t: Text;
  code: boolean;
  show: (surface: Surface) => void;
}) {
  const doc = (
    <div
      key="doc"
      className="native-artifact unavailable"
      aria-label={t("Documents are unavailable", "Документы недоступны")}
    >
      <span className="native-artifact-cover paper" aria-hidden="true">
        <span>
          <strong>{t("Document", "Документ")}</strong>
          <i />
          <i />
          <i />
          <b>{t("Example layout", "Пример макета")}</b>
          <i />
          <i />
        </span>
      </span>
      <span className="native-artifact-label">
        <Icon name="file" />
        {t("Documents · unavailable", "Документы · недоступны")}
      </span>
    </div>
  );
  const csv = (
    <button
      key="csv"
      type="button"
      className="native-artifact"
      onClick={() => show("orders")}
    >
      <span className="native-artifact-cover grid-cover" aria-hidden="true">
        <span>
          <i>
            <b>{t("Order", "Заказ")}</b>
            <b>{t("Status", "Статус")}</b>
            <b>{t("Total", "Сумма")}</b>
          </i>
          {[0, 1, 2, 3].map((n) => (
            <i key={n}>
              <b>—</b>
              <b>—</b>
              <b>—</b>
            </i>
          ))}
        </span>
      </span>
      <span className="native-artifact-label">
        <Icon name="file" />
        {t("Analyze orders CSV", "Анализ CSV с заказами")}
      </span>
    </button>
  );
  const patch = (
    <button
      key="patch"
      type="button"
      className="native-artifact"
      onClick={() => show("patch")}
    >
      <span className="native-artifact-cover source" aria-hidden="true">
        <span>
          <strong>{t("Example diff", "Пример различий")}</strong>
          <em>− old line</em>
          <br />
          <b>
            + new line
            <br />+ another line
          </b>
        </span>
      </span>
      <span className="native-artifact-label">
        <Icon name="code" />
        {t("Review patch offline", "Проверить патч локально")}
      </span>
    </button>
  );
  return (
    <section
      className="native-artifacts"
      aria-label={t("Starting points", "С чего начать")}
    >
      <div className="native-artifacts-head">
        <h2>{t("Starting points", "С чего начать")}</h2>
        <button type="button" onClick={() => show("tools")}>
          {t("View all", "Смотреть все")}
        </button>
      </div>
      <div className="native-artifacts-grid">
        {code ? [patch, csv, doc] : [doc, csv, patch]}
      </div>
    </section>
  );
}
const noop = () => {};
const localSession: Session = {
  account: unavailable,
  connected: false,
  accountBusy: false,
  accountError: false,
  auth: noop,
  catalog: { phase: "off" },
  history: { phase: "off" },
  loadCatalog: noop,
  loadHistory: noop,
  model: undefined,
  choose: noop,
  verified: false,
  listening: false,
  turns: [],
  submit: () => false,
  stop: noop,
  stopError: false,
  clearTurns: noop,
  restoreTurns: () => false,
  active: undefined,
  stopSupported: false,
};
export function NativeWorkspace() {
  return isCodeMenuWindow() ? (
    <WorkspaceContent session={localSession} localCode epoch={0} />
  ) : (
    <AccountWorkspace />
  );
}
function AccountWorkspace() {
  const [epoch, setEpoch] = useState(0);
  const session = useWorkspace(() => setEpoch((n) => n + 1));
  return <WorkspaceContent session={session} localCode={false} epoch={epoch} />;
}
function WorkspaceContent({
  session,
  localCode,
  epoch,
}: {
  session: Session;
  localCode: boolean;
  epoch: number;
}) {
  const [prefs, setPrefs] = useState(readPreferences),
    [draft, setDraft] = useState(""),
    [chatBook, setChatBook] = useState(emptyChatBook),
    [newLimit, setNewLimit] = useState(false),
    [surface, open] = useState<Surface>(""),
    [selectedRecent, selectRecent] = useState(""),
    [drawer, showDrawer] = useState(false),
    [railClosed, setRailClosed] = useState(false),
    [mode, setMode] = useState<"genyxo" | "code">(
      localCode ? "code" : "genyxo",
    ),
    [panel, setPanel] = useState<"" | "activity" | "files" | "browser">(""),
    [split, setSplit] = useState(false),
    [caret, setCaret] = useState(false),
    [htmlFile, setHtmlFile] = useState<LocalFile | null>(null),
    [searchArea, setSearchArea] = useState<"local" | "recent">("local"),
    [find, setFind] = useState(""),
    [notice, setNotice] = useState(""),
    [version, setVersion] = useState<DesktopVersion | null>(null);
  const opener = useRef<HTMLElement | null>(null),
    restoreSettings = useRef<"settings" | "account" | null>(null),
    settingsTrigger = useRef<HTMLButtonElement>(null),
    accountTrigger = useRef<HTMLButtonElement>(null),
    prompt = useRef<HTMLTextAreaElement>(null),
    drawerTrigger = useRef<HTMLButtonElement>(null),
    collapseRail = useRef<HTMLButtonElement>(null),
    workspace = useRef<HTMLDivElement>(null);
  const mobile = useMobile();
  const t: Text = (en, ru) => (prefs.lang === "ru" ? ru : en);
  const [appMenu, setAppMenu] = useState(false),
    [menuQuery, setMenuQuery] = useState(""),
    [matchIndex, setMatchIndex] = useState(0),
    [file, setFile] = useState<LocalFile | null>(null),
    [folder, setFolder] = useState<{
      name: string;
      entries: string[];
      truncated: boolean;
    } | null>(null),
    [menuError, setMenuError] = useState(""),
    [pending, setPending] = useState<"exit" | "close-window" | "reload">(
      "reload",
    ),
    [selection, setSelection] = useState(false),
    [moveBusy, setMoveBusy] = useState(false),
    [incomingReceipt, setIncomingReceipt] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null),
    htmlInput = useRef<HTMLInputElement>(null),
    fileSerial = useRef(0),
    previousEpoch = useRef(epoch),
    incomingRequest = useRef<ReturnType<typeof receiveMenuPreview> | null>(
      null,
    ),
    didConfirmIncoming = useRef(false),
    moveLock = useRef(false),
    previousProjectIdentity = useRef({ epoch, state: session.account.state }),
    route = useRef<{ pages: ("genyxo" | "code")[]; index: number }>({
      pages: [localCode ? "code" : "genyxo"],
      index: 0,
    });
  useLayoutEffect(() => {
    if (previousEpoch.current !== epoch) {
      previousEpoch.current = epoch;
      setDraft("");
      setChatBook(emptyChatBook());
      setNewLimit(false);
      setFind("");
      setMenuQuery("");
      setMatchIndex(0);
      fileSerial.current++;
      setFile(null);
      setFolder(null);
      setHtmlFile(null);
      setSelection(false);
      setSearchArea("local");
      open((prev) =>
        prev === "local-file" ||
        prev === "local-folder" ||
        prev === "find" ||
        prev === "discard" ||
        prev === "search" ||
        prev === "account-transcript"
          ? ""
          : prev,
      );
    }
  }, [epoch]);
  useLayoutEffect(() => {
    const identity = previousProjectIdentity.current;
    if (identity.epoch === epoch && identity.state === session.account.state)
      return;
    previousProjectIdentity.current = { epoch, state: session.account.state };
    clearProjectSession();
    open((prev) =>
      prev === "new-project" || prev === "projects" || prev === "find-files"
        ? ""
        : prev,
    );
  }, [epoch, session.account.state]);
  useEffect(
    () => () => {
      fileSerial.current++;
    },
    [],
  );
  function goMode(
    next: "genyxo" | "code",
    fromHistory = false,
    keepPane = false,
  ) {
    if (localCode && next !== "code") return;
    const h = route.current;
    if (!fromHistory && next !== h.pages[h.index]) {
      const pages = [...h.pages.slice(0, h.index + 1), next].slice(-100);
      route.current = { pages, index: pages.length - 1 };
    }
    setMode(next);
    if (!keepPane) {
      setPanel("");
      setSplit(false);
    }
    showDrawer(false);
  }

  useEffect(() => {
    document.documentElement.lang = prefs.lang;
    present(prefs.appearance);
  }, [prefs]);
  useEffect(() => {
    let active = true,
      unlisten: (() => void) | undefined;
    if (localCode) return;
    void getDesktopVersion().then(
      (v) => {
        if (active) setVersion(v);
      },
      () => {},
    );
    void onNavigation((action) => {
      if (action === "desktop" && active) show("settings");
    }).then(
      (fn) => {
        if (active) unlisten = fn;
        else fn();
      },
      () => {},
    );
    return () => {
      active = false;
      unlisten?.();
    };
  }, [localCode]);
  useEffect(() => {
    if (!localCode) return;
    let mounted = true;
    incomingRequest.current ??= receiveMenuPreview();
    void incomingRequest.current
      .then((value) => {
        if (!mounted || !value) return;
        const { view, ...preview } = value.preview;
        if (view === "file") {
          setFile(preview);
          open("local-file");
        } else {
          setHtmlFile(preview);
          setPanel("browser");
        }
        setIncomingReceipt(value.receipt);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [localCode]);
  useEffect(() => {
    // Acknowledge only after the preview (not just an IPC payload) is committed.
    if (!localCode || incomingReceipt === null || didConfirmIncoming.current)
      return;
    if (!(
      (file && surface === "local-file") ||
      (htmlFile && panel === "browser")
    ))
      return;
    didConfirmIncoming.current = true;
    void confirmMenuPreview(incomingReceipt).catch(() => {});
  }, [localCode, incomingReceipt, file, htmlFile, surface, panel]);
  const closeLabel = t("Close", "Закрыть");
  function show(next: Surface) {
    if (!surface) {
      const active = document.activeElement;
      opener.current = drawer
        ? drawerTrigger.current
        : active instanceof HTMLElement
          ? active
          : null;
      restoreSettings.current =
        next === "settings"
          ? active === accountTrigger.current
            ? "account"
            : "settings"
          : null;
    }
    if (next === "search") {
      setFind("");
      setMenuQuery("");
      setMatchIndex(0);
      setSearchArea(supportedHistory ? "recent" : "local");
    }
    showDrawer(false);
    open(next);
  }
  function readRecent(id: string) {
    if (
      session.account.state !== "signed-in" ||
      !session.account.canReadHistory ||
      session.history.phase !== "ready" ||
      !session.history.data.conversations.some((row) => row.publicId === id)
    )
      return;
    selectRecent(id);
    show("account-transcript");
  }
  function close() {
    selectRecent("");
    open("");
    const prior = opener.current;
    const kind = restoreSettings.current;
    opener.current = null;
    restoreSettings.current = null;
    requestAnimationFrame(() => {
      // The breakpoint can replace the opener while settings is open.
      const replacement =
        kind === "account"
          ? (accountTrigger.current ?? settingsTrigger.current)
          : kind === "settings"
            ? settingsTrigger.current
            : null;
      const next =
        prior?.isConnected && prior.getClientRects().length
          ? prior
          : (replacement ?? prompt.current);
      next?.focus({ preventScroll: true });
    });
  }
  function preferences(next: Config) {
    setPrefs(next);
    if (!savePreferences(next.appearance, next.lang, next.sendKey))
      setNotice(
        t(
          "Preferences apply to this window only.",
          "Настройки действуют только в этом окне.",
        ),
      );
  }
  const supportedHistory = session.account.canReadHistory;
  const isCode = mode === "code";
  const hasThread = !isCode && session.turns.length > 0;
  const composeEnabled = !isCode && session.verified && session.listening;
  const canSend =
    composeEnabled &&
    !session.active &&
    session.model?.creditCost === 0 &&
    validPrompt(draft);
  const status = !session.account.canChat
    ? t(
        "Native chat is not available in this session. Your draft stays here.",
        "Нативный чат недоступен в этом сеансе. Черновик останется здесь.",
      )
    : !session.verified
      ? t(
          "Waiting for verified chat capability.",
          "Ожидаем подтверждения доступа к чату.",
        )
      : !session.listening
        ? t("Connecting to native chat…", "Подключаем нативный чат…")
        : !session.model
          ? t(
              "Choose an available zero-credit model.",
              "Выберите доступную модель без списания.",
            )
          : !validPrompt(draft) && draft.trim()
            ? t(
                "The draft exceeds " + PROMPT_MAX + " UTF-8 bytes.",
                "Черновик превышает " + PROMPT_MAX + " байт в UTF-8.",
              )
            : t("This request uses 0 credits.", "Запрос не расходует кредиты.");
  function send() {
    if (!canSend || !session.model) return;
    if (session.submit(draft, session.model)) {
      history.current = { undo: [], redo: [] };
      setDraft("");
      setNotice("");
      requestAnimationFrame(() => prompt.current?.focus());
    }
  }
  const chatScene: ChatScene = { draft, turns: session.turns };
  const otherChatsDirty = chatBook.slots.some(
    (scene, i) => i !== chatBook.index && dirtyScene(scene),
  );
  function loadLocalChat(result: { book: ChatBook; scene: ChatScene } | null) {
    if (!result || !session.restoreTurns(result.scene.turns)) return;
    history.current = { undo: [], redo: [] };
    lastDraft.current = result.scene.draft;
    setChatBook(result.book);
    setDraft(result.scene.draft);
    setSelection(false);
    setMenuQuery("");
    setMatchIndex(0);
    setNotice("");
    open("");
    goMode("genyxo", false, true);
    requestAnimationFrame(() => prompt.current?.focus());
  }
  function newChat() {
    if (session.active || localCode) return;
    const full =
      chatBook.slots.length >= CHAT_BOOK_LIMIT && dirtyScene(chatScene);
    if (draft || full) {
      setNewLimit(full);
      show("discard");
      return;
    }
    const result = appendChat(chatBook, chatScene);
    if (result) loadLocalChat(result);
    else {
      goMode("genyxo", false, true);
      requestAnimationFrame(() => prompt.current?.focus());
    }
  }
  const zooms = ["90", "100", "110", "125", "150", "200"];
  const history = useRef<{ undo: string[]; redo: string[] }>({
    undo: [],
    redo: [],
  });
  useEffect(() => {
    history.current = { undo: [], redo: [] };
  }, [epoch]);
  const lastDraft = useRef(draft);
  lastDraft.current = draft;
  function editDraft(text: string) {
    if (text === lastDraft.current) return;
    history.current = {
      undo: [...history.current.undo, lastDraft.current].slice(-48),
      redo: [],
    };
    lastDraft.current = text;
    setDraft(text);
  }
  function dismissMenu(restore = true) {
    setAppMenu(false);
    if (restore) settingsTrigger.current?.focus({ preventScroll: true });
  }
  function issue(message: string) {
    setMenuError(message);
    show("menu-error");
  }
  const blocked = t(
    "This action could not be completed in this window.",
    "Не удалось выполнить действие в этом окне.",
  );
  async function openSelectedFile(f: File, htmlOnly = false) {
    const attempt = ++fileSerial.current;
    try {
      if (htmlOnly && !/\.html?$/i.test(f.name)) throw Error("type");
      const next = await readMenuFile(f);
      if (attempt !== fileSerial.current) return;
      if (htmlOnly) {
        setHtmlFile(next);
        setPanel("browser");
      } else {
        setFile(next);
        show("local-file");
      }
    } catch {
      if (attempt === fileSerial.current)
        issue(
          htmlOnly
            ? t(
                "Choose a UTF-8 HTML file up to 512 KiB.",
                "Выберите HTML-файл в UTF-8 размером до 512 КиБ.",
              )
            : t(
                "Choose a UTF-8 text file up to 512 KiB.",
                "Выберите текстовый UTF-8 файл размером до 512 КиБ.",
              ),
        );
    }
  }
  const findRows = menuQuery.trim()
    ? [
        draft,
        ...session.turns.flatMap((turn) => [turn.request.message, turn.answer]),
        file?.text ?? "",
        htmlFile?.text ?? "",
      ]
        .flatMap((text, source) => {
          const q = menuQuery.trim().toLocaleLowerCase(),
            lower = text.toLocaleLowerCase(),
            out: { source: number; excerpt: string; at: number }[] = [];
          for (
            let i = lower.indexOf(q);
            i >= 0 && out.length < 30;
            i = lower.indexOf(q, i + q.length)
          )
            out.push({
              source,
              at: i,
              excerpt: text.slice(
                Math.max(0, i - 36),
                Math.min(text.length, i + q.length + 60),
              ),
            });
          return out;
        })
        .slice(0, 100)
    : [];
  const movable =
    panel === "browser" && htmlFile
      ? { view: "html" as const, preview: htmlFile }
      : file
        ? { view: "file" as const, preview: file }
        : htmlFile
          ? { view: "html" as const, preview: htmlFile }
          : null;
  async function moveSelectedPreview() {
    if (!movable || moveLock.current || !commandEnabled("move")) return;
    const target = movable;
    const start = fileSerial.current;
    moveLock.current = true;
    setMoveBusy(true);
    try {
      const moved = await moveMenuPreview({
        view: target.view,
        ...target.preview,
      });
      if (!moved || start !== fileSerial.current) return;
      if (target.view === "file") {
        setFile((latest) => (latest === target.preview ? null : latest));
        open((active) => (active === "local-file" ? "" : active));
      } else {
        setHtmlFile((latest) => (latest === target.preview ? null : latest));
      }
      setNotice(
        t(
          "Local preview moved to the Code window.",
          "Локальный просмотр перенесён в окно Code.",
        ),
      );
    } catch (error) {
      if (start === fileSerial.current) {
        const kind = desktopMenuError(error);
        const reason =
          kind === "foreground"
            ? t(
                "Activate the main Genyxo Desktop window and try again.",
                "Сделайте главное окно Genyxo Desktop активным и попробуйте снова.",
              )
            : kind === "conflict"
              ? t(
                  "Close the existing Code window and try again.",
                  "Закройте открытое окно Code и попробуйте снова.",
                )
              : kind === "busy"
                ? t(
                    "Finish the other desktop action and try again.",
                    "Завершите другое действие Desktop и попробуйте снова.",
                  )
                : kind === "preview"
                  ? t(
                      "This local file preview could not be transferred.",
                      "Этот локальный предпросмотр не удалось перенести.",
                    )
                  : kind === "timeout"
                    ? t(
                        "The Code window did not confirm it opened the preview.",
                        "Окно Code не подтвердило открытие предпросмотра.",
                      )
                    : kind === "confirmation"
                      ? t(
                          "Windows could not open the confirmation dialog.",
                          "Windows не смогла открыть диалог подтверждения.",
                        )
                      : kind === "host"
                        ? t(
                            "Preview transfer is unavailable in this window or installation.",
                            "Перенос предпросмотра недоступен в этом окне или сборке.",
                          )
                        : t(
                            "Could not move the preview.",
                            "Не удалось перенести предпросмотр.",
                          );
        issue(
          reason +
            " " +
            t(
              "The preview is still here.",
              "Предпросмотр остался в этом окне.",
            ),
        );
      }
    } finally {
      moveLock.current = false;
      setMoveBusy(false);
    }
  }
  function commandEnabled(id: Command): boolean {
    switch (id) {
      case "new-chat":
        return !session.active && !localCode;
      case "move":
        return (
          !localCode &&
          isDesktopMenuHost() &&
          !!movable &&
          !moveBusy &&
          !session.active
        );
      case "prev-chat":
        return !localCode && !session.active && chatBook.index > 0;
      case "next-chat":
        return (
          !localCode &&
          !session.active &&
          chatBook.index < chatBook.slots.length - 1
        );
      case "open-folder":
        return (
          isDesktopMenuHost() &&
          (version?.platform === "windows" ||
            (localCode && /Windows/i.test(navigator.userAgent)))
        );
      case "terminal":
      case "new-code":
      case "fullscreen":
      case "main":
        return isDesktopMenuHost();
      case "exit":
        return !localCode && isDesktopMenuHost() && !session.active;
      case "close-window":
        return isDesktopMenuHost() && !session.active;
      case "genyxo":
        return !localCode;
      case "undo":
        return !isCode && history.current.undo.length > 0;
      case "redo":
        return !isCode && history.current.redo.length > 0;
      case "copy":
      case "cut":
        return !isCode && selection && !!navigator.clipboard?.writeText;
      case "paste":
        return !isCode && !!navigator.clipboard?.readText;
      case "delete":
      case "select-all":
        return !isCode && !!draft;
      case "back":
        return route.current.index > 0;
      case "forward":
        return route.current.index < route.current.pages.length - 1;
      case "side-chat":
        return !localCode;
      case "search":
      case "new-project":
      case "find-files":
      case "browser":
      case "split":
      case "caret":
        return true;
      case "find-next":
      case "find-prev":
        return findRows.length > 0;
      case "close-pane":
        return !!panel;
      case "zoom-in":
        return prefs.appearance.zoom !== "200";
      case "zoom-out":
        return prefs.appearance.zoom !== "90";
      case "reload":
        return !session.active;
      case "settings":
      case "palette":
      case "code":
      case "changes":
      case "files":
      case "sidebar":
      case "zoom-reset":
      case "find":
      case "help":
      case "shortcuts":
      case "release-notes":
      case "troubleshoot":
      case "about":
      case "support":
      case "feedback":
      case "policy":
      case "privacy":
      case "terms":
      case "update":
      case "open-file":
        return true;
      default:
        return false;
    }
  }
  function commandHint(id: Command, enabled: boolean) {
    if (id === "browser")
      return t(
        "Preview a local HTML file offline",
        "Просмотр локального HTML-файла без интернета",
      );
    if (id === "terminal")
      return enabled
        ? t(
            "Open Windows Command Prompt for manual use",
            "Открыть командную строку Windows для ручного ввода",
          )
        : t(
            "Available in the installed Windows app",
            "Доступно в установленном приложении Windows",
          );
    if (enabled) return undefined;
    if (id === "prev-chat" || id === "next-chat")
      return t(
        session.active
          ? "Wait for the active reply first"
          : "No conversation in this direction in this window",
        session.active
          ? "Дождитесь текущего ответа"
          : "В этом окне больше нет чатов в этом направлении",
      );
    if (id === "move")
      return t(
        "Available in Windows for an open local preview, not an Account chat",
        "В Windows переносится открытый локальный просмотр, а не чат аккаунта",
      );
    if (id === "update")
      return t(
        "This build has no release update channel",
        "К этой сборке не подключён канал обновлений",
      );
    if (["support", "feedback", "policy", "privacy", "terms"].includes(id))
      return t(
        "No verified Desktop destination is configured",
        "Подтверждённый адрес для Desktop не настроен",
      );
    return t("Not available in this context", "Недоступно в этом контексте");
  }
  function commandChecked(id: Command): boolean | undefined {
    if (id === "main") return !localCode;
    if (id === "sidebar") return mobile ? drawer : !railClosed;
    if (id === "files") return panel === "files";
    if (id === "browser") return panel === "browser";
    if (id === "split") return split;
    if (id === "side-chat") return split && !isCode;
    if (id === "caret") return caret;
    if (id === "genyxo") return !isCode;
    if (id === "code") return isCode;
    return undefined;
  }
  function undoRedo(redo: boolean) {
    const h = history.current,
      src = redo ? h.redo : h.undo,
      dest = redo ? h.undo : h.redo;
    const entry = src.pop();
    if (entry === undefined) return;
    dest.push(lastDraft.current);
    lastDraft.current = entry;
    setDraft(entry);
    requestAnimationFrame(() => {
      prompt.current?.focus();
      prompt.current?.setSelectionRange(entry.length, entry.length);
    });
  }
  async function editSelection(
    id: "copy" | "cut" | "paste" | "delete" | "select-all",
  ) {
    const field = prompt.current;
    if (!field || isCode) return;
    const initial = field.value,
      start = field.selectionStart,
      end = field.selectionEnd;
    field.focus({ preventScroll: true });
    if (id === "select-all") {
      field.select();
      setSelection(!!initial);
      return;
    }
    try {
      if (id === "copy" || id === "cut") {
        if (start === end) return;
        await navigator.clipboard.writeText(initial.slice(start, end));
        if (id === "copy") return;
      }
      const clip = id === "paste" ? await navigator.clipboard.readText() : "";
      if (
        !field.isConnected ||
        lastDraft.current !== initial ||
        document.activeElement !== field
      )
        return;
      const right =
        id === "delete" && start === end
          ? start + (initial.codePointAt(start)! > 65535 ? 2 : 1)
          : end;
      const next = initial.slice(0, start) + clip + initial.slice(right);
      if (new TextEncoder().encode(next).length > PROMPT_MAX) {
        issue(
          t(
            "The edited text is too long for this draft.",
            "Изменённый текст превышает лимит черновика.",
          ),
        );
        return;
      }
      editDraft(next);
      setSelection(false);
      requestAnimationFrame(() =>
        field.setSelectionRange(start + clip.length, start + clip.length),
      );
    } catch {
      issue(
        t(
          "The clipboard is unavailable. Use the keyboard shortcut in the message field.",
          "Буфер обмена недоступен. Используйте сочетание клавиш в поле сообщения.",
        ),
      );
    }
  }
  function finishWindow(id: "exit" | "close-window" | "reload") {
    if (session.active) return;
    if (id === "reload") {
      window.location.reload();
      return;
    }
    void desktopMenuWindow("close-window").catch(() =>
      issue(
        t(
          "Could not close this window. Close any separate Code window first.",
          "Не удалось закрыть окно. Сначала закройте отдельное окно Code.",
        ),
      ),
    );
  }
  function executeCommand(id: Command) {
    if (!commandEnabled(id)) return;
    if (surface === "palette") {
      open("");
      settingsTrigger.current?.focus({ preventScroll: true });
    }
    switch (id) {
      case "new-chat":
        newChat();
        return;
      case "new-code":
      case "main":
      case "fullscreen":
        void desktopMenuWindow(
          id === "new-code"
            ? "new-code-window"
            : id === "main"
              ? "main-window"
              : "full-screen",
        ).catch(() => issue(blocked));
        return;
      case "move":
        void moveSelectedPreview();
        return;
      case "prev-chat":
      case "next-chat":
        loadLocalChat(
          adjacentChat(chatBook, chatScene, id === "prev-chat" ? -1 : 1),
        );
        return;
      case "terminal":
        void openManualTerminal().catch(() => issue(blocked));
        return;
      case "open-file":
        fileInput.current?.click();
        return;
      case "open-folder": {
        const token = ++fileSerial.current;
        void pickMenuFolder()
          .then((next) => {
            if (token === fileSerial.current && next) {
              setFolder(next);
              show("local-folder");
            }
          })
          .catch(() => {
            if (token === fileSerial.current) issue(blocked);
          });
        return;
      }
      case "exit":
      case "close-window":
      case "reload":
        if (
          draft ||
          session.turns.length ||
          otherChatsDirty ||
          file ||
          folder ||
          htmlFile
        ) {
          setPending(id);
          show("menu-confirm");
        } else finishWindow(id);
        return;
      case "undo":
      case "redo":
        undoRedo(id === "redo");
        return;
      case "cut":
      case "copy":
      case "paste":
      case "delete":
      case "select-all":
        void editSelection(id);
        return;
      case "code":
      case "genyxo":
        goMode(id);
        return;
      case "back":
      case "forward": {
        const h = route.current;
        h.index += id === "back" ? -1 : 1;
        goMode(h.pages[h.index], true);
        return;
      }
      case "sidebar":
        toggleRail();
        return;
      case "changes":
        show("patch");
        return;
      case "files":
      case "browser":
        if (panel === id) {
          setSplit(false);
          setPanel("");
        } else setPanel(id);
        return;
      case "side-chat":
        if (split && !isCode) {
          setSplit(false);
          setPanel("");
          requestAnimationFrame(() => prompt.current?.focus());
        } else {
          goMode("genyxo", false, true);
          setPanel((prev) => prev || "files");
          setSplit(true);
          requestAnimationFrame(() => prompt.current?.focus());
        }
        return;
      case "split":
        if (!split) setPanel((prev) => prev || "files");
        else setPanel("");
        setSplit(!split);
        return;
      case "caret":
        setCaret(!caret);
        return;
      case "close-pane":
        setPanel("");
        setSplit(false);
        return;
      case "zoom-reset":
      case "zoom-in":
      case "zoom-out": {
        const idx = zooms.indexOf(prefs.appearance.zoom);
        const zoom =
          id === "zoom-reset"
            ? "100"
            : zooms[idx + (id === "zoom-in" ? 1 : -1)];
        if (zoom)
          preferences({ ...prefs, appearance: { ...prefs.appearance, zoom } });
        return;
      }
      case "find-next":
      case "find-prev":
        setMatchIndex(
          (n) =>
            (n + (id === "find-next" ? 1 : -1) + findRows.length) %
            findRows.length,
        );
        show("find");
        return;
      case "new-project":
      case "find-files":
      case "settings":
      case "find":
      case "search":
      case "palette":
      case "help":
      case "about":
      case "shortcuts":
      case "release-notes":
      case "troubleshoot":
      case "support":
      case "feedback":
      case "policy":
      case "privacy":
      case "terms":
      case "update":
        show(id);
        return;
    }
  }
  const shortcut = useRef<(event: KeyboardEvent) => void>(() => {});
  shortcut.current = (e) => {
    if (e.isComposing || e.defaultPrevented) return;
    const hostReload =
      e.key === "F5" ||
      ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === "KeyR");
    const hostClose =
      (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyW";
    if (hostReload || hostClose) {
      e.preventDefault();
      if (
        !e.repeat &&
        !appMenu &&
        !document.querySelector("dialog[open]") &&
        commandEnabled(hostClose ? "close-window" : "reload")
      )
        executeCommand(hostClose ? "close-window" : "reload");
      return;
    }
    if (e.repeat || appMenu || document.querySelector("dialog[open]")) return;
    const key = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey;
    let id: Command | undefined;
    if (!mod && !e.altKey) {
      if (key === "escape" && panel) id = "close-pane";
      if (key === "f11") id = "fullscreen";
      if (key === "f1") id = "help";
      if (key === "f5") id = "reload";
      if (key === "f3") id = e.shiftKey ? "find-prev" : "find-next";
    }
    if (e.altKey && !mod && !e.shiftKey) {
      if (key === "arrowleft") id = "back";
      if (key === "arrowright") id = "forward";
    }
    if (mod && e.altKey && e.shiftKey) {
      if (e.code === "KeyN") id = "new-code";
      if (e.code === "KeyO") id = "open-file";
    }
    if (mod && !e.altKey && e.shiftKey) {
      if (e.code === "KeyO") id = "open-folder";
      if (e.code === "KeyD") id = "changes";
      if (e.code === "KeyB") id = "browser";
      if (e.code === "KeyF") id = "files";
      if (e.code === "KeyK") id = "search";
      if (e.code === "BracketLeft") id = "prev-chat";
      if (e.code === "BracketRight") id = "next-chat";
    }
    if (mod && !e.altKey && !e.shiftKey) {
      const map: Partial<Record<string, Command>> = {
        Comma: "settings",
        KeyN: "new-chat",
        KeyK: "palette",
        KeyB: "sidebar",
        KeyF: "find",
        Slash: "shortcuts",
        Digit0: "zoom-reset",
        Minus: "zoom-out",
        Equal: "zoom-in",
        Backslash: "close-pane",
        KeyW: "close-window",
        Backquote: "terminal",
        Semicolon: "side-chat",
      };
      id = map[e.code] ?? id;
      if (document.activeElement === prompt.current && !isCode) {
        if (e.code === "KeyZ") id = "undo";
        if (e.code === "KeyY") id = "redo";
      }
    }
    if (mod && !e.altKey && e.key === "+") id = "zoom-in";
    if (id && commandEnabled(id)) {
      e.preventDefault();
      executeCommand(id);
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => shortcut.current(e);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!mobile) showDrawer(false);
  }, [mobile]);
  useEffect(() => {
    if (!hasThread) return;
    workspace.current?.scrollTo({
      top: workspace.current.scrollHeight,
      behavior: "instant",
    });
  }, [hasThread, session.turns.length]);
  const unavailable = t(
    "Unavailable on this device",
    "Недоступно на этом устройстве",
  );
  const disabledAction = (icon: IconName, label: string) => (
    <button
      type="button"
      className="native-action"
      disabled
      title={unavailable}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
  function toggleRail() {
    if (mobile) {
      showDrawer(!drawer);
      return;
    }
    setRailClosed(!railClosed);
    requestAnimationFrame(() =>
      railClosed
        ? collapseRail.current?.focus()
        : drawerTrigger.current?.focus(),
    );
  }
  const menuButton = (
    <button
      type="button"
      className="iconbtn"
      ref={settingsTrigger}
      aria-label={t("Application menu", "Меню приложения")}
      title={t("Application menu", "Меню приложения")}
      aria-haspopup="menu"
      aria-expanded={appMenu}
      onClick={() => setAppMenu(!appMenu)}
    >
      <Icon name="menu" />
    </button>
  );
  const sidebar = (
    <div className="native-sidebar-body">
      <div className="native-sidebar-bar">
        {!(mobile && drawer) && menuButton}
        <button
          type="button"
          className="iconbtn"
          ref={collapseRail}
          aria-label={t("Collapse sidebar", "Свернуть боковую панель")}
          onClick={toggleRail}
        >
          <Icon name="rail" />
        </button>
        <IconButton
          icon="back"
          label={t("Back", "Назад")}
          disabled={!commandEnabled("back")}
          onClick={() => executeCommand("back")}
        />
        <IconButton
          icon="forward"
          label={t("Forward", "Вперёд")}
          disabled={!commandEnabled("forward")}
          onClick={() => executeCommand("forward")}
        />
        <div className="grow" />
        <IconButton
          icon="search"
          label={t("Search", "Поиск")}
          onClick={() => show("search")}
        />
      </div>
      <div
        className="native-modes"
        role="group"
        aria-label={t("Mode", "Режим")}
      >
        <button
          type="button"
          aria-pressed={!isCode}
          disabled={localCode}
          onClick={() => goMode("genyxo")}
        >
          <img src={brand} alt="" />
          Genyxo
        </button>
        <button
          type="button"
          aria-pressed={isCode}
          onClick={() => goMode("code")}
        >
          <Icon name="code" />
          Code
        </button>
      </div>
      <div className="native-sidebar-scroll">
        <nav aria-label={t("Workspace", "Рабочее пространство")}>
          <Action
            icon="new"
            onClick={isCode ? () => show("patch") : newChat}
            disabled={!isCode && !!session.active}
          >
            {isCode
              ? t("Review patch", "Проверить патч")
              : t("New chat", "Новый чат")}
          </Action>
          <Action icon="folder" onClick={() => show("projects")}>
            {t("Projects", "Проекты")}
          </Action>
          {disabledAction("clock", t("Scheduled", "Запланированное"))}
          {disabledAction("spark", t("Agent manager", "Менеджер агентов"))}
          {disabledAction("book", t("Library", "Библиотека"))}
          {disabledAction("plug", t("Plugins", "Плагины"))}
          <button
            type="button"
            className="native-action"
            aria-label={t("Local tools", "Локальные инструменты")}
            onClick={() => show("tools")}
          >
            <Icon name="more" />
            <span>{t("More", "Ещё")}</span>
          </button>
        </nav>
        {supportedHistory && !isCode && (
          <ReadHistory session={session} t={t} onRead={readRecent} />
        )}
      </div>
      <button
        type="button"
        className="native-account-footer"
        ref={accountTrigger}
        aria-label={t("Account", "Аккаунт")}
        onClick={() => show("settings")}
      >
        <span className="native-avatar">
          <Icon name="account" />
        </span>
        <span>
          {t("Account", "Аккаунт")}
          <small>
            {session.account.state === "signed-in"
              ? t("Signed in", "Вход выполнен")
              : session.account.state === "unavailable" &&
                  session.connected !== null
                ? t("Native sign-in unavailable", "Нативный вход недоступен")
                : session.account.state === "awaiting-browser"
                  ? t("Awaiting approval", "Ожидаем подтверждения")
                  : t("Not signed in", "Вход не выполнен")}
          </small>
        </span>
        <Icon name="more" />
      </button>
    </div>
  );
  const titles: Record<Exclude<Surface, "">, string> = {
    "account-transcript": t("Saved conversation", "Сохранённый диалог"),
    palette: t("Command Palette", "Палитра команд"),
    "local-file": t("File preview", "Просмотр файла"),
    "local-folder": t("Local folder", "Локальная папка"),
    find: t("Find in this workspace", "Найти в этом окне"),
    help: t("Genyxo Help", "Справка Genyxo"),
    shortcuts: t("Keyboard Shortcuts", "Сочетания клавиш"),
    "release-notes": t("Changelog", "История изменений"),
    troubleshoot: t("Local diagnostics", "Локальная диагностика"),
    about: t("About Genyxo", "О Genyxo"),
    "menu-confirm": t("Unsaved work", "Несохранённая работа"),
    "menu-error": t("Action unavailable", "Действие недоступно"),
    "new-project": t("New local project", "Новый локальный проект"),
    projects: t("Local projects", "Локальные проекты"),
    "find-files": t("Find in local files", "Найти в локальных файлах"),
    support: t("Support draft", "Черновик обращения"),
    feedback: t("Feedback draft", "Черновик отзыва"),
    policy: t("Usage Policy", "Правила использования"),
    privacy: t("Privacy Policy", "Конфиденциальность"),
    terms: t("Terms of Service", "Условия использования"),
    update: t("Update status", "Состояние обновлений"),
    settings: t("Settings", "Настройки"),
    search: supportedHistory
      ? t("Search recent chats", "Искать недавние чаты")
      : t("Search this window", "Искать в этом окне"),
    tools: t("Local tools", "Локальные инструменты"),
    orders: t("Analyze orders CSV", "Анализ CSV с заказами"),
    patch: t("Review patch offline", "Проверить патч локально"),
    discard: t("Start a new chat?", "Начать новый чат?"),
  };
  return (
    <div className={"native-shell" + (railClosed ? " rail-closed" : "")}>
      {!localCode && <WorkspaceBreakReminder t={t} />}
      {!mobile && !railClosed && (
        <aside
          className="native-sidebar"
          aria-label={t("Sidebar", "Боковая панель")}
        >
          {sidebar}
        </aside>
      )}
      {mobile && drawer && (
        <Modal
          appearance="edge-drawer"
          title={t("Navigation", "Навигация")}
          close={() => showDrawer(false)}
          closeLabel={closeLabel}
        >
          {sidebar}
        </Modal>
      )}
      <main
        aria-label={isCode ? "Code" : t("Chat", "Чат")}
        className="native-main"
      >
        <header className="native-top">
          {(mobile || railClosed) && (
            <>
              <button
                className="iconbtn"
                type="button"
                ref={drawerTrigger}
                aria-label={t("Toggle navigation", "Навигация")}
                aria-expanded={mobile ? drawer : !railClosed}
                onClick={toggleRail}
              >
                <Icon name="rail" />
              </button>
              {menuButton}
            </>
          )}
          <div className="native-heading">
            {!isCode && session.account.canReadCatalog ? (
              <AnchoredPicker
                title={t("Models", "Модели")}
                label={session.model?.label ?? t("Models", "Модели")}
              >
                {({ close: closePicker }) => (
                  <ReadModels
                    session={session}
                    t={t}
                    onPick={(id) => {
                      session.choose(id);
                      closePicker();
                    }}
                  />
                )}
              </AnchoredPicker>
            ) : (
              <button
                type="button"
                className="native-model-na"
                disabled
                title={unavailable}
              >
                {isCode ? <Icon name="code" /> : <img src={brand} alt="" />}
                <span>{isCode ? "Code" : t("Models", "Модели")}</span>
                <Icon name="down" />
              </button>
            )}
          </div>
          <div className="grow" />
          <div className="native-heading-actions">
            <IconButton
              icon="activity"
              label={t("Activity panel", "Панель активности")}
              pressed={panel === "activity"}
              onClick={() => setPanel(panel === "activity" ? "" : "activity")}
            />
            <IconButton
              icon="files"
              label={t("Files panel", "Панель файлов")}
              pressed={panel === "files"}
              onClick={() => setPanel(panel === "files" ? "" : "files")}
            />
          </div>
        </header>
        <div
          className={
            "native-space" +
            (panel ? " has-panel" : "") +
            (panel && split ? " native-split" : "")
          }
        >
          <div
            className={"native-work" + (hasThread ? " has-thread" : "")}
            ref={workspace}
          >
            <div className="native-column">
              {!isCode && chatBook.slots.length > 1 && (
                <div
                  className="native-local-chat-nav"
                  aria-label={t(
                    "Conversations in this window",
                    "Чаты в этом окне",
                  )}
                >
                  <IconButton
                    icon="back"
                    label={t("Previous local chat", "Предыдущий локальный чат")}
                    disabled={!commandEnabled("prev-chat")}
                    onClick={() => executeCommand("prev-chat")}
                  />
                  <span aria-live="polite">
                    {t("This window", "Это окно")} · {chatBook.index + 1}/
                    {chatBook.slots.length}
                  </span>
                  <IconButton
                    icon="forward"
                    label={t("Next local chat", "Следующий локальный чат")}
                    disabled={!commandEnabled("next-chat")}
                    onClick={() => executeCommand("next-chat")}
                  />
                </div>
              )}
              {!hasThread ? (
                <section className="native-welcome">
                  <div className="native-prototype-orb">
                    <img className="native-orb-asset" src={orb} alt="" />
                    <img className="native-orb-brand" src={brand} alt="" />
                  </div>
                  <h1>
                    {isCode ? (
                      <>
                        {t("What are we ", "Что будем ")}
                        <span>{t("building?", "создавать?")}</span>
                      </>
                    ) : (
                      <>
                        {t("What can we ", "Что мы можем ")}
                        <span>{t("create together?", "создать вместе?")}</span>
                      </>
                    )}
                  </h1>
                  <p className="native-subtitle">
                    {isCode
                      ? t(
                          "Compare changes locally or choose a starting point.",
                          "Сравните правки локально или выберите инструмент.",
                        )
                      : t(
                          "Ask anything or pick a starting point.",
                          "Задайте вопрос или выберите, с чего начать.",
                        )}
                  </p>
                </section>
              ) : (
                <section
                  className="native-thread"
                  aria-label={t("Conversation", "Переписка")}
                >
                  <h1 className="sr">{t("Conversation", "Переписка")}</h1>
                  {session.turns.map((turn, i) => (
                    <Transcript
                      key={turn.request.clientRequestId}
                      t={t}
                      turn={turn}
                      last={i === session.turns.length - 1}
                      caret={caret}
                    />
                  ))}
                </section>
              )}
              <div className="native-dock">
                <form
                  className="native-composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    send();
                  }}
                >
                  <label className="sr" htmlFor="native-prompt">
                    {t("Message", "Сообщение")}
                  </label>
                  <textarea
                    id="native-prompt"
                    data-testid="native-prompt"
                    ref={prompt}
                    rows={1}
                    spellCheck={!isCode}
                    readOnly={isCode}
                    maxLength={PROMPT_MAX * 2}
                    value={isCode ? "" : draft}
                    aria-describedby="native-composer-status"
                    placeholder={
                      isCode
                        ? t(
                            "Open patch review to compare changes",
                            "Откройте проверку патча для сравнения правок",
                          )
                        : t("Message Genyxo...", "Сообщение для Genyxo…")
                    }
                    onSelect={(e) =>
                      setSelection(
                        e.currentTarget.selectionStart !==
                          e.currentTarget.selectionEnd,
                      )
                    }
                    onChange={(e) => editDraft(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (
                        isSendShortcut(e.nativeEvent, prefs.sendKey) &&
                        !e.repeat &&
                        canSend
                      ) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  <div className="native-composer-actions">
                    <IconButton
                      icon="plus"
                      label={t("Add files and tools", "Файлы и инструменты")}
                      onClick={() => show("tools")}
                    />
                    <button
                      type="button"
                      className="iconbtn native-command"
                      onClick={() => show("palette")}
                      aria-label={t("Commands", "Команды")}
                    >
                      /
                    </button>
                    <div className="grow" />
                    <IconButton
                      icon="mic"
                      label={t("Dictate", "Диктовать")}
                      disabled
                    />
                    {session.active && session.stopSupported && !isCode ? (
                      <button
                        className="native-secondary"
                        type="button"
                        disabled={session.active.state === "stopping"}
                        onClick={session.stop}
                      >
                        {t("Stop", "Остановить")}
                      </button>
                    ) : (
                      <button
                        className="native-send"
                        type="submit"
                        disabled={!canSend}
                        aria-label={t("Send", "Отправить")}
                        title={t("Send", "Отправить")}
                      >
                        {draft || isCode ? (
                          <Icon name="send" />
                        ) : (
                          <svg
                            className="icon native-wave"
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                          >
                            <path d="M3 10v4m6-9v14m6-12v10m6-6v2" />
                          </svg>
                        )}
                      </button>
                    )}
                  </div>
                </form>
                <div className="native-dock-tools">
                  <button type="button" onClick={() => show("projects")}>
                    <Icon name="folder" />
                    {t("Local projects", "Локальные проекты")}
                    <Icon name="down" />
                  </button>
                  <div className="grow" />
                  <button type="button" disabled title={unavailable}>
                    {t("Balanced", "Сбалансировано")}
                    <Icon name="down" />
                  </button>
                  <button type="button" disabled title={unavailable}>
                    <Icon name="shield" />
                    {t("Default permissions", "Стандартные права")}
                    <Icon name="down" />
                  </button>
                </div>
                <p
                  id="native-composer-status"
                  className="native-composer-status muted"
                >
                  {isCode
                    ? t(
                        "Local patch review only. Repository access and code execution are unavailable.",
                        "Доступна проверка патча. Доступ к репозиторию и запуск кода недоступны.",
                      )
                    : status}
                </p>
                {session.stopError && !isCode && (
                  <p role="alert">
                    {t(
                      "Couldn’t request a stop. The response may still be running.",
                      "Не удалось запросить остановку. Ответ ещё может формироваться.",
                    )}
                  </p>
                )}
                {notice && (
                  <p role="status" className="muted">
                    {notice}
                  </p>
                )}
              </div>
              {!hasThread && (
                <PrototypeArtifacts t={t} code={isCode} show={show} />
              )}
            </div>
          </div>
          {panel && (
            <aside
              className="native-session-panel"
              aria-label={
                panel === "activity"
                  ? t("Activity panel", "Панель активности")
                  : panel === "browser"
                    ? t("Offline browser", "Локальный браузер")
                    : t("Files panel", "Панель файлов")
              }
            >
              <div className="native-panel-head">
                <h2>
                  {panel === "activity"
                    ? t("Activity", "Активность")
                    : panel === "browser"
                      ? t("Offline browser", "Локальный браузер")
                      : t("Files", "Файлы")}
                </h2>
                <IconButton
                  icon="close"
                  label={closeLabel}
                  onClick={() => executeCommand("close-pane")}
                />
              </div>
              {panel === "activity" ? (
                <p className="muted">
                  {session.active
                    ? t(
                        "A native response is in progress.",
                        "Формируется нативный ответ.",
                      )
                    : session.turns.length
                      ? t(
                          "No active requests in this window.",
                          "В этом окне нет активных запросов.",
                        )
                      : t(
                          "No requests have been sent from this window.",
                          "Из этого окна ещё не отправлялись запросы.",
                        )}
                </p>
              ) : panel === "browser" ? (
                <LocalBrowser
                  t={t}
                  file={htmlFile}
                  pick={() => htmlInput.current?.click()}
                />
              ) : (
                <>
                  <p className="muted">
                    {t(
                      "No session files are connected. Local tools do not upload files.",
                      "Файлы сеанса не подключены. Локальные инструменты не загружают файлы.",
                    )}
                  </p>
                  <Action icon="folder" onClick={() => show("projects")}>
                    {titles.projects}
                  </Action>
                  <Action icon="file" onClick={() => show("find-files")}>
                    {titles["find-files"]}
                  </Action>
                  {file && (
                    <Action icon="file" onClick={() => show("local-file")}>
                      {file.name}
                    </Action>
                  )}
                  {folder && (
                    <Action icon="folder" onClick={() => show("local-folder")}>
                      {folder.name}
                    </Action>
                  )}
                  <Action icon="file" onClick={() => show("orders")}>
                    {titles.orders}
                  </Action>
                  <Action icon="code" onClick={() => show("patch")}>
                    {titles.patch}
                  </Action>
                </>
              )}
            </aside>
          )}
        </div>
      </main>
      <input
        type="file"
        className="native-menu-file-input"
        aria-hidden="true"
        tabIndex={-1}
        ref={fileInput}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void openSelectedFile(f);
        }}
      />
      <input
        type="file"
        accept=".htm,.html,text/html"
        className="native-menu-file-input"
        aria-hidden="true"
        tabIndex={-1}
        ref={htmlInput}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void openSelectedFile(f, true);
        }}
      />
      {appMenu && (
        <ApplicationMenu
          t={t}
          anchor={settingsTrigger}
          enabled={commandEnabled}
          checked={commandChecked}
          hint={commandHint}
          execute={executeCommand}
          dismiss={dismissMenu}
        />
      )}
      {surface === "settings" && (
        <NativePrototypeSettings
          t={t}
          close={close}
          closeLabel={closeLabel}
          account={
            <>
              <AccountState session={session} t={t} />
              {session.account.state === "signed-in" && !localCode && (
                <ProfileCard t={t} />
              )}
            </>
          }
          billing={
            <UsagePanel
              key="billing"
              t={t}
              signedIn={!localCode && session.account.state === "signed-in"}
              balanceOnly
            />
          }
          usage={
            <UsagePanel
              key="usage"
              t={t}
              signedIn={!localCode && session.account.state === "signed-in"}
            />
          }
          capabilities={
            <DesktopCapabilities
              t={t}
              account={session.account}
              connected={session.connected}
              localCode={localCode}
              openProjects={() => show("projects")}
              compare={() => show("patch")}
            />
          }
          codeSettings={
            <DeviceTypography
              code
              appearance={prefs.appearance}
              t={t}
              change={(key, value) =>
                preferences({
                  ...prefs,
                  appearance: { ...prefs.appearance, [key]: value },
                })
              }
            />
          }
          appearance={
            <DevicePreferences
              section="appearance"
              prefs={prefs}
              change={preferences}
              t={t}
              version={version}
            />
          }
          preferences={
            <DevicePreferences
              section="desktop"
              prefs={prefs}
              change={preferences}
              t={t}
              version={version}
            />
          }
        />
      )}
      {surface && surface !== "settings" && (
        <Modal
          key={surface}
          title={titles[surface]}
          close={close}
          closeLabel={closeLabel}
          large={
            surface === "orders" ||
            surface === "patch" ||
            surface === "new-project" ||
            surface === "projects" ||
            surface === "find-files"
          }
        >
          {surface === "palette" && (
            <MenuPalette
              t={t}
              enabled={commandEnabled}
              execute={executeCommand}
            />
          )}
          {(surface === "new-project" ||
            surface === "projects" ||
            surface === "find-files") && (
            <LocalProjects
              t={t}
              view={
                surface === "new-project"
                  ? "new"
                  : surface === "find-files"
                    ? "find"
                    : "projects"
              }
            />
          )}
          {surface === "local-file" && file && (
            <section>
              <h3>{file.name}</h3>
              <p className="muted">
                {t(
                  "Read-only local preview",
                  "Локальный просмотр без редактирования",
                )}
              </p>
              {caret ? (
                <SelectableText label={file.name} text={file.text} />
              ) : (
                <pre className="native-local-preview" tabIndex={0}>
                  {file.text || t("Empty file", "Пустой файл")}
                </pre>
              )}
              {file.shortened && (
                <p>
                  {t(
                    "Preview limited to 49,152 characters.",
                    "Предпросмотр ограничен 49 152 символами.",
                  )}
                </p>
              )}
            </section>
          )}
          {surface === "local-folder" && folder && (
            <section>
              <h3>{folder.name}</h3>
              <p>
                {t(
                  "Top-level names only. Files are not opened or uploaded.",
                  "Только имена на верхнем уровне. Файлы не открываются и не загружаются.",
                )}
              </p>
              {folder.entries.length ? (
                <ul>
                  {folder.entries.map((v, i) => (
                    <li key={i}>{v}</li>
                  ))}
                </ul>
              ) : (
                <p>{t("This folder is empty.", "В папке нет элементов.")}</p>
              )}
              {folder.truncated && (
                <p>{t("Showing a limited list.", "Показана часть списка.")}</p>
              )}
            </section>
          )}
          {surface === "find" && (
            <section
              onKeyDown={(e) => {
                if (e.key === "F3" && findRows.length) {
                  e.preventDefault();
                  setMatchIndex(
                    (matchIndex + (e.shiftKey ? -1 : 1) + findRows.length) %
                      findRows.length,
                  );
                }
              }}
            >
              <input
                type="search"
                data-initial
                value={menuQuery}
                aria-label={t("Find text", "Найти текст")}
                onChange={(e) => {
                  setMenuQuery(e.currentTarget.value);
                  setMatchIndex(0);
                }}
              />
              <p className="muted">
                {t(
                  "Search the draft, conversation and open files in this window.",
                  "Поиск по черновику, переписке и открытым файлам в этом окне.",
                )}
              </p>
              {menuQuery && (
                <div className="native-menu-find-results" role="status">
                  {findRows.length ? (
                    <>
                      <p>
                        {Math.min(matchIndex + 1, findRows.length)} /{" "}
                        {findRows.length}
                      </p>
                      <p>{findRows[matchIndex % findRows.length].excerpt}</p>
                    </>
                  ) : (
                    t("No matches.", "Совпадений нет.")
                  )}
                </div>
              )}
              <div className="native-button-row">
                <button
                  type="button"
                  disabled={!findRows.length}
                  onClick={() => executeCommand("find-prev")}
                >
                  {t("Previous", "Назад")}
                </button>
                <button
                  type="button"
                  disabled={!findRows.length}
                  onClick={() => executeCommand("find-next")}
                >
                  {t("Next", "Далее")}
                </button>
              </div>
            </section>
          )}
          {(surface === "shortcuts" ||
            surface === "release-notes" ||
            surface === "about" ||
            surface === "troubleshoot") && (
            <MenuInfo
              t={t}
              page={surface}
              version={version}
              account={session.account.state}
            />
          )}
          {(surface === "help" ||
            surface === "support" ||
            surface === "feedback" ||
            surface === "policy" ||
            surface === "privacy" ||
            surface === "terms" ||
            surface === "update") && (
            <ProductHelp
              t={t}
              mode={
                surface === "update"
                  ? "updates"
                  : surface === "policy"
                    ? "usage"
                    : surface
              }
              version={version}
            />
          )}
          {surface === "menu-error" && <p role="alert">{menuError}</p>}
          {surface === "menu-confirm" && (
            <>
              <p>
                {t(
                  "The conversations, drafts and file previews kept in this window will be lost. Continue?",
                  "Переписка, черновики и предпросмотры файлов в этом окне будут потеряны. Продолжить?",
                )}
              </p>
              <div className="native-button-row">
                <button data-initial onClick={close}>
                  {t("Keep window open", "Оставить окно")}
                </button>
                <button onClick={() => finishWindow(pending)}>
                  {pending === "reload"
                    ? t("Reload", "Обновить")
                    : t("Close window", "Закрыть окно")}
                </button>
              </div>
            </>
          )}
          {surface === "account-transcript" &&
            (session.account.state === "signed-in" &&
            supportedHistory &&
            session.history.phase === "ready" &&
            session.history.data.conversations.some(
              (row) => row.publicId === selectedRecent,
            ) ? (
              <AccountTranscript
                key={selectedRecent}
                publicId={selectedRecent}
                t={t}
              />
            ) : (
              <p role="status">
                {t(
                  "This conversation is unavailable.",
                  "Этот диалог недоступен.",
                )}
              </p>
            ))}
          {surface === "search" && (
            <section className="native-search-scopes">
              <div
                className="native-button-row"
                role="group"
                aria-label={t("Search scope", "Область поиска")}
              >
                <button
                  type="button"
                  aria-pressed={searchArea === "local" || !supportedHistory}
                  onClick={() => {
                    setSearchArea("local");
                    setMenuQuery(find);
                    setMatchIndex(0);
                  }}
                >
                  {t("This window", "Это окно")}
                </button>
                {supportedHistory && (
                  <button
                    type="button"
                    aria-pressed={searchArea === "recent"}
                    onClick={() => setSearchArea("recent")}
                  >
                    {t("Recent chats", "Недавние чаты")}
                  </button>
                )}
                <button type="button" onClick={() => show("find-files")}>
                  {titles["find-files"]}
                </button>
              </div>
              {searchArea === "recent" && supportedHistory ? (
                <>
                  <input
                    type="search"
                    data-initial
                    aria-label={t(
                      "Search recent chats",
                      "Искать недавние чаты",
                    )}
                    value={find}
                    onChange={(e) => setFind(e.currentTarget.value)}
                  />
                  <ReadHistory
                    session={session}
                    t={t}
                    filter={find}
                    onRead={readRecent}
                  />
                </>
              ) : (
                <>
                  <input
                    type="search"
                    data-initial
                    aria-label={t("Search this window", "Искать в этом окне")}
                    value={find}
                    onChange={(e) => {
                      setFind(e.currentTarget.value);
                      setMenuQuery(e.currentTarget.value);
                      setMatchIndex(0);
                    }}
                  />
                  <p className="muted">
                    {t(
                      "Searches the open conversation, draft and file previews without using your account.",
                      "Поиск по открытой переписке, черновику и предпросмотрам без обращения к аккаунту.",
                    )}
                  </p>
                  {find.trim() && (
                    <div
                      className="native-menu-find-results"
                      aria-live="polite"
                    >
                      <p>
                        {findRows.length
                          ? t("Matches:", "Совпадений:") + " " + findRows.length
                          : t("No matches.", "Совпадений нет.")}
                      </p>
                      {findRows.length > 0 && (
                        <ol>
                          {findRows.slice(0, 12).map((row) => (
                            <li key={row.source + "/" + row.at}>
                              {row.excerpt}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          )}
          {surface === "tools" && (
            <div className="native-tool-list">
              <p className="muted">
                {t(
                  "Your files and pasted text stay on this device.",
                  "Файлы и вставленный текст остаются на этом устройстве.",
                )}
              </p>
              <Action icon="file" onClick={() => open("orders")}>
                {titles.orders}
              </Action>
              <Action icon="code" onClick={() => open("patch")}>
                {titles.patch}
              </Action>
            </div>
          )}
          {surface === "orders" && <OfflineOrders t={t} />}
          {surface === "patch" && <OfflinePatch language={prefs.lang === "ru" ? "ru" : "en"} />}
          {surface === "discard" && (
            <>
              <p>
                {t(
                  newLimit
                    ? "This window already holds eight conversations. Starting another removes the oldest other local conversation."
                    : "Keep this draft in a separate local chat, or discard the draft and start fresh?",
                  newLimit
                    ? "В этом окне уже восемь чатов. При создании нового удалится самый старый из остальных локальных чатов."
                    : "Сохранить черновик в отдельном локальном чате или удалить его и начать заново?",
                )}
              </p>
              <div className="native-button-row">
                <button
                  data-initial
                  className="native-secondary"
                  onClick={close}
                >
                  {t("Keep draft", "Оставить черновик")}
                </button>
                <button
                  type="button"
                  className="native-primary"
                  onClick={() =>
                    loadLocalChat(appendChat(chatBook, chatScene, newLimit))
                  }
                >
                  {draft
                    ? t(
                        "Keep draft and start new",
                        "Сохранить черновик и начать новый чат",
                      )
                    : t(
                        "Remove oldest and start new",
                        "Удалить самый старый и начать новый чат",
                      )}
                </button>
                {draft && (
                  <button
                    type="button"
                    onClick={() => {
                      const cleared = { ...chatScene, draft: "" };
                      const result = appendChat(chatBook, cleared, newLimit);
                      if (result) loadLocalChat(result);
                      else {
                        history.current = { undo: [], redo: [] };
                        lastDraft.current = "";
                        setDraft("");
                        setSelection(false);
                        close();
                      }
                    }}
                  >
                    {t("Discard draft", "Удалить черновик")}
                  </button>
                )}
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
