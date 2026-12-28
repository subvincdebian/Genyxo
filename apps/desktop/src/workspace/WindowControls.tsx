import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  desktopMenuWindow,
  desktopWindowState,
  isDesktopMenuHost,
  type DesktopWindowState,
} from "../menu-os";
import { isMac } from "./platform";
import { usePreferences } from "./preferences-context";

const actions = ["minimize", "toggle-maximize", "close-window"] as const;
type Action = (typeof actions)[number];

const run = (action: Action | "drag") => void desktopMenuWindow(action).catch(() => {});

function Controls() {
  const { t } = usePreferences();
  const [state, setState] = useState<DesktopWindowState>("normal");
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    document.documentElement.dataset.frame = "own";
  }, []);
  useEffect(() => {
    let current = true;
    const read = () =>
      void desktopWindowState().then(
        (next) => current && setState(next),
        () => {},
      );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(read, 60);
    };
    read();
    window.addEventListener("resize", later);
    return () => {
      current = false;
      clearTimeout(timer);
      window.removeEventListener("resize", later);
    };
  }, []);
  useEffect(() => {
    const under = (event: MouseEvent) => {
      const { target, clientX: x, clientY: y } = event;
      if (!(target instanceof HTMLDialogElement)) return null;
      const box = target.getBoundingClientRect();
      if (x >= box.left && x < box.right && y >= box.top && y < box.bottom)
        return null;
      return (
        [...(group.current?.children ?? [])].find((item) => {
          const at = item.getBoundingClientRect();
          return x >= at.left && x < at.right && y >= at.top && y < at.bottom;
        }) ?? null
      );
    };
    const press = (event: MouseEvent) => {
      if (event.button === 0 && under(event)) event.stopPropagation();
    };
    const click = (event: MouseEvent) => {
      const item = under(event);
      if (!(item instanceof HTMLElement)) return;
      event.stopImmediatePropagation();
      const action = actions.find((id) => id === item.dataset.action);
      if (action) run(action);
    };
    const hover = (event: MouseEvent) => {
      const item = under(event);
      for (const each of group.current?.children ?? [])
        each.toggleAttribute("data-hover", each === item);
    };
    window.addEventListener("mousedown", press, true);
    window.addEventListener("click", click, true);
    window.addEventListener("mousemove", hover, { passive: true });
    return () => {
      window.removeEventListener("mousedown", press, true);
      window.removeEventListener("click", click, true);
      window.removeEventListener("mousemove", hover);
    };
  }, []);
  const large = state !== "normal";
  const labels: Record<Action, string> = {
    minimize: t("Minimize window", "Свернуть окно"),
    "toggle-maximize": large
      ? t("Restore window", "Вернуть размер окна")
      : t("Maximize window", "Развернуть окно"),
    "close-window": t("Close window", "Закрыть окно"),
  };
  const shapes: Record<Action, string> = {
    minimize: "M.5 5.500h9",
    "toggle-maximize": large
      ? "M.5 2.500h7v7h-7zM2.500 2.500v-2h7v7h-2"
      : "M.5.5h9v9h-9z",
    "close-window": "m.5.5 9 9m0-9-9 9",
  };
  return (
    <div ref={group} className="gx-window">
      {actions.map((action) => (
        <button
          key={action}
          type="button"
          tabIndex={-1}
          data-action={action}
          aria-label={labels[action]}
          title={labels[action]}
          onClick={() => run(action)}
        >
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d={shapes[action]} />
          </svg>
        </button>
      ))}
    </div>
  );
}

const quiet =
  "button, a, input, textarea, select, label, dialog, summary, [contenteditable], [popover], [role=button], [role=tab], [role=menu], [role=separator]";
const bars = ".gx-main, .gx-sidebar > header, .gx-side-head, .gx-sign-in, .gx-talk-head";

function Frame() {
  useLayoutEffect(() => {
    document.documentElement.dataset.frame = "mac";
  }, []);
  useEffect(() => {
    let current = true;
    const read = () =>
      void desktopWindowState().then(
        (state) => {
          if (current)
            document.documentElement.toggleAttribute(
              "data-full",
              state === "fullscreen",
            );
        },
        () => {},
      );
    const press = (event: MouseEvent) => {
      const { target } = event;
      const line =
        parseFloat(getComputedStyle(document.documentElement).fontSize) * 3.2;
      if (
        event.button !== 0 ||
        event.clientY > line ||
        !(target instanceof Element) ||
        !target.closest(bars) ||
        target.closest(quiet)
      )
        return;
      event.preventDefault();
      run(event.detail === 2 ? "toggle-maximize" : "drag");
    };
    read();
    window.addEventListener("resize", read);
    window.addEventListener("mousedown", press);
    return () => {
      current = false;
      window.removeEventListener("resize", read);
      window.removeEventListener("mousedown", press);
    };
  }, []);
  return null;
}

export function WindowControls() {
  if (!isDesktopMenuHost()) return null;
  return isMac ? <Frame /> : <Controls />;
}
