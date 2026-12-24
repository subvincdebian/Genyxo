"use client";
import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { sidebarSections, type SidebarLayout, type SidebarSection } from "@/features/workspace";
import { prefersReducedMotion } from "@/shared/lib/motion";
import { WorkspaceDialog, WorkspaceIcon } from "@/shared/ui/workspace";
import styles from "./SidebarEditor.module.css";

const ROW = 48;
type Drag = { id: SidebarSection; from: number; to: number; offset: number; settling: boolean };

export function SidebarEditor({ layout, icons, name, copy, onSave, onClose }: {
  layout?: SidebarLayout;
  icons: Record<SidebarSection, string>;
  name: (id: SidebarSection) => string;
  copy: { title: string; hint: string; move: string; done: string };
  onSave: (layout: SidebarLayout) => void;
  onClose: () => void;
}) {
  const [order, setOrder] = useState(() => sidebarSections(layout).order);
  const [hidden, setHidden] = useState<ReadonlySet<SidebarSection>>(() => new Set(sidebarSections(layout).hidden));
  const [drag, setDrag] = useState<Drag | null>(null);
  const [said, setSaid] = useState("");
  const list = useRef<HTMLUListElement>(null);

  const place = (id: SidebarSection, to: number) => {
    setOrder((current) => {
      const next = current.filter((item) => item !== id);
      next.splice(to, 0, id);
      return next;
    });
    setSaid(`${name(id)}: ${to + 1} / ${order.length}`);
  };
  const toggle = (id: SidebarSection) => setHidden((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const start = (event: ReactPointerEvent<HTMLButtonElement>, id: SidebarSection) => {
    if (event.button !== 0 || drag) return;
    const handle = event.currentTarget;
    const from = order.indexOf(id);
    const top = event.clientY;
    let to = from;
    handle.setPointerCapture(event.pointerId);
    setDrag({ id, from, to, offset: 0, settling: false });
    const move = (next: PointerEvent) => {
      const offset = Math.min((order.length - 1 - from) * ROW, Math.max(-from * ROW, next.clientY - top));
      to = from + Math.round(offset / ROW);
      setDrag({ id, from, to, offset, settling: false });
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      const commit = () => { setDrag(null); if (to !== from) place(id, to); };
      if (prefersReducedMotion()) { commit(); return; }
      setDrag({ id, from, to, offset: (to - from) * ROW, settling: true });
      window.setTimeout(commit, 180);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  const key = (event: KeyboardEvent<HTMLButtonElement>, id: SidebarSection) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    const to = order.indexOf(id) + step;
    if (!step) return;
    event.preventDefault();
    if (to < 0 || to >= order.length) return;
    place(id, to);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-handle="${id}"]`)?.focus());
  };
  const shift = (index: number) => {
    if (!drag) return 0;
    if (index === drag.from) return drag.offset;
    if (index > drag.from && index <= drag.to) return -ROW;
    if (index < drag.from && index >= drag.to) return ROW;
    return 0;
  };

  return <WorkspaceDialog title={copy.title} onClose={onClose} className={styles.dialog}>
    <p className={styles.hint}>{copy.hint}</p>
    <ul ref={list} className={styles.list} data-dragging={drag ? "" : undefined}>
      {order.map((id, index) => <li key={id} className={styles.row} data-lifted={drag?.id === id && !drag.settling ? "" : undefined} data-settling={drag?.id === id && drag.settling ? "" : undefined} style={{ transform: `translateY(${shift(index)}px)` }}>
        <button type="button" role="checkbox" aria-checked={!hidden.has(id)} className={styles.toggle} onClick={() => toggle(id)}>
          <span className={styles.check} aria-hidden="true"><WorkspaceIcon name="check" size={13} /></span>
          <WorkspaceIcon name={icons[id]} size={18} />
          <span>{name(id)}</span>
        </button>
        <button type="button" data-handle={id} className={styles.handle} aria-label={`${copy.move}: ${name(id)}`} onPointerDown={(event) => start(event, id)} onKeyDown={(event) => key(event, id)}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="3.5" r="1.3" /><circle cx="10.5" cy="3.5" r="1.3" /><circle cx="5.5" cy="8" r="1.3" /><circle cx="10.5" cy="8" r="1.3" /><circle cx="5.5" cy="12.5" r="1.3" /><circle cx="10.5" cy="12.5" r="1.3" /></svg>
        </button>
      </li>)}
    </ul>
    <span className="ws-sr-only" aria-live="polite">{said}</span>
    <div className="ws-dialog-actions"><button type="button" className="ws-btn ws-sidebar-primary" onClick={() => { onSave({ order, hidden: order.filter((id) => hidden.has(id)) }); onClose(); }}>{copy.done}</button></div>
  </WorkspaceDialog>;
}
