import {
  useEffect,
  useRef,
  useState,
  useId,
  type ReactNode,
  type Ref,
} from "react";
import sprite from "../../../web/public/images/workspace-icons.svg";
export const paths = {
  menu: "M3 5h18M3 12h18M3 19h12",
  back: "m15 5-7 7 7 7",
  forward: "m9 5 7 7-7 7",
  search: "M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  rail: "M3 4h18v16H3zM9 4v16",
  chat: "M3 4h18v13H9l-6 4z",
  code: "m8 7-5 5 5 5m8-10 5 5-5 5m-3-14-2 18",
  new: "M4 7v13h13v-4M10 13l8-8 2 2-8 8-3 1z",
  folder: "M3 6h7l2 2h9v12H3z",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2",
  spark: "M12 2q0 9 9 10-9 1-9 10-1-9-9-10 9-1 9-10Z",
  book: "M3 4h6v16H3zM13 5l5-1 3 15-5 1z",
  plug: "m8 4 3 3m2-7 3 3m-2 0 5 5-4 4c-5 4-11-2-7-7zm-6 9-6 6",
  more: "M4 12h1m6 0h1m6 0h1",
  pin: "m4 20 6-6M14 3l7 7-4 1-4 6-6-6 6-4z",
  activity: "M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13",
  files: "M3 4h18v16H3zM15 4v16",
  shield: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8 12l3 3 5-6",
  branch: "M6 3v15m0-4c0-5 12-2 12-10M8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  plus: "M12 4v16M4 12h16",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0m-7 7v4",
  send: "M12 20V4m-7 7 7-7 7 7",
  down: "m7 10 5 5 5-5",
  close: "m6 6 12 12M18 6 6 18",
  settings: "M4 7h16M4 17h16M9 4v6m6 4v6",
  model: "m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3z",
  file: "M5 2h9l5 5v15H5zM14 2v6h5",
  account: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 8 0 0 1 16 0",
  external: "M5 6h9v1H5v13h13v-9m-5-7h8v8m0-8-8 8",
  gem: "M12 2 3 12l9 10 9-10ZM3 12h18",
} as const;
export type IconName = keyof typeof paths;
const symbols: Partial<Record<IconName, string>> = {
  search: "magnifying-glass-lg",
  rail: "sidebar",
  new: "square-and-pencil",
  folder: "folder",
  clock: "clock",
  book: "books",
  plug: "plugin",
  more: "ellipsis-horizontal",
  pin: "pin",
  plus: "plus-lg",
  down: "chevron-right-md",
  close: "xmark-lg",
  settings: "gear",
  file: "document-text",
  account: "person",
  external: "open-link",
  activity: "list-bullet",
  files: "sidebar",
  model: "sparkles",
  spark: "sparkles",
  back: "arrow-left-lg",
  forward: "arrow-right-lg",
};
export function Icon({ name }: { name: IconName }) {
  const symbol = symbols[name];
  if (symbol)
    return (
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 20 20"
        className={
          name === "down"
            ? "icon web-symbol turn-down"
            : name === "files"
              ? "icon web-symbol flip-symbol"
              : "icon web-symbol"
        }
      >
        <use href={sprite + "#" + symbol + "-light-20"} />
      </svg>
    );
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="icon">
      <path d={paths[name]} />
    </svg>
  );
}
export function IconButton({
  icon,
  label,
  onClick,
  disabled,
  pressed,
  buttonRef,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  pressed?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      className="iconbtn"
      ref={buttonRef}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
    >
      <Icon name={icon} />
    </button>
  );
}
export function Modal({
  title,
  close,
  closeLabel,
  children,
  large = false,
  appearance = "surface",
}: {
  title: string;
  close: () => void;
  closeLabel: string;
  children: ReactNode;
  large?: boolean;
  appearance?: "surface" | "edge-drawer";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    const opener = document.activeElement;
    d.showModal();
    const initial = d.querySelector<HTMLElement>("[data-initial]");
    initial?.focus();
    return () => {
      d.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      className={
        "modal" +
        (large ? " large" : "") +
        (appearance === "edge-drawer" ? " edge-drawer" : "")
      }
      ref={ref}
      aria-labelledby={id}
      tabIndex={-1}
      onKeyDown={(e) => {
        const dialog = e.currentTarget;
        if (
          e.defaultPrevented ||
          e.nativeEvent.isComposing ||
          !(e.target instanceof Element) ||
          e.target.closest("dialog") !== dialog
        )
          return;
        if (e.key === "Escape") {
          // Search inputs can consume the native escape before a cancel event is emitted.
          e.preventDefault();
          e.stopPropagation();
          close();
          return;
        }
        if (e.key !== "Tab") return;
        const controls = [
          ...dialog.querySelectorAll<HTMLElement>(
            "a[href],button,input,textarea,select,summary,[tabindex],[contenteditable=true]",
          ),
        ].filter(
          (el) =>
            el.closest("dialog") === dialog &&
            el.tabIndex >= 0 &&
            !el.matches(":disabled") &&
            !el.closest("[hidden],[aria-hidden=true],[inert]") &&
            el.getClientRects().length > 0 &&
            getComputedStyle(el).visibility !== "hidden",
        );
        const first = controls[0],
          last = controls.at(-1),
          active = document.activeElement;
        if (!first || !last) {
          e.preventDefault();
          dialog.focus();
          return;
        }
        if (
          e.shiftKey
            ? active === first || !controls.includes(active as HTMLElement)
            : active === last || !controls.includes(active as HTMLElement)
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close();
        }
      }}
    >
      <div className="modalhead">
        <h2 id={id}>{title}</h2>
        <IconButton icon="close" label={closeLabel} onClick={close} />
      </div>
      {children}
    </dialog>
  );
}
type MenuItem = {
  label: string;
  run: () => void;
  selected?: boolean;
  disabled?: boolean;
};
export function Menu({
  label,
  items,
  icon,
  compact = false,
}: {
  label: string;
  items: MenuItem[];
  icon?: IconName;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const buttons = () =>
    Array.from(
      host.current?.querySelectorAll<HTMLButtonElement>(
        "[role=menuitem]:not(:disabled)",
      ) ?? [],
    );
  useEffect(() => {
    if (!open) return;
    buttons()[0]?.focus();
    const outside = (e: PointerEvent) => {
      if (!host.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <span
      className="menubox"
      ref={host}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setOpen(false);
      }}
    >
      <button
        className={compact ? "iconbtn" : "menutrigger"}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        title={label}
        ref={trigger}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {icon && <Icon name={icon} />}{" "}
        {!compact && (
          <>
            {label}
            <Icon name="down" />
          </>
        )}
      </button>
      {open && (
        <span
          role="menu"
          id={id}
          aria-label={label}
          className="popup"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
            if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
              e.preventDefault();
              const list = buttons(),
                i = list.indexOf(document.activeElement as HTMLButtonElement);
              list[
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? list.length - 1
                    : (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) %
                      list.length
              ]?.focus();
            }
          }}
        >
          {items.map((x) => (
            <button
              type="button"
              role="menuitem"
              key={x.label}
              disabled={x.disabled}
              onClick={() => {
                close();
                x.run();
              }}
            >
              {x.label}
              {x.selected ? " ✓" : ""}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
