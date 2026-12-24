"use client";
import { Fragment, useState, type ReactNode } from "react";
import { WorkspaceIcon, WorkspaceMenu } from "@/shared/ui/workspace";
import type { Repeat } from "../model/scheduled-tasks";
import styles from "./TaskFields.module.css";

export const REPEATS: readonly Repeat[] = ["once", "daily", "weekdays", "weekly", "monthly"];
export type ChoiceOption<T extends string> = { value: T; label: string; icon?: ReactNode; group?: string; hint?: string };

export function Choice<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: readonly ChoiceOption<T>[]; onChange: (value: T) => void; disabled?: boolean }) {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const current = options.find((option) => option.value === value);
  return <>
    <button type="button" className={styles.choice} aria-label={`${label}: ${current?.label ?? value}`} aria-haspopup="menu" aria-expanded={Boolean(trigger)} disabled={disabled} onClick={(event) => setTrigger(trigger ? null : event.currentTarget)}>{current?.icon}<span>{current?.label ?? value}</span><WorkspaceIcon name="chevron-down" size={13} /></button>
    {trigger && <WorkspaceMenu trigger={trigger} placement="auto" className={styles.menu} onClose={() => setTrigger(null)}>
      {options.map((option, index) => <Fragment key={option.value}>
        {option.group && option.group !== options[index - 1]?.group && <p className={styles.group}>{option.group}</p>}
        <button type="button" role="menuitemradio" aria-checked={option.value === value} onClick={() => { setTrigger(null); onChange(option.value); }}>{option.icon}{option.label}{option.hint && <small>{option.hint}</small>}{option.value === value && <WorkspaceIcon name="check" size={15} />}</button>
      </Fragment>)}
    </WorkspaceMenu>}
  </>;
}

export function TaskSwitch({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return <button type="button" role="switch" className={styles.switch} aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} />;
}
