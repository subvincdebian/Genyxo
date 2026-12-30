import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { usePreferences } from "./preferences-context";
import type { SidePlace } from "./side-tabs";

const step = 32;
const axes = {
  width: { key: "genyxo.desktop.side-width.v1", least: 320, rest: 352 },
  height: { key: "genyxo.desktop.side-height.v1", least: 192, rest: 256 },
} as const;

const stageOf = (element: HTMLElement | null) => element?.parentElement ?? null;

export function SideResizer({ at }: { at: SidePlace }) {
  const { t } = usePreferences();
  const handle = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const upright = at === "left" || at === "right";
  const axis = upright ? "width" : "height";
  const { key, least, rest } = axes[axis];
  const [size, setSize] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem(key));
    return saved >= least ? saved : null;
  });
  useLayoutEffect(() => {
    const style = stageOf(handle.current)?.style;
    if (size === null) style?.removeProperty(`--side-${axis}`);
    else style?.setProperty(`--side-${axis}`, `${size}px`);
  }, [axis, size]);

  const resize = useCallback(
    (next: number) => {
      const stage = stageOf(handle.current);
      if (!stage) return;
      const room = axis === "width" ? stage.clientWidth : stage.clientHeight;
      const largest = Math.max(least, room - rest);
      const value = Math.round(Math.min(largest, Math.max(least, next)));
      setSize(value);
      localStorage.setItem(key, String(value));
    },
    [axis, key, least, rest],
  );
  const shown = () => {
    const panel = stageOf(handle.current)?.querySelector<HTMLElement>(
      ".gx-side",
    );
    if (!panel) return least;
    if (at === "top") return panel.offsetTop + panel.offsetHeight;
    return upright ? panel.clientWidth : panel.clientHeight;
  };
  const [grow, shrink] = {
    right: ["ArrowLeft", "ArrowRight"],
    left: ["ArrowRight", "ArrowLeft"],
    bottom: ["ArrowUp", "ArrowDown"],
    top: ["ArrowDown", "ArrowUp"],
  }[at];

  return (
    <div
      ref={handle}
      className="gx-side-resizer"
      role="separator"
      aria-orientation={upright ? "vertical" : "horizontal"}
      aria-label={
        upright
          ? t("Panel width", "Ширина панели")
          : t("Panel height", "Высота панели")
      }
      aria-valuemin={least}
      aria-valuemax={Math.max(
        least,
        size ?? rest,
        upright ? window.innerWidth : window.innerHeight,
      )}
      aria-valuenow={size ?? rest}
      tabIndex={0}
      data-dragging={dragging || undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const stage = stageOf(event.currentTarget)?.getBoundingClientRect();
        if (!dragging || !stage) return;
        resize(
          {
            right: stage.right - event.clientX,
            left: event.clientX - stage.left,
            bottom: stage.bottom - event.clientY,
            top: event.clientY - stage.top,
          }[at],
        );
      }}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={() => {
        localStorage.removeItem(key);
        setSize(null);
      }}
      onKeyDown={(event) => {
        if (event.key !== grow && event.key !== shrink) return;
        event.preventDefault();
        resize(shown() + (event.key === grow ? step : -step));
      }}
    />
  );
}
