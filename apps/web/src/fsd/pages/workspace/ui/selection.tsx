"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useWorkspace } from "@/features/workspace";
import { useUndo } from "@/shared/lib/use-undo";
import { UndoBar } from "@/shared/ui/UndoBar";
import { WorkspaceIcon, WorkspaceTooltip } from "@/shared/ui/workspace";
import { useLabels, type Id } from "./page-tools";
import styles from "./selection.module.css";

type Item = Readonly<{ id: Id }>;
const NONE: ReadonlySet<Id> = new Set();

export function useSelection<T extends Item>(all: T[]) {
  const l = useLabels();
  const { notify } = useWorkspace();
  const undo = useUndo();
  const [ids, setIds] = useState<ReadonlySet<Id>>(NONE);
  const [hidden, setHidden] = useState<ReadonlySet<Id>>(NONE);
  const items = hidden.size ? all.filter((item) => !hidden.has(item.id)) : all;
  const chosen = items.filter((item) => ids.has(item.id));
  const active = chosen.length > 0;
  const clear = () => setIds(NONE);

  useEffect(() => {
    if (!active) return;
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open], [role=menu]")) return;
      setIds(NONE);
    };
    document.addEventListener("keydown", leave);
    return () => document.removeEventListener("keydown", leave);
  }, [active]);

  const each = async (targets: readonly T[], work: (item: T) => Promise<unknown>) => {
    const outcome = await Promise.allSettled(targets.map(work));
    const failed = targets.filter((_, index) => outcome[index].status === "rejected");
    if (failed.length) notify(l("bulkFailed", "Some items were not changed: {count}").replace("{count}", String(failed.length)), "error");
    return failed;
  };
  const show = (targets: readonly T[]) => setHidden((now) => {
    const next = new Set(now);
    targets.forEach((item) => next.delete(item.id));
    return next;
  });
  const remove = (targets: readonly T[], work: (item: T) => Promise<unknown>, after: () => unknown) => {
    setHidden((now) => new Set([...now, ...targets.map((item) => item.id)]));
    clear();
    undo.run({
      label: l("deletedCount", "Deleted: {count}").replace("{count}", String(targets.length)),
      commit: () => void each(targets, work).then((failed) => {
        show(failed);
        after();
      }),
      revert: () => show(targets),
    });
  };

  return {
    items,
    chosen,
    has: (id: Id) => ids.has(id),
    toggle: (id: Id) => setIds((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    }),
    all: (targets: readonly T[]) => setIds(new Set(targets.map((item) => item.id))),
    clear,
    each,
    remove,
    undo,
  };
}

export type Selection = Readonly<{ chosen: readonly Item[]; has: (id: Id) => boolean; toggle: (id: Id) => void; clear: () => void; undo: ReturnType<typeof useUndo> }>;

export function SelectBox({ id, name, selection }: { id: Id; name: string; selection: Selection }) {
  const l = useLabels();
  return <button type="button" role="checkbox" className={styles.check} data-active={selection.chosen.length > 0 || undefined} aria-checked={selection.has(id)} aria-label={`${l("select", "Select")} ${name}`} onClick={() => selection.toggle(id)}><WorkspaceIcon name="check" size={14} /></button>;
}

export function SelectionBar({ selection, onAll, children }: { selection: Selection; onAll: () => void; children: ReactNode }) {
  const l = useLabels();
  const label = `${l("selected", "Selected")}: ${selection.chosen.length}`;
  return <>
    {selection.chosen.length > 0 && <div className="lb-selection" role="toolbar" aria-label={label}>
      <span aria-live="polite">{label}</span>
      <BarAction icon="list" label={l("selectAll", "Select all")} onClick={onAll} />
      {children}
      <WorkspaceTooltip label={l("clearSelection", "Clear selection")} side="top"><button type="button" className="lb-icon" aria-label={l("clearSelection", "Clear selection")} onClick={selection.clear}><WorkspaceIcon name="close" size={17} /></button></WorkspaceTooltip>
    </div>}
    <UndoBar state={selection.undo} />
  </>;
}

export function BarAction({ icon, label, danger, onClick }: { icon: string; label: string; danger?: boolean; onClick: () => void }) {
  return <button type="button" className={`lb-bar${danger ? " lb-danger" : ""}`} onClick={onClick}><WorkspaceIcon name={icon} size={17} />{label}</button>;
}

export const DELETE: RequestInit = { method: "DELETE", keepalive: true };
