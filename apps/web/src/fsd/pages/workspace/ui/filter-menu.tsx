"use client";

import { useState } from "react";
import { WorkspaceIcon, WorkspaceMenu, WorkspaceTooltip } from "@/shared/ui/workspace";
import { useLabels } from "./page-tools";
import "./library-page.css";

export type FilterGroup = { id: string; label: string; changed: boolean; options: { label: string; checked: boolean; select: () => void }[] };

export function filterGroup<T extends string>(label: string, value: T, options: readonly (readonly [T, string])[], onChange: (value: T) => void): FilterGroup {
  return { id: label, label, changed: value !== options[0][0], options: options.map(([id, name]) => ({ label: name, checked: id === value, select: () => onChange(id) })) };
}
export const includesText = (needle: string, ...values: string[]) => values.join(" ").toLocaleLowerCase().includes(needle.trim().toLocaleLowerCase());
export const byName = <T,>(name: (item: T) => string) => (first: T, second: T) => name(first).localeCompare(name(second), undefined, { numeric: true, sensitivity: "base" });

export function FilterMenu({ groups }: { groups: readonly FilterGroup[] }) {
  const l = useLabels();
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const label = l("filter", "Filter");
  return <>
    <WorkspaceTooltip label={label} side="bottom"><button type="button" className={`lb-icon lb-filter${groups.some((group) => group.changed) ? " is-on" : ""}`} aria-label={label} aria-haspopup="menu" aria-expanded={Boolean(trigger)} onClick={(event) => setTrigger(trigger ? null : event.currentTarget)}><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 6h13M6 10h8M8.5 14h3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg></button></WorkspaceTooltip>
    {trigger && <WorkspaceMenu trigger={trigger} onClose={() => setTrigger(null)} className="lb-menu" placement="auto">
      {groups.map((group, index) => <div key={group.id} role="group" aria-label={group.label}>
        {index > 0 && <hr />}
        <p className="lb-menu-label" aria-hidden="true">{group.label}</p>
        {group.options.map((option) => <button key={option.label} type="button" role="menuitemradio" aria-checked={option.checked} onClick={() => { option.select(); setTrigger(null); }}>{option.label}{option.checked && <WorkspaceIcon name="check" size={16} />}</button>)}
      </div>)}
    </WorkspaceMenu>}
  </>;
}

export function NoMatches({ onReset }: { onReset: () => void }) {
  const l = useLabels();
  return <div className="wp-state pl-empty"><span className="gx-state-icon"><WorkspaceIcon name="search" size={26} /></span><h2>{l("noResults", "No results found")}</h2><p>{l("noMatchesHint", "Try another word or filter.")}</p><button type="button" onClick={onReset}>{l("resetFilters", "Reset")}</button></div>;
}
