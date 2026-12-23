import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type KeyboardEvent,
} from "react";
import type { Text } from "../p02/preferences";
import { menuGroups, type Command, type GroupKey } from "./menu-items";
import "./application-menu.css";

export type MenuBindings = {
  t: Text;
  enabled: (id: Command) => boolean;
  checked: (id: Command) => boolean | undefined;
  execute: (id: Command) => void;
};

export function ApplicationMenu({
  t,
  enabled,
  checked,
  execute,
  hint,
  anchor,
  dismiss,
}: MenuBindings & {
  anchor: RefObject<HTMLButtonElement | null>;
  hint?: (id: Command, enabled: boolean) => string | undefined;
  dismiss: (restore?: boolean) => void;
}) {
  const [group, setGroup] = useState<GroupKey | null>(null);
  const [rootIndex, setRootIndex] = useState(0);
  const [pos, setPos] = useState({
    x: 8,
    y: 48,
    width: 148,
    subX: 160,
    subY: 48,
    stack: false,
  });
  const root = useRef<HTMLDivElement>(null),
    sub = useRef<HTMLDivElement>(null);
  const selected = menuGroups.find((g) => g.id === group);
  const requested = useRef(false),
    letters = useRef({ value: "", time: 0 });
  const suffix = useId();
  const buttons = (node: HTMLElement | null) =>
    Array.from(
      node?.querySelectorAll<HTMLButtonElement>("button[role^=menuitem]") ?? [],
    );
  function focusRoot(i: number) {
    setRootIndex(i);
    buttons(root.current)[i]?.focus({ preventScroll: true });
  }
  function openChild(i: number, focus: boolean) {
    setRootIndex(i);
    requested.current = focus;
    setGroup(menuGroups[i].id);
    if (focus && group === menuGroups[i].id)
      buttons(sub.current)[0]?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    buttons(root.current)[0]?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    function layout() {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect) return;
      const vw = document.documentElement.clientWidth,
        vh = window.innerHeight,
        gap = 4,
        rw = Math.min(148, vw - 16);
      const x = Math.max(6, Math.min(rect.left, vw - rw - 6)),
        RH = root.current?.offsetHeight ?? 196;
      const ry =
        group && pos.stack
          ? rect.bottom + gap
          : Math.max(6, Math.min(rect.bottom + gap, vh - RH - 6));
      const subWidth = Math.min(274, vw - 12),
        stack = vw < rw + subWidth + 20;
      const index = menuGroups.findIndex((g) => g.id === group),
        rowY = buttons(root.current)[index]?.offsetTop ?? 0;
      const subH = sub.current?.offsetHeight ?? 0;
      setPos({
        x,
        y: ry,
        width: rw,
        subX: stack
          ? Math.max(6, Math.min(x, vw - subWidth - 6))
          : x + rw + subWidth + 4 <= vw - 6
            ? x + rw + 3
            : Math.max(6, x - subWidth - 3),
        subY: stack
          ? Math.max(6, Math.min(rect.bottom + gap, vh - subH - 6))
          : Math.max(6, Math.min(ry + rowY - 4, vh - subH - 6)),
        stack,
      });
    }
    layout();
    window.addEventListener("resize", layout);
    return () => window.removeEventListener("resize", layout);
  }, [anchor, group, pos.stack]);
  useLayoutEffect(() => {
    if (group && requested.current) {
      requested.current = false;
      buttons(sub.current)[0]?.focus({ preventScroll: true });
    }
  }, [group]);
  useEffect(() => {
    function outside(e: PointerEvent) {
      const n = e.target;
      if (
        n instanceof Node &&
        !root.current?.contains(n) &&
        !sub.current?.contains(n) &&
        !anchor.current?.contains(n)
      )
        dismiss(false);
    }
    function blur() {
      dismiss(false);
    }
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", blur);
    };
  }, [anchor, dismiss]);
  function keys(e: KeyboardEvent<HTMLDivElement>, child: boolean) {
    const items = buttons(child ? sub.current : root.current);
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const navigate = (idx: number) => {
      const to = (idx + items.length) % items.length;
      if (!child) setRootIndex(to);
      items[to]?.focus({ preventScroll: true });
      items[to]?.scrollIntoView({ block: "nearest" });
    };
    if (!items.length) return;
    switch (e.key) {
      case "Escape":
      case "ArrowLeft":
        e.preventDefault();
        e.stopPropagation();
        if (group) {
          setGroup(null);
          focusRoot(rootIndex);
          if (pos.stack)
            requestAnimationFrame(() =>
              buttons(root.current)[rootIndex]?.focus(),
            );
        } else dismiss();
        break;
      case "ArrowRight":
        if (!child) {
          e.preventDefault();
          openChild(current < 0 ? rootIndex : current, true);
        }
        break;
      case "ArrowDown":
        e.preventDefault();
        navigate(current + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        navigate(current < 0 ? items.length - 1 : current - 1);
        break;
      case "Home":
        e.preventDefault();
        navigate(0);
        break;
      case "End":
        e.preventDefault();
        navigate(items.length - 1);
        break;
      case "Tab":
        dismiss();
        break;
      default:
        if (
          e.key.length === 1 &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          e.key !== " "
        ) {
          const now = Date.now();
          const k = e.key.toLocaleLowerCase();
          const last = letters.current;
          const prefix =
            now - last.time < 600 && last.value !== k ? last.value + k : k;
          letters.current = { value: prefix, time: now };
          for (let off = 1; off <= items.length; off++) {
            const idx = (current + off + items.length) % items.length;
            if (
              items[idx].textContent
                ?.trim()
                .toLocaleLowerCase()
                .startsWith(prefix)
            ) {
              e.preventDefault();
              navigate(idx);
              break;
            }
          }
        }
    }
  }
  return (
    <div className="native-app-menu-layer" data-testid="application-menu">
      <div
        ref={root}
        role="menu"
        aria-label={t("Application menu", "Меню приложения")}
        className="native-app-menu-pane native-app-menu-root"
        style={{
          left: pos.x,
          top: pos.y,
          width: pos.width,
          visibility: pos.stack && group ? "hidden" : undefined,
        }}
        onKeyDown={(e) => keys(e, false)}
      >
        {menuGroups.map((g, i) => (
          <button
            type="button"
            role="menuitem"
            tabIndex={i === rootIndex ? 0 : -1}
            key={g.id}
            aria-label={t(g.en, g.ru)}
            aria-haspopup="menu"
            aria-controls={group === g.id ? suffix : undefined}
            aria-expanded={group === g.id}
            data-active={group === g.id || undefined}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse" && !pos.stack) openChild(i, false);
            }}
            onClick={() => openChild(i, true)}
          >
            {t(g.en, g.ru)}
            <span aria-hidden="true" className="native-app-menu-chevron">
              ›
            </span>
          </button>
        ))}
      </div>
      {selected && (
        <div
          id={suffix}
          ref={sub}
          role="menu"
          aria-label={t(selected.en, selected.ru)}
          className="native-app-menu-pane native-app-menu-sub"
          style={{ left: pos.subX, top: pos.subY }}
          onKeyDown={(e) => keys(e, true)}
        >
          {pos.stack && (
            <button
              type="button"
              className="native-app-menu-return"
              aria-label={t(
                "Back to application menu",
                "Назад в меню приложения",
              )}
              onClick={() => {
                setGroup(null);
                requestAnimationFrame(() => focusRoot(rootIndex));
              }}
            >
              ‹ {t(selected.en, selected.ru)}
            </button>
          )}
          {selected.rows.map((row, index) => {
            if (row === "-") return <hr role="separator" key={"s" + index} />;
            const ok = enabled(row.id),
              mark = checked(row.id);
            return (
              <button
                type="button"
                role={mark === undefined ? "menuitem" : "menuitemcheckbox"}
                aria-label={t(row.en, row.ru)}
                aria-checked={mark}
                aria-disabled={!ok || undefined}
                title={hint?.(row.id, ok)}
                tabIndex={-1}
                key={row.id}
                onClick={() => {
                  if (ok) {
                    dismiss();
                    execute(row.id);
                  }
                }}
              >
                <span aria-hidden="true" className="native-app-menu-mark">
                  {mark ? "✓" : ""}
                </span>
                <span className="native-app-menu-name">
                  {t(row.en, row.ru)}
                </span>
                {row.key && <kbd aria-hidden="true">{row.key}</kbd>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
