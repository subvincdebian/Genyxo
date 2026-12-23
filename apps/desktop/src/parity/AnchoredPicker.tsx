import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "../p02/controls";
type Slots = { close: () => void };
export function AnchoredPicker({
  title,
  label,
  children,
}: {
  title: string;
  label: string;
  children: (slots: Slots) => ReactNode;
}) {
  const [open, expand] = useState(false);
  const host = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLElement>(null);
  const id = useId();
  function close() {
    expand(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    const el = content.current;
    if (!el) return;
    const initial = el.querySelector<HTMLElement>(
      "[data-initial],button:not(:disabled)",
    );
    (initial ?? el).focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !host.current?.contains(event.target))
        expand(false);
    };
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [open]);
  return (
    <div
      className="web-model-anchor"
      ref={host}
      onBlur={(e) => {
        if (
          e.relatedTarget instanceof Node &&
          !e.currentTarget.contains(e.relatedTarget)
        )
          expand(false);
      }}
    >
      <button
        className="web-model-trigger"
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => expand(!open)}
      >
        <Icon name="model" />
        <span>{label}</span>
        <Icon name="down" />
      </button>
      {open && (
        <section
          className="web-model-popover"
          id={id}
          ref={content}
          tabIndex={-1}
          role="dialog"
          aria-label={title}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        >
          <strong>{title}</strong>
          {children({ close })}
        </section>
      )}
    </div>
  );
}
