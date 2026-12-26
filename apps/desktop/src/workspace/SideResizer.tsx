import { useCallback, useEffect, useRef, useState } from "react";
import { usePreferences } from "./preferences-context";

const key = "genyxo.desktop.side-width.v1";
const smallest = 320;
const step = 32;

const stageOf = (element: HTMLElement | null) => element?.parentElement ?? null;

function apply(stage: HTMLElement | null, width: number | null) {
  if (width === null) stage?.style.removeProperty("--side-width");
  else stage?.style.setProperty("--side-width", `${width}px`);
}

export function SideResizer() {
  const { t } = usePreferences();
  const handle = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [width, setWidth] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem(key));
    return saved >= smallest ? saved : null;
  });
  useEffect(() => apply(stageOf(handle.current), width), [width]);

  const resize = useCallback((next: number) => {
    const stage = stageOf(handle.current);
    if (!stage) return;
    const largest = Math.max(smallest, stage.clientWidth - 352);
    const value = Math.round(Math.min(largest, Math.max(smallest, next)));
    setWidth(value);
    localStorage.setItem(key, String(value));
  }, []);
  const shown = () => {
    const stage = stageOf(handle.current);
    return stage?.querySelector(".gx-side")?.clientWidth ?? smallest;
  };

  return (
    <div
      ref={handle}
      className="gx-side-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("Panel width", "Ширина панели")}
      aria-valuemin={smallest}
      aria-valuenow={width ?? undefined}
      tabIndex={0}
      data-dragging={dragging || undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const stage = stageOf(event.currentTarget);
        if (dragging && stage)
          resize(stage.getBoundingClientRect().right - event.clientX);
      }}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={() => {
        localStorage.removeItem(key);
        setWidth(null);
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        resize(shown() + (event.key === "ArrowLeft" ? step : -step));
      }}
    />
  );
}
