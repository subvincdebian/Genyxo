import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import sprite from "../../../web/public/images/workspace-icons.svg";
import { canRetry, readFailure } from "./contracts";
import type { FilterGroup } from "./catalog-filters";
import { projectColors, projectIcons } from "./project-icons";
import { usePreferences } from "./preferences-context";
import { useSignal } from "./signals";
import { useKeptScroll } from "./use-kept";

const drawn = {
  computer:
    "M4 4h12a1.500 1.500 0 0 1 1.500 1.500v7A1.500 1.500 0 0 1 16 14H4a1.500 1.500 0 0 1-1.500-1.500v-7A1.500 1.500 0 0 1 4 4ZM7 17h6M10 14v3",
  cloud:
    "M6 15.500a3.500 3.500 0 0 1-.4-6.980 4.500 4.500 0 0 1 8.700-.9A4 4 0 0 1 14 15.500Z",
  server:
    "M4.500 3.500h11a1 1 0 0 1 1 1V8a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V4.500a1 1 0 0 1 1-1ZM4.500 11h11a1 1 0 0 1 1 1v3.500a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V12a1 1 0 0 1 1-1ZM6.500 6.250h.01M6.500 13.750h.01",
  bolt: "M11 2.800 5 11h4.500L9 17.200 15 9h-4.500Z",
  noFolder:
    "M3 3l14 14M7 4.500h.700l2 2H15A1.500 1.500 0 0 1 16.500 8v5.500M14 15.500H5A1.500 1.500 0 0 1 3.500 14V6",
  target:
    "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M13.200 10a3.200 3.200 0 1 1-6.400 0 3.200 3.200 0 0 1 6.400 0M10 10h.01",
  plan: "M4 5.500l1 1 1.800-2M4 10.500l1 1 1.800-2M4 15.500l1 1 1.800-2M10 5.500h6M10 10.500h6M10 15.500h6",
  brush:
    "M4 13.500c2-6 5-8.500 6-7.500s-2.500 5-1 6 3.500-3 4.700-2.300-.7 3 .4 3.800c.7.500 1.500 0 2.400-.8",
  shield:
    "M10 2.800 16 5v4.500c0 3.800-2.500 6.500-6 7.700-3.500-1.200-6-3.900-6-7.700V5ZM10 7v3.500M10 13h.01",
  sound:
    "M3.500 8v4h2.700L10 15.200V4.800L6.200 8ZM13 7.700a3.300 3.300 0 0 1 0 4.600M15.300 5.500a6.400 6.400 0 0 1 0 9",
  soundOff: "M3.500 8v4h2.700L10 15.200V4.800L6.200 8ZM13 8l4 4M17 8l-4 4",
  micOff:
    "M3.500 3.500l13 13M7.500 7.500v1.800a2.500 2.500 0 0 0 3.800 2.150M12.500 9V5.300a2.500 2.500 0 0 0-4.700-1.200M4.700 9.200a5.300 5.300 0 0 0 8.300 4.400M15.300 9.200a5.300 5.300 0 0 1-.5 2.200M10 14.500v2.700",
  voice: "M5 8.500v3M8.300 5.500v9M11.700 3.500v13M15 7.500v5",
  speed: "M4.600 14.800a7 7 0 1 1 10.800 0M10 11l3-3.500M10 11h.01",
  grip: "M7.500 5h.01M12.500 5h.01M7.500 10h.01M12.500 10h.01M7.500 15h.01M12.500 15h.01",
  changes:
    "M5 3.500h10A1.500 1.500 0 0 1 16.500 5v10a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 15V5A1.500 1.500 0 0 1 5 3.500ZM10 6v4.500M7.750 8.250h4.500M7.750 13.250h4.500",
  expand: "M11.500 4H16v4.500M16 4l-5 5M8.500 16H4v-4.500M4 16l5-5",
  shrink: "M16 8.500h-4.500V4M11.500 8.500 16 4M4 11.500h4.500V16M8.500 11.500 4 16",
  tree: "M4 5.500h.01M7.500 5.500H16M4 10h.01M7.500 10H16M4 14.500h.01M7.500 14.500H16",
  filter: "M3.500 6h13M6 10h8M8.500 14h3",
  unread:
    "M10 4H5.500A1.500 1.500 0 0 0 4 5.500v9A1.500 1.500 0 0 0 5.500 16h9a1.500 1.500 0 0 0 1.500-1.500V10M17 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  bell: "M10 3a4.500 4.500 0 0 0-4.500 4.500c0 4-1.500 5-1.500 6h12c0-1-1.500-2-1.500-6A4.500 4.500 0 0 0 10 3M8.300 16.200a1.800 1.800 0 0 0 3.400 0",
  menu: "M3.500 6h13M3.500 10h13M3.500 14h8.500",
  mic: "M10 2.8a2.5 2.5 0 0 0-2.5 2.5v4a2.5 2.5 0 0 0 5 0v-4A2.5 2.5 0 0 0 10 2.8M4.7 9.2a5.3 5.3 0 0 0 10.6 0M10 14.5v2.7",
  send: "M10 16V4.5M5 9.3l5-5 5 5",
  code: "m7 5.5-4.2 4.5L7 14.5m6-9 4.2 4.5-4.2 4.5",
  branch:
    "M6 6.5v7M6 6.5a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5m0 7a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5m8-5a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5m0 0c0 3-3.5 3-8 5",
  copy: "M7.5 7.5h8.3v8.3H7.5zM12.5 7.5V4.2H4.2v8.3h3.3",
  retry: "M15.8 10a5.8 5.8 0 1 1-1.7-4.1l1.7 1.7m0-3.6v3.6h-3.6",
  globe:
    "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M3 10h14M10 3c2.2 2 3 4.500 3 7s-.8 5-3 7c-2.200-2-3-4.500-3-7s.8-5 3-7",
  down: "m6 8 4 4 4-4",
  arrowDown: "M10 4v11.500M5 10.700l5 5 5-5",
  chat: "M4 4.500h12a1.500 1.500 0 0 1 1.500 1.500v7a1.500 1.500 0 0 1-1.500 1.500H9.500L6 17.500v-3H4A1.500 1.500 0 0 1 2.500 13V6A1.500 1.500 0 0 1 4 4.500Z",
  terminal: "m4 6 4 4-4 4m6 .5h6",
  lock: "M6.5 9V6.500a3.500 3.500 0 0 1 7 0V9M5.500 9h9A1.500 1.500 0 0 1 16 10.500v5a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 4 15.500v-5A1.500 1.500 0 0 1 5.500 9Z",
  undo: "M7.500 4.500 4 8l3.500 3.500M4 8h7.500a4 4 0 0 1 0 8H8",
  attach:
    "m15.800 9.300-6 6a3.700 3.700 0 0 1-5.200-5.200l6.300-6.300a2.500 2.500 0 0 1 3.500 3.500l-6.200 6.200a1.200 1.200 0 0 1-1.700-1.700l5.600-5.600",
} as const;
const symbols = {
  search: "magnifying-glass-lg",
  sidebar: "sidebar",
  compose: "square-and-pencil",
  folder: "folder",
  library: "books",
  plugin: "plugin",
  clock: "clock",
  plus: "plus-lg",
  more: "ellipsis-horizontal",
  pin: "pin",
  link: "link",
  grid: "square-grid-2x2",
  list: "list-bullet",
  archive: "archive",
  trash: "trash",
  pencil: "pencil",
  check: "checkmark-lg",
  close: "xmark-lg",
  settings: "gear",
  help: "questionmark-circle",
  forward: "arrow-right-lg",
  back: "arrow-left-lg",
  file: "document-text",
  image: "photo-on-square",
  video: "video",
  spark: "sparkles",
  external: "open-link",
  person: "person",
  info: "info-circle",
  heart: "heart",
  play: "play",
  right: "chevron-right-md",
} as const;
export type IconName = keyof typeof drawn | keyof typeof symbols;

export function Icon({ name }: { name: IconName }) {
  return name in drawn ? (
    <svg className="gx-icon is-drawn" viewBox="0 0 20 20" aria-hidden="true">
      <path d={drawn[name as keyof typeof drawn]} />
    </svg>
  ) : (
    <svg className="gx-icon" viewBox="0 0 20 20" aria-hidden="true">
      <use
        href={`${sprite}#${symbols[name as keyof typeof symbols]}-light-20`}
      />
    </svg>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "primary" | "quiet" | "plain" | "danger";
  icon?: IconName;
  busy?: boolean;
};
export function Button({
  tone = "quiet",
  icon,
  busy = false,
  children,
  className = "",
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={`gx-button is-${tone} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <Spinner /> : icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  className = "",
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: IconName;
  label: string;
}) {
  return (
    <button
      type="button"
      className={`gx-icon-button ${className}`}
      aria-label={label}
      title={label}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  );
}

export const Spinner = () => <span className="gx-spinner" aria-hidden="true" />;

export function CopyButton({ value }: { value: () => string }) {
  const { t } = usePreferences();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="gx-icon-button gx-copy"
      aria-label={copied ? t("Copied", "Скопировано") : t("Copy", "Копировать")}
      title={t("Copy", "Копировать")}
      data-copied={copied || undefined}
      onClick={() => {
        void navigator.clipboard.writeText(value()).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
    >
      <Icon name="copy" />
      <Icon name="check" />
    </button>
  );
}

export type MenuEntry =
  | "-"
  | Readonly<{
      label: string;
      icon?: IconName;
      hint?: string;
      hotkey?: "P" | "U" | "C" | "S" | "A" | "Backspace";
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    }>;

const closing = 180;

export function Popover({
  trigger,
  className = "",
  label,
  title,
  children,
  popupClassName = "",
  role,
  disabled,
}: {
  trigger: ReactNode;
  className?: string;
  label?: string;
  title?: string;
  children: (close: () => void) => ReactNode;
  popupClassName?: string;
  role?: "menu" | "dialog";
  disabled?: boolean;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  useEffect(() => () => clearTimeout(timer.current), []);

  function position() {
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - 14;
    const above = rect.top - 14;
    const up = below < 300 && above > below;
    const end = rect.left + 400 > window.innerWidth && rect.right > 400;
    setPlace({
      top: up ? "auto" : rect.bottom + 6,
      bottom: up ? window.innerHeight - rect.top + 6 : "auto",
      left: end ? "auto" : Math.max(8, rect.left),
      right: end ? Math.max(8, window.innerWidth - rect.right) : "auto",
      maxHeight: Math.min(440, up ? above : below),
      transformOrigin: `${up ? "bottom" : "top"} ${end ? "right" : "left"}`,
    });
  }

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (!event.ctrlKey && !event.altKey && !event.metaKey && !event.repeat) {
      const item = event.currentTarget.querySelector<HTMLElement>(
        `[data-hotkey="${event.code.replace("Key", "")}"]:not(:disabled)`,
      );
      if (item) {
        event.preventDefault();
        item.click();
        return;
      }
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(
        "[data-item]:not(:disabled)",
      ),
    ];
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : index < 0
            ? event.key === "ArrowDown"
              ? 0
              : items.length - 1
            : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
              items.length;
    items[next].focus();
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        popoverTarget={id}
        aria-haspopup={role ?? "menu"}
        aria-expanded={open}
        aria-label={label}
        title={title ?? label}
        disabled={disabled}
      >
        {trigger}
      </button>
      <div
        ref={popup}
        id={id}
        popover="auto"
        role={role ?? "menu"}
        aria-label={label}
        className={`gx-popover ${popupClassName}`}
        style={place}
        onKeyDown={move}
        onBeforeToggle={(event) => {
          clearTimeout(timer.current);
          if (event.newState === "open") {
            position();
            setMounted(true);
            setOpen(true);
          } else {
            setOpen(false);
            timer.current = setTimeout(() => setMounted(false), closing);
          }
        }}
        onToggle={(event) => {
          if (event.newState !== "open") return;
          const target =
            popup.current?.querySelector<HTMLElement>("[data-autofocus]") ??
            popup.current?.querySelector<HTMLElement>(
              "[data-item]:not(:disabled)",
            );
          target?.focus({ preventScroll: true });
        }}
      >
        {mounted && children(() => popup.current?.hidePopover())}
      </div>
    </>
  );
}

export function MenuItems({
  items,
  close,
}: {
  items: readonly MenuEntry[];
  close: () => void;
}) {
  return items.map((item, index) =>
    item === "-" ? (
      <hr key={`rule-${index}`} />
    ) : (
      <button
        key={item.label + index}
        type="button"
        data-item
        role={item.checked === undefined ? "menuitem" : "menuitemradio"}
        aria-checked={item.checked}
        className={item.danger ? "gx-item is-danger" : "gx-item"}
        disabled={item.disabled}
        data-hotkey={item.hotkey}
        onClick={() => {
          close();
          item.onSelect();
        }}
      >
        {item.icon && <Icon name={item.icon} />}
        <span className="gx-item-label">
          {item.label}
          {item.hint && <small>{item.hint}</small>}
        </span>
        {item.hotkey && (
          <kbd aria-hidden="true">
            {item.hotkey === "Backspace" ? "⌫" : item.hotkey}
          </kbd>
        )}
        {item.checked && <Icon name="check" />}
      </button>
    ),
  );
}

export function Menu({
  items,
  ...rest
}: {
  trigger: ReactNode;
  className?: string;
  label?: string;
  title?: string;
  disabled?: boolean;
  items: readonly MenuEntry[];
}) {
  return (
    <Popover {...rest}>
      {(close) => <MenuItems items={items} close={close} />}
    </Popover>
  );
}

export function Dialog({
  title,
  onClose,
  children,
  className = "",
  bare = false,
}: {
  title: string;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
  className?: string;
  bare?: boolean;
}) {
  const { t } = usePreferences();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const pressed = useRef(false);
  const finish = useRef(onClose);
  useEffect(() => {
    finish.current = onClose;
  });
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const closed = () => {
      timer = setTimeout(() => finish.current(), closing);
    };
    element.showModal();
    element.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    element.addEventListener("close", closed);
    return () => {
      clearTimeout(timer);
      element.removeEventListener("close", closed);
      element.close();
    };
  }, []);
  const close = useCallback(() => dialog.current?.close(), []);
  return (
    <dialog
      ref={dialog}
      className={`gx-dialog ${className}`}
      aria-labelledby={bare ? undefined : id}
      aria-label={bare ? title : undefined}
      onMouseDown={(event) => {
        pressed.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressed.current && event.target === event.currentTarget) close();
      }}
    >
      <div className="gx-dialog-body">
        {!bare && (
          <header className="gx-dialog-head">
            <h2 id={id}>{title}</h2>
            <IconButton
              icon="close"
              label={t("Close", "Закрыть")}
              onClick={close}
            />
          </header>
        )}
        {children(close)}
      </div>
    </dialog>
  );
}

export type Confirmation = Readonly<{
  title: string;
  text: string;
  action: string;
  onConfirm: () => void;
}>;
type Notice = Readonly<{
  id: number;
  text: string;
  tone: "info" | "error";
  action?: Readonly<{ label: string; run: () => void }>;
}>;
type Feedback = Readonly<{
  notify: (
    text: string,
    options?: { tone?: Notice["tone"]; action?: Notice["action"] },
  ) => void;
  report: (error: unknown, retry?: () => void) => void;
  confirm: (confirmation: Confirmation) => void;
}>;
const FeedbackContext = createContext<Feedback | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const { t, explain } = usePreferences();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const counter = useRef(0);
  const value = useMemo<Feedback>(() => {
    const notify: Feedback["notify"] = (text, options) => {
      counter.current += 1;
      setNotice({
        id: counter.current,
        text,
        tone: options?.tone ?? "info",
        action: options?.action,
      });
    };
    return {
      notify,
      report: (error, retry) =>
        notify(explain(error), {
          tone: "error",
          action:
            retry && canRetry(readFailure(error))
              ? { label: t("Try again", "Повторить"), run: retry }
              : undefined,
        }),
      confirm: setConfirmation,
    };
  }, [explain, t]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(
      () => setNotice(null),
      notice.action || notice.tone === "error" ? 7_000 : 3_200,
    );
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div className="gx-notices" role="status" aria-live="polite">
        {notice && (
          <div key={notice.id} className={`gx-notice is-${notice.tone}`}>
            <span>{notice.text}</span>
            {notice.action && (
              <button
                type="button"
                onClick={() => {
                  notice.action?.run();
                  setNotice(null);
                }}
              >
                {notice.action.label}
              </button>
            )}
            <IconButton
              icon="close"
              label={t("Close", "Закрыть")}
              onClick={() => setNotice(null)}
            />
          </div>
        )}
      </div>
      {confirmation && (
        <Dialog
          title={confirmation.title}
          className="is-small"
          onClose={() => setConfirmation(null)}
        >
          {(close) => (
            <>
              <p className="gx-dialog-text">{confirmation.text}</p>
              <footer className="gx-dialog-actions">
                <Button data-autofocus onClick={close}>
                  {t("Cancel", "Отмена")}
                </Button>
                <Button
                  tone="danger"
                  onClick={() => {
                    close();
                    confirmation.onConfirm();
                  }}
                >
                  {confirmation.action}
                </Button>
              </footer>
            </>
          )}
        </Dialog>
      )}
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): Feedback {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error("FeedbackProvider is missing");
  return value;
}

export function Page({
  title,
  glyph,
  lead,
  action,
  back,
  keep,
  ready = true,
  children,
}: {
  title: string;
  glyph?: ReactNode;
  lead?: string;
  action?: ReactNode;
  back?: Readonly<{ label: string; onClick: () => void }>;
  keep?: string;
  ready?: boolean;
  children: ReactNode;
}) {
  const scroll = useKeptScroll(keep, ready);
  return (
    <div className="gx-scroll" {...scroll}>
      <div className="gx-page">
        {back && <BackButton {...back} />}
        <header className="gx-page-head">
          <div>
            <h1>
              {glyph}
              {title}
            </h1>
            {lead && <p>{lead}</p>}
          </div>
          {action}
        </header>
        {children}
      </div>
    </div>
  );
}

export function Empty({
  title,
  text,
  action,
}: {
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="gx-empty">
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Problem({
  text,
  className = "",
  onRetry,
}: {
  text: string;
  className?: string;
  onRetry: () => void;
}) {
  const { t } = usePreferences();
  return (
    <div className={`gx-problem ${className}`} role="alert">
      <p className="gx-field-error">{text}</p>
      <Button icon="retry" onClick={onRetry}>
        {t("Try again", "Повторить")}
      </Button>
    </div>
  );
}

const bone = (width?: number | string, height = 12, radius?: number) => (
  <i className="gx-bone" style={{ width, height, borderRadius: radius }} />
);
const widths = ["46%", "62%", "38%", "54%"];
type Shape =
  | "lines"
  | "plugins"
  | "logos"
  | "tasks"
  | "cards"
  | "grid"
  | "tiles"
  | "chat"
  | "nav"
  | "picker"
  | "project"
  | "detail"
  | "form"
  | "facts"
  | "tree"
  | "source"
  | "code"
  | "results"
  | "document";
const pair = (index: number) => (
  <span className="gx-bone-copy">
    {bone(widths[index % 4], 13)}
    {bone(widths[(index + 1) % 4], 11)}
  </span>
);
const shapes: Readonly<Record<Shape, (index: number) => ReactNode>> = {
  lines: (index) => bone(["72%", "88%", "54%"][index % 3], 13),
  plugins: (index) => (
    <>
      {bone(42, 42, 11)}
      {pair(index)}
      {bone(20, 20, 6)}
    </>
  ),
  logos: () => bone(52, 52, 14),
  tasks: (index) => (
    <>
      {pair(index)}
      {bone(34, 20, 999)}
    </>
  ),
  cards: (index) => (
    <>
      {bone(38, 38, 10)}
      {pair(index)}
    </>
  ),
  grid: (index) => (
    <>
      <i className="gx-bone gx-bone-thumb" />
      {bone(widths[index % 4], 12)}
    </>
  ),
  tiles: (index) => (
    <>
      {bone(40, 40, 8)}
      {bone(widths[index % 4], 13)}
      <b />
      {bone(52, 11)}
    </>
  ),
  chat: (index) => (
    <>
      {bone(["42%", "56%", "34%"][index % 3], 42, 18)}
      <span className="gx-bone-copy">
        {bone("94%", 13)}
        {bone("88%", 13)}
        {bone(index % 2 ? "97%" : "61%", 13)}
        {index % 2 === 1 && bone("38%", 13)}
      </span>
    </>
  ),
  nav: (index) => bone(["78%", "56%", "68%", "44%", "72%"][index % 5], 12),
  picker: (index) => (
    <>
      {bone(18, 18, 5)}
      {bone(widths[index % 4], 13)}
    </>
  ),
  project: (index) => (
    <>
      {bone([104, 88, 64][index % 3], 13)}
      {bone(["82%", "100%", "100%"][index % 3], [14, 96, 48][index % 3], 12)}
    </>
  ),
  detail: (index) =>
    index === 0 ? (
      <>
        {bone(72, 72, 18)}
        {pair(2)}
      </>
    ) : (
      bone(index === 1 ? "100%" : ["92%", "84%", "58%"][index % 3], index === 1 ? 150 : 13, index === 1 ? 16 : 6)
    ),
  form: (index) => (
    <>
      {pair(index)}
      {bone(120, 32, 9)}
    </>
  ),
  facts: (index) => (
    <>
      {bone(92, 12)}
      <b />
      {bone(["34%", "46%", "28%"][index % 3], 12)}
    </>
  ),
  tree: (index) => (
    <>
      {bone(16, 16, 4)}
      {bone(["42%", "58%", "36%", "64%", "48%"][index % 5], 12)}
    </>
  ),
  source: (index) => (
    <>
      {bone(18, 10)}
      {bone(["38%", "62%", "54%", "24%", "70%", "46%"][index % 6], 11)}
    </>
  ),
  code: (index) => (
    <>
      {pair(index)}
      {bone(64, 11)}
    </>
  ),
  results: (index) => (
    <>
      {bone(["44%", "36%"][index % 2], 12)}
      {bone("86%", 11)}
      {bone("72%", 11)}
    </>
  ),
  document: (index) =>
    index === 0 ? bone("46%", 20) : bone(["96%", "90%", "98%", "64%"][index % 4], 13),
};

export function Loading({
  rows = 5,
  shape = "lines",
}: {
  rows?: number;
  shape?: Shape;
}) {
  const { t } = usePreferences();
  return (
    <div
      className={`gx-bones is-${shape}`}
      role="status"
      aria-label={t("Loading", "Загрузка")}
    >
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden="true">
          {shapes[shape](index)}
        </div>
      ))}
    </div>
  );
}

export function BackButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="gx-back" onClick={onClick}>
      <Icon name="back" />
      {label}
    </button>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly Readonly<{ id: T; label: string; hint?: string }>[];
  onChange: (value: T) => void;
}) {
  const current = options.find((option) => option.id === value);
  return (
    <Menu
      className="gx-choice"
      label={`${label}: ${current?.label ?? value}`}
      title={label}
      trigger={
        <>
          <span>{current?.label ?? value}</span>
          <Icon name="down" />
        </>
      }
      items={options.map((option) => ({
        label: option.label,
        hint: option.hint,
        checked: option.id === value,
        onSelect: () => onChange(option.id),
      }))}
    />
  );
}

export function Switch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="gx-switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export function FilterMenu({ groups }: { groups: readonly FilterGroup[] }) {
  const { t } = usePreferences();
  const label = t("Filter and sort", "Фильтр и сортировка");
  return (
    <Popover
      className={`gx-icon-button gx-filter${groups.some((group) => group.changed) ? " is-on" : ""}`}
      label={label}
      trigger={<Icon name="filter" />}
    >
      {(close) =>
        groups.map((group) => (
          <div key={group.label} role="group" aria-label={group.label}>
            <p className="gx-filter-label" aria-hidden="true">
              {group.label}
            </p>
            <MenuItems items={group.options} close={close} />
          </div>
        ))
      }
    </Popover>
  );
}

export function NoMatches({ onReset }: { onReset: () => void }) {
  const { t } = usePreferences();
  return (
    <Empty
      title={t("Nothing found", "Ничего не найдено")}
      text={t(
        "Try another word or filter.",
        "Попробуйте другое слово или фильтр.",
      )}
      action={<Button onClick={onReset}>{t("Reset", "Сбросить")}</Button>}
    />
  );
}

export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly Readonly<{ id: T; label: string }>[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="gx-segments" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={option.id === value}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function SearchField({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useSignal("page-search", () => input.current?.select());
  return (
    <label className="gx-search">
      <Icon name="search" />
      <input
        ref={input}
        type="search"
        value={value}
        placeholder={label}
        aria-label={label}
        maxLength={200}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function SearchButton({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
}) {
  const { t } = usePreferences();
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState<"click" | "key" | null>(null);
  const open = opened !== null || value !== "";
  useSignal("page-search", () => {
    setOpened("key");
    input.current?.select();
  });
  useEffect(() => {
    if (opened) input.current?.focus();
  }, [opened]);
  const close = () => {
    onChange("");
    setOpened(null);
    requestAnimationFrame(() => button.current?.focus());
  };
  if (!open)
    return (
      <button
        ref={button}
        type="button"
        className="gx-icon-button gx-filter"
        aria-label={label}
        title={`${label} (Ctrl+F)`}
        onClick={() => setOpened("click")}
      >
        <Icon name="search" />
      </button>
    );
  return (
    <div className="gx-search is-open" data-from={opened ?? undefined}>
      <Icon name="search" />
      <input
        ref={input}
        type="text"
        role="searchbox"
        value={value}
        placeholder={label}
        aria-label={label}
        maxLength={200}
        onChange={(event) => {
          setOpened((now) => now ?? "key");
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          close();
        }}
        onBlur={(event) => {
          if (!event.target.value) setOpened(null);
        }}
      />
      <button
        type="button"
        aria-label={t("Close search", "Закрыть поиск")}
        onMouseDown={(event) => event.preventDefault()}
        onClick={close}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

export function ProjectGlyph({
  icon,
  color,
}: {
  icon: string | null;
  color: string | null;
}) {
  const [, , path] = projectIcons[icon ?? "folder"] ?? projectIcons.folder;
  return (
    <svg
      className="gx-glyph"
      viewBox="0 0 24 24"
      data-color={color ?? undefined}
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

export function GlyphPicker({
  icon,
  color,
  onChange,
}: {
  icon: string | null;
  color: string | null;
  onChange: (value: { icon: string | null; color: string | null }) => void;
}) {
  const { t } = usePreferences();
  const label = t("Icon and color", "Значок и цвет");
  return (
    <Popover
      className="gx-icon-button gx-glyph-button"
      popupClassName="gx-glyphs"
      role="dialog"
      label={label}
      trigger={<ProjectGlyph icon={icon} color={color} />}
    >
      {() => (
        <>
          <div role="radiogroup" aria-label={t("Color", "Цвет")}>
            {projectColors.map((item) => (
              <button
                key={item.label[0]}
                type="button"
                role="radio"
                className="gx-swatch"
                data-item
                data-color={item.id ?? undefined}
                aria-checked={item.id === color}
                aria-label={t(...item.label)}
                title={t(...item.label)}
                onClick={() => onChange({ icon, color: item.id })}
              />
            ))}
          </div>
          <div role="radiogroup" aria-label={t("Icon", "Значок")}>
            {Object.entries(projectIcons).map(([id, [en, ru]]) => (
              <button
                key={id}
                type="button"
                role="radio"
                className="gx-icon-button"
                data-item
                aria-checked={id === (icon ?? "folder")}
                aria-label={t(en, ru)}
                title={t(en, ru)}
                onClick={() =>
                  onChange({ icon: id === "folder" ? null : id, color })
                }
              >
                <ProjectGlyph icon={id} color={color} />
              </button>
            ))}
          </div>
        </>
      )}
    </Popover>
  );
}

export function Card({
  glyph,
  title,
  note,
  hint,
  unread = false,
  pinned,
  items,
  onOpen,
  onPin,
}: {
  glyph: ReactNode;
  title: string;
  note: string;
  hint?: string;
  unread?: boolean;
  pinned: boolean;
  items: readonly MenuEntry[];
  onOpen: () => void;
  onPin: () => void;
}) {
  const { t } = usePreferences();
  return (
    <li className="gx-card">
      <button
        type="button"
        className="gx-card-main"
        title={hint}
        onClick={onOpen}
      >
        <span className="gx-card-glyph">{glyph}</span>
        <span className="gx-card-text">
          <strong>
            <span>{title}</span>
            {unread && (
              <i role="img" aria-label={t("Unread", "Не прочитано")} />
            )}
          </strong>
          <small>{note}</small>
        </span>
      </button>
      <span className="gx-card-tools">
        <Menu
          className="gx-icon-button"
          label={t(`Actions: ${title}`, `Действия: ${title}`)}
          title={t("Actions", "Действия")}
          trigger={<Icon name="more" />}
          items={items}
        />
        <button
          type="button"
          className="gx-icon-button"
          aria-pressed={pinned}
          aria-label={
            pinned
              ? t(`Unpin ${title}`, `Открепить ${title}`)
              : t(`Pin ${title}`, `Закрепить ${title}`)
          }
          title={pinned ? t("Unpin", "Открепить") : t("Pin", "Закрепить")}
          onClick={onPin}
        >
          <Icon name="pin" />
        </button>
      </span>
    </li>
  );
}
