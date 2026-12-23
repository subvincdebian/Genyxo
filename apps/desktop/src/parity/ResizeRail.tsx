import { useRef } from "react";
export const DEFAULT_RAIL = 280;
export const MIN_RAIL = 220;
export const MAX_RAIL = 480;
export function clampRail(width: number) {
  return Math.min(MAX_RAIL, Math.max(MIN_RAIL, Math.round(width)));
}
const key = "genyxo.desktop.rail-width.v1";
const collapsedKey = "genyxo.desktop.rail-collapsed.v1";
export function readExpandedRail() {
  try {
    return localStorage.getItem(collapsedKey) !== "yes";
  } catch {
    return true;
  }
}
export function saveExpandedRail(expanded: boolean) {
  try {
    localStorage.setItem(collapsedKey, expanded ? "no" : "yes");
  } catch {
    /* optional OS-local preference */
  }
}
export function readRail() {
  try {
    const value = localStorage.getItem(key);
    return value && /^\d{3}$/.test(value)
      ? clampRail(Number(value))
      : DEFAULT_RAIL;
  } catch {
    return DEFAULT_RAIL;
  }
}
export function saveRail(width: number) {
  try {
    localStorage.setItem(key, String(clampRail(width)));
  } catch {
    /* optional OS-local preference */
  }
}
export function ResizeRail({
  width,
  onWidth,
  label,
}: {
  width: number;
  onWidth: (width: number) => void;
  label: string;
}) {
  const drag = useRef<{ id: number; left: number; width: number } | null>(null);
  function resize(value: number) {
    onWidth(clampRail(value));
  }
  return (
    <div
      className="web-rail-resizer"
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={MIN_RAIL}
      aria-valuemax={MAX_RAIL}
      aria-valuenow={width}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, left: e.clientX, width };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d?.id === e.pointerId) resize(d.width + e.clientX - d.left);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onDoubleClick={() => resize(DEFAULT_RAIL)}
      onKeyDown={(e) => {
        const delta = e.shiftKey ? 32 : 16;
        const value =
          e.key === "ArrowLeft"
            ? width - delta
            : e.key === "ArrowRight"
              ? width + delta
              : e.key === "Home"
                ? MIN_RAIL
                : e.key === "End"
                  ? MAX_RAIL
                  : null;
        if (value !== null) {
          e.preventDefault();
          resize(value);
        }
      }}
    />
  );
}
