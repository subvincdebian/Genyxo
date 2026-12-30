import {
  Fragment,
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
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { canRetry, readFailure } from "./contracts";
import type { FilterGroup } from "./catalog-filters";
import { Icon, type IconName } from "./icons";
import { projectColors, projectIcons } from "./project-icons";
import { usePreferences } from "./preferences-context";
import { copyRich } from "./rich-copy";
import { useSignal } from "./signals";
import { useKeptScroll } from "./use-kept";
import { keyText } from "./platform";

export { Icon, type IconName };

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
  tip,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: IconName;
  label: string;
  tip?: string;
}) {
  return (
    <button
      type="button"
      className={`gx-icon-button ${className}`}
      aria-label={label}
      title={tip === undefined ? label : undefined}
      data-tip={tip}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  );
}

export const Spinner = () => <span className="gx-spinner" aria-hidden="true" />;

export function CopyButton({
  value,
  rich,
  label,
  tip = false,
}: {
  value: () => string;
  rich?: () => string;
  label?: string;
  tip?: boolean;
}) {
  const { t } = usePreferences();
  const name = label ?? t("Copy", "Копировать");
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
      aria-label={copied ? t("Copied", "Скопировано") : name}
      title={tip ? undefined : name}
      data-tip={tip ? (copied ? t("Copied", "Скопировано") : name) : undefined}
      data-copied={copied || undefined}
      onClick={() => {
        void (
          rich
            ? copyRich(value(), rich())
            : navigator.clipboard.writeText(value())
        ).then(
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
      tint?: string;
      hint?: string;
      value?: string;
      hotkey?: "O" | "P" | "U" | "R" | "D" | "C" | "S" | "A" | "Backspace";
      deeper?: boolean;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    }>;

const closing = 180;
export type PopoverHandle = Readonly<{
  openAt: (x: number, y: number) => void;
}>;

let held = false;
const releases = ["pointerup", "pointercancel"] as const;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => (held = true), true);
  for (const name of releases)
    window.addEventListener(name, () => (held = false), true);
}
function afterPress(show: () => void) {
  if (!held) return show();
  const wait = new AbortController();
  for (const name of releases)
    window.addEventListener(
      name,
      () => {
        wait.abort();
        setTimeout(show);
      },
      { capture: true, signal: wait.signal },
    );
}

export function Popover({
  trigger,
  className = "",
  label,
  title,
  tip,
  children,
  popupClassName = "",
  role,
  disabled,
  handle,
}: {
  handle?: Ref<PopoverHandle>;
  trigger: ReactNode;
  className?: string;
  label?: string;
  title?: string;
  tip?: string;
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
  const [round, setRound] = useState(0);
  const [place, setPlace] = useState<CSSProperties>({});
  useEffect(() => () => clearTimeout(timer.current), []);

  const point = useRef<DOMRect | null>(null);
  useImperativeHandle(handle, () => ({
    openAt: (x, y) =>
      afterPress(() => {
        if (popup.current?.matches(":popover-open"))
          popup.current.hidePopover();
        point.current = new DOMRect(x, y, 0, 0);
        popup.current?.showPopover();
      }),
  }));

  function position() {
    const rect = point.current ?? button.current?.getBoundingClientRect();
    point.current = null;
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - 14;
    const above = rect.top - 14;
    const up = below < 300 && above > below;
    const end =
      rect.left + 400 > window.innerWidth &&
      rect.right > Math.min(400, window.innerWidth / 2);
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
        title={tip === undefined ? (title ?? label) : undefined}
        data-tip={open ? undefined : tip}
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
            setRound((now) => now + 1);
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
        {mounted && (
          <Fragment key={round}>
            {children(() => popup.current?.hidePopover())}
          </Fragment>
        )}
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
        data-tint={item.tint}
        aria-haspopup={item.deeper ? "menu" : undefined}
        onKeyDown={(event) =>
          item.deeper && event.key === "ArrowRight" && item.onSelect()
        }
        onClick={() => {
          if (!item.deeper) close();
          item.onSelect();
        }}
      >
        {item.icon && <Icon name={item.icon} />}
        <span className="gx-item-label">
          {item.label}
          {item.hint && <small>{item.hint}</small>}
        </span>
        {item.value && <span className="gx-item-value">{item.value}</span>}
        {item.hotkey && (
          <kbd aria-hidden="true">
            {item.hotkey === "Backspace" ? "⌫" : item.hotkey}
          </kbd>
        )}
        {item.checked && <Icon name="check" />}
        {item.deeper && <Icon name="right" />}
      </button>
    ),
  );
}

export function Menu({
  items,
  ...rest
}: {
  handle?: Ref<PopoverHandle>;
  trigger: ReactNode;
  className?: string;
  label?: string;
  title?: string;
  tip?: string;
  disabled?: boolean;
  items: readonly MenuEntry[];
}) {
  return (
    <Popover {...rest}>
      {(close) => <MenuItems items={items} close={close} />}
    </Popover>
  );
}

const dialogs = new Map<HTMLDialogElement, () => void>();
export function finishClosing() {
  const leaving = [...dialogs].filter(([element]) => !element.open);
  if (leaving.length) flushSync(() => leaving.forEach(([, leave]) => leave()));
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
    const leave = () => finish.current();
    const closed = () => {
      timer = setTimeout(leave, closing);
    };
    element.showModal();
    dialogs.set(element, leave);
    element.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    element.addEventListener("close", closed);
    return () => {
      clearTimeout(timer);
      dialogs.delete(element);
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
  const { t, explain, appearance } = usePreferences();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [host, setHost] = useState<Element | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const counter = useRef(0);
  useLayoutEffect(() => {
    const place = () =>
      setHost([...document.querySelectorAll("dialog:modal")].at(-1) ?? null);
    place();
    if (!notice) return;
    document.addEventListener("close", place, true);
    const removed = new MutationObserver(() => {
      if (host && !host.isConnected) place();
    });
    removed.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("close", place, true);
      removed.disconnect();
    };
  }, [host, notice]);
  useLayoutEffect(() => {
    const element = board.current;
    if (!notice || !element?.isConnected) return;
    if (element.matches(":popover-open")) element.hidePopover();
    element.showPopover();
  }, [notice, host]);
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
    if (!notice || appearance.popups === "keep") return;
    const timer = setTimeout(
      () => setNotice(null),
      notice.action || notice.tone === "error" ? 10_000 : 3_200,
    );
    return () => clearTimeout(timer);
  }, [appearance.popups, notice]);
  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {createPortal(
        <div
          ref={board}
          className="gx-notices"
          popover="manual"
          role="status"
          aria-live="polite"
        >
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
        </div>,
        host ?? document.body,
      )}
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
      bone(
        index === 1 ? "100%" : ["92%", "84%", "58%"][index % 3],
        index === 1 ? 150 : 13,
        index === 1 ? 16 : 6,
      )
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
    index === 0
      ? bone("46%", 20)
      : bone(["96%", "90%", "98%", "64%"][index % 4], 13),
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

export function FilterMenu({
  groups,
  name,
}: {
  groups: readonly FilterGroup[];
  name?: string;
}) {
  const { t } = usePreferences();
  const label = name ?? t("Filter and sort", "Фильтр и сортировка");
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
        title={keyText(`${label} (Ctrl+F)`)}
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
  mark,
  selected,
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
  mark?: ReactNode;
  selected?: boolean;
}) {
  const { t } = usePreferences();
  return (
    <li className="gx-card" data-selected={selected || undefined}>
      <button
        type="button"
        className="gx-card-main"
        title={hint ?? title}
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
      {mark}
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
