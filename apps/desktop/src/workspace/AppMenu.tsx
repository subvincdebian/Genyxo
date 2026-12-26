import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  menuGroups,
  type Command,
  type GroupKey,
} from "../native-workspace/menu-items";
import { editTarget, type EditTarget } from "./edit-commands";
import { usePreferences } from "./preferences-context";
import { keyOf } from "./shortcuts";
import { Icon } from "./ui";

export type CommandState = Readonly<{ disabled?: boolean; checked?: boolean }>;
export type AppCommands = Readonly<{
  state: (id: Command, target: EditTarget) => CommandState;
  run: (id: Command, target?: EditTarget) => void;
}>;

function focusItem(list: Element | null, step: number | "first" | "last") {
  const items = [
    ...(list?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? []),
  ];
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next =
    step === "first"
      ? 0
      : step === "last"
        ? items.length - 1
        : (at + step + items.length) % items.length;
  items[next].focus({ preventScroll: false });
}

export function AppMenu({ state, run }: AppCommands) {
  const { t } = usePreferences();
  const id = useId();
  const popup = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const groups = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [target, setTarget] = useState<EditTarget | null>(null);
  const [group, setGroup] = useState<GroupKey>("file");
  const [place, setPlace] = useState({ left: 0, top: 0 });
  const [offset, setOffset] = useState(0);
  const open = target !== null;
  const current = menuGroups.find((item) => item.id === group);

  useEffect(() => () => clearTimeout(hover.current), []);
  useLayoutEffect(() => {
    if (!open || !rows.current) return;
    const row = groups.current?.querySelector<HTMLElement>(
      `[data-group="${group}"]`,
    );
    const room =
      window.innerHeight - place.top - rows.current.scrollHeight - 10;
    const first = groups.current?.querySelector<HTMLElement>("[data-group]");
    const level = (row?.offsetTop ?? 0) - (first?.offsetTop ?? 0);
    setOffset(Math.max(8 - place.top, Math.min(level, room)));
  }, [group, open, place.top]);

  const close = () => popup.current?.hidePopover();
  const enter = () => focusItem(rows.current, "first");

  function onGroupKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp")
      focusItem(event.currentTarget, event.key === "ArrowDown" ? 1 : -1);
    else if (event.key === "Home") focusItem(event.currentTarget, "first");
    else if (event.key === "End") focusItem(event.currentTarget, "last");
    else if (event.key === "ArrowRight") enter();
    else return;
    event.preventDefault();
  }
  function onRowKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp")
      focusItem(event.currentTarget, event.key === "ArrowDown" ? 1 : -1);
    else if (event.key === "Home") focusItem(event.currentTarget, "first");
    else if (event.key === "End") focusItem(event.currentTarget, "last");
    else if (event.key === "ArrowLeft")
      groups.current
        ?.querySelector<HTMLElement>(`[data-group="${group}"]`)
        ?.focus();
    else return;
    event.preventDefault();
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="gx-icon-button"
        popoverTarget={id}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("Application menu", "Меню приложения")}
        title={t("Menu", "Меню")}
        onMouseDown={(event) => event.preventDefault()}
      >
        <Icon name="menu" />
      </button>
      <div
        ref={popup}
        id={id}
        popover="auto"
        className="gx-popover gx-app-menu"
        style={place}
        onBeforeToggle={(event) => {
          clearTimeout(hover.current);
          if (event.newState !== "open") return;
          const rect = button.current?.getBoundingClientRect();
          if (rect) setPlace({ left: rect.left, top: rect.bottom + 6 });
          setGroup("file");
          setTarget(editTarget());
        }}
        onToggle={(event) => {
          if (event.newState === "open")
            groups.current?.querySelector<HTMLElement>("button")?.focus();
          else setTarget(null);
        }}
      >
        <div
          ref={groups}
          className="gx-menu-card"
          role="menu"
          aria-label={t("Application menu", "Меню приложения")}
          onKeyDown={onGroupKey}
        >
          {menuGroups.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="gx-item"
              data-group={item.id}
              aria-haspopup="menu"
              aria-expanded={item.id === group}
              onFocus={() => setGroup(item.id)}
              onPointerEnter={() => {
                clearTimeout(hover.current);
                hover.current = setTimeout(() => setGroup(item.id), 90);
              }}
              onClick={(event) => {
                setGroup(item.id);
                if (event.detail === 0) requestAnimationFrame(enter);
              }}
            >
              <span className="gx-item-label">{t(item.en, item.ru)}</span>
              <Icon name="right" />
            </button>
          ))}
        </div>
        <div
          ref={rows}
          className="gx-menu-card"
          role="menu"
          aria-label={current && t(current.en, current.ru)}
          style={{ marginTop: offset }}
          onPointerEnter={() => clearTimeout(hover.current)}
          onKeyDown={onRowKey}
        >
          {target &&
            current?.rows.map((row, index) => {
              if (row === "-") return <hr key={`rule-${index}`} />;
              const { disabled, checked } = state(row.id, target);
              return (
                <button
                  key={row.id}
                  type="button"
                  role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
                  aria-checked={checked}
                  className="gx-item"
                  disabled={disabled}
                  onClick={() => {
                    close();
                    run(row.id, target);
                  }}
                >
                  <span className="gx-menu-check">
                    {checked && <Icon name="check" />}
                  </span>
                  <span className="gx-item-label">{t(row.en, row.ru)}</span>
                  {keyOf(row.id, row.key) && (
                    <kbd>{keyOf(row.id, row.key)}</kbd>
                  )}
                </button>
              );
            })}
        </div>
      </div>
    </>
  );
}
