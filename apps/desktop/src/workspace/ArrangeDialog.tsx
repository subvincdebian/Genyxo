import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { usePreferences } from "./preferences-context";
import { Button, Dialog, Icon, type IconName } from "./ui";

const height = 44;
type Drag<T extends string> = Readonly<{
  id: T;
  from: number;
  to: number;
  offset: number;
  settling: boolean;
}>;

export function ArrangeDialog<T extends string>({
  title,
  note,
  items,
  onSave,
  onClose,
  ...initial
}: {
  title: string;
  note: string;
  items: Readonly<Record<T, Readonly<{ icon: IconName; label: string }>>>;
  order: readonly T[];
  hidden: readonly T[];
  onSave: (order: readonly T[], hidden: ReadonlySet<T>) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [order, setOrder] = useState(initial.order);
  const [hidden, setHidden] = useState<ReadonlySet<T>>(
    () => new Set(initial.hidden),
  );
  const [drag, setDrag] = useState<Drag<T> | null>(null);
  const [said, setSaid] = useState("");
  const list = useRef<HTMLUListElement>(null);

  const place = (id: T, to: number) => {
    setOrder((current) => {
      const next = current.filter((item) => item !== id);
      next.splice(to, 0, id);
      return next;
    });
    setSaid(`${items[id].label}: ${to + 1} / ${order.length}`);
  };
  const toggle = (id: T) =>
    setHidden((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const start = (event: ReactPointerEvent<HTMLButtonElement>, id: T) => {
    if (event.button !== 0 || drag) return;
    const handle = event.currentTarget;
    const from = order.indexOf(id);
    const top = event.clientY;
    let to = from;
    handle.setPointerCapture(event.pointerId);
    setDrag({ id, from, to, offset: 0, settling: false });
    const move = (next: PointerEvent) => {
      const offset = Math.min(
        (order.length - 1 - from) * height,
        Math.max(-from * height, next.clientY - top),
      );
      to = from + Math.round(offset / height);
      setDrag({ id, from, to, offset, settling: false });
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      setDrag({ id, from, to, offset: (to - from) * height, settling: true });
      setTimeout(() => {
        setDrag(null);
        if (to !== from) place(id, to);
      }, 180);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  const key = (event: KeyboardEvent<HTMLButtonElement>, id: T) => {
    const step =
      event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    const to = order.indexOf(id) + step;
    if (to < 0 || to >= order.length) return;
    place(id, to);
    requestAnimationFrame(() =>
      list.current
        ?.querySelector<HTMLElement>(`[data-handle="${id}"]`)
        ?.focus(),
    );
  };
  const shift = (index: number) => {
    if (!drag) return 0;
    if (index === drag.from) return drag.offset;
    if (index > drag.from && index <= drag.to) return -height;
    if (index < drag.from && index >= drag.to) return height;
    return 0;
  };

  return (
    <Dialog title={title} className="gx-sidebar-editor" onClose={onClose}>
      {(close) => (
        <>
          <p className="gx-note">{note}</p>
          <ul ref={list} data-dragging={drag ? "" : undefined}>
            {order.map((id, index) => (
              <li
                key={id}
                data-lifted={drag?.id === id || undefined}
                data-settling={(drag?.id === id && drag.settling) || undefined}
                style={{ transform: `translateY(${shift(index)}px)` }}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={!hidden.has(id)}
                  className="gx-sidebar-toggle"
                  onClick={() => toggle(id)}
                >
                  <span className="gx-check" aria-hidden="true">
                    <Icon name="check" />
                  </span>
                  <Icon name={items[id].icon} />
                  <span>{items[id].label}</span>
                </button>
                <button
                  type="button"
                  data-handle={id}
                  className="gx-icon-button gx-sidebar-handle"
                  aria-label={t(
                    `Move: ${items[id].label}`,
                    `Переместить: ${items[id].label}`,
                  )}
                  onPointerDown={(event) => start(event, id)}
                  onKeyDown={(event) => key(event, id)}
                >
                  <Icon name="grip" />
                </button>
              </li>
            ))}
          </ul>
          <span className="gx-hidden" aria-live="polite">
            {said}
          </span>
          <footer className="gx-dialog-actions">
            <Button
              tone="primary"
              onClick={() => {
                onSave(order, hidden);
                close();
              }}
            >
              {t("Done", "Готово")}
            </Button>
          </footer>
        </>
      )}
    </Dialog>
  );
}
