"use client";
import { Spinner } from "@/shared/ui/Spinner";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type FormHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { isWorkspaceSignInError, workspaceRequest, useWorkspace } from "@/features/workspace";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceDialog, WorkspaceIcon, WorkspaceTooltip } from "@/shared/ui/workspace";
import { pageCopy } from "../model/page-copy";
import "./workspace-pages.css";

export type Id = string | number;
export function tabKeys(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const current = tabs.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  event.preventDefault();
  const index = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[index]?.focus(); tabs[index]?.click();
}
export type CatalogTab = "all" | "plugins" | "skills";
export function CatalogHeader({ current, onTab, children }: { current: CatalogTab; onTab: (tab: CatalogTab) => void; children: ReactNode }) {
  const l = useLabels();
  const tabs: readonly [CatalogTab, string][] = [["all", l("all", "All")], ["plugins", l("connectors", "Connectors")], ["skills", l("skills", "Skills")]];
  return <header className="wp-catalog-heading"><div className="wp-tabs wp-main-tabs" role="tablist" onKeyDown={tabKeys} aria-label={l("catalogType", "Catalog type")}>{tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={current === id} tabIndex={current === id ? 0 : -1} onClick={() => onTab(id)}>{label}</button>)}</div><div className="wp-catalog-actions">{children}</div></header>;
}
export const jsonBody =(body: unknown, method = "POST"): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export function useLabels() { const { t, lang } = useLanguage(); return useCallback((key: string, fallback: string) => pageCopy[lang]?.[key] || t(`workspace.${key}`, fallback), [t, lang]); }
export function useResource<T>(path: string) {
  const [state, setState] = useState<{ data: T | null; error: string; loading: boolean }>({ data: null, error: "", loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      setState({ data: null, error: "", loading: true });
      return workspaceRequest<T>(path, { signal: controller.signal }).then((data) => {
        if (!controller.signal.aborted) setState({ data, error: "", loading: false });
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ data: null, error: error instanceof Error ? error.message : "Unable to load data", loading: false });
      });
    });
    return () => controller.abort();
  }, [path, revision]);
  return { ...state, reload: useCallback(() => setRevision((value) => value + 1), []) };
}
export function useAction(onSuccess?: () => void) {
  const { notify } = useWorkspace();
  const l = useLabels();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const run = async (action: () => Promise<unknown>, announce = true) => {
    if (running.current) return false;
    running.current = true; setBusy(true); setError("");
    try { await action(); onSuccess?.(); if (announce) notify(l("saved", "Saved")); return true; }
    catch (error) { setError(error instanceof Error ? error.message : l("saveError", "Unable to save changes")); return false; }
    finally { running.current = false; setBusy(false); }
  };
  return { busy, error, run };
}
export function useQueryState<T extends string>(key: string, initial: T, allowed?: readonly T[]) {
  const search = useSyncExternalStore(subscribeQuery, () => window.location.search, () => "");
  const found = new URLSearchParams(search).get(key) as T | null;
  const value = found !== null && (!allowed || allowed.includes(found)) ? found : initial;
  const change = useCallback((next: T) => {
    const url = new URL(window.location.href);
    if (next === initial) url.searchParams.delete(key); else url.searchParams.set(key, next);
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, [key, initial]);
  return [value, change] as const;
}
const scrolls = new Map<string, number>();
let returning = false;
const scroller = () => {
  let element = document.querySelector<HTMLElement>(".workspace-route-content");
  while (element && element.scrollHeight <= element.clientHeight + 1) element = element.parentElement;
  return element ?? document.documentElement;
};
const trail: string[] = [];
export const cameFrom = (prefix: string) => Boolean(trail.at(-2)?.startsWith(prefix));
export function useScrollReturn(key: string, ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    if (trail.at(-2) === key) trail.pop();
    else if (trail.at(-1) !== key) trail.push(key);
    const top = returning ? scrolls.get(key) : 0;
    returning = false;
    if (top) requestAnimationFrame(() => scroller().scrollTo({ top, behavior: "instant" }));
    scrolls.set(key, top || 0);
    const page = window.location.pathname;
    const save = () => { if (window.location.pathname === page) scrolls.set(key, scroller().scrollTop); };
    document.addEventListener("scroll", save, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", save, { capture: true });
  }, [key, ready]);
}
export function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return <button type="button" className="gx-back" onClick={() => { returning = true; onBack(); }}><WorkspaceIcon name="arrow-left" size={18} />{label}</button>;
}
const subscribeQuery = (callback: () => void) => { window.addEventListener("popstate", callback); return () => window.removeEventListener("popstate", callback); };
export function usePageQuery() {
  const search = useSyncExternalStore(subscribeQuery, () => window.location.search, () => "");
  const setQuery = (values: Record<string, string | null>) => {
    const url = new URL(window.location.href);
    Object.entries(values).forEach(([key, value]) => { if (value) url.searchParams.set(key, value); else url.searchParams.delete(key); });
    window.history.pushState(null, "", url); window.dispatchEvent(new PopStateEvent("popstate"));
  };
  return [new URLSearchParams(search), setQuery] as const;
}
export function Search({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const l = useLabels();
  const [draft, setDraft] = useState(value);
  const [composing, setComposing] = useState(false);
  useEffect(() => {
    if (composing || draft === value) return;
    const timer = setTimeout(() => onChange(draft), 300);
    return () => clearTimeout(timer);
  }, [draft, composing, value, onChange]);
  return <div className="wp-search"><WorkspaceIcon name="search" size={18} /><input type="search" aria-label={label} placeholder={label} value={draft} onChange={(event) => setDraft(event.target.value)} onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} />{draft && <WorkspaceTooltip label={l("clearSearch", "Clear search")} side="bottom"><button type="button" aria-label={l("clearSearch", "Clear search")} onClick={() => { setDraft(""); onChange(""); }}><WorkspaceIcon name="close" size={16} /></button></WorkspaceTooltip>}</div>;
}
export function SearchButton({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [mode, setMode] = useState<"closed" | "click" | "key">(value ? "key" : "closed");
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = mode !== "closed";
  useEffect(() => { if (open) box.current?.querySelector("input")?.focus(); }, [open]);
  useEffect(() => {
    const find = (event: globalThis.KeyboardEvent) => {
      if (event.code !== "KeyF" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || document.querySelector("dialog[open]")) return;
      const input = box.current?.querySelector("input");
      if (input && input === document.activeElement) return;
      event.preventDefault();
      if (input) input.select(); else setMode("key");
    };
    document.addEventListener("keydown", find);
    return () => document.removeEventListener("keydown", find);
  }, []);
  if (!open) return <WorkspaceTooltip label={label} shortcut="Ctrl+F" side="bottom"><button ref={button} type="button" className="lb-icon" aria-label={label} onClick={() => setMode("click")}><WorkspaceIcon name="search" size={20} /></button></WorkspaceTooltip>;
  return <div ref={box} className="lb-search" data-motion={mode === "click" || undefined}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.querySelector("input")?.value) { if (value) onChange(""); setMode("closed"); } }}
    onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation();
      onChange(""); setMode("closed");
      requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
    }}><Search value={value} onChange={onChange} label={label} /></div>;
}
const PINS = { task: [], plugin: [], skill: [] };
export function usePins(kind: "task" | "plugin" | "skill") {
  const { notify } = useWorkspace();
  const l = useLabels();
  const [pins, setPins] = useState<Record<string, readonly string[]>>(PINS);
  useEffect(() => {
    const controller = new AbortController();
    workspaceRequest<Record<string, readonly string[]>>("pins", { signal: controller.signal }).then((data) => { if (!controller.signal.aborted) setPins({ ...PINS, ...data }); }, () => undefined);
    return () => controller.abort();
  }, []);
  const list = pins[kind];
  const has = (id: Id) => list.includes(String(id));
  const toggle = (id: Id) => {
    const key = String(id), pinned = !has(id);
    const mark = (on: boolean) => setPins((now) => ({ ...now, [kind]: [...now[kind].filter((item) => item !== key), ...(on ? [key] : [])] }));
    mark(pinned);
    void workspaceRequest("pins", jsonBody({ kind, id: key, pinned }, "PATCH")).catch((error: unknown) => { mark(!pinned); notify(error instanceof Error ? error.message : l("saveError", "Unable to save changes"), "error"); });
  };
  const first = <T,>(items: readonly T[], id: (item: T) => Id) => [...items.filter((item) => has(id(item))), ...items.filter((item) => !has(id(item)))];
  return { has, toggle, first };
}
export function ResourceState({ loading, error, retry, empty, emptyTitle, emptyText, icon = "folder", skeleton }: { skeleton: ReactNode; loading: boolean; error: string; retry: () => void; empty?: boolean; emptyTitle?: string; emptyText?: string; icon?: string }) {
  const l = useLabels();
  if (error && isWorkspaceSignInError(error)) return <div className="wp-state"><span className="gx-state-icon"><WorkspaceIcon name="lock" size={28} /></span><h2>{l("signInTitle", "Sign in to open your workspace")}</h2><p>{l("signInText", "Your chats, files, plugins and schedules are saved to your Genyxo account.")}</p><div className="gx-state-actions"><Link className="gx-btn gx-btn-primary" href="/sign-in">{l("signIn", "Sign in")}</Link><Link className="gx-btn" href="/sign-in?mode=signup">{l("signUp", "Create account")}</Link></div></div>;
  if (loading) return <>{skeleton}</>;
  if (error) return <div className="wp-state" role="alert"><p>{error}</p><button onClick={retry}>{l("retry", "Try again")}</button></div>;
  if (empty) return <div className="wp-state"><span className="gx-state-icon"><WorkspaceIcon name={icon} size={28} /></span><h2>{emptyTitle || l("empty", "Nothing here yet")}</h2><p>{emptyText || l("emptyHint", "Create something to get started.")}</p></div>;
  return null;
}
export function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="wp-field"><span>{label}</span>{children}</label>; }
export function Form({ children, onSubmit, ...props }: FormHTMLAttributes<HTMLFormElement>) {
  const l = useLabels();
  const [errors, setErrors] = useState<string[]>([]);
  const errorId = useId();
  return <form {...props} noValidate onSubmit={(event) => {
    event.preventDefault();
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input,textarea,select"));
    const messages: string[] = [];
    let first: HTMLElement | undefined;
    for (const control of controls) {
      const missing = control.required && !control.value.trim();
      const invalid = !control.disabled && (missing || !control.checkValidity());
      control.setAttribute("aria-invalid", String(invalid));
      if (invalid) {
        first ||= control;
        control.setAttribute("aria-describedby", errorId);
        const label = control.closest("label")?.querySelector("span")?.textContent || control.name;
        messages.push(`${label}: ${missing ? l("requiredField", "This field is required.") : l("invalidField", "Enter a valid value.")}`);
      } else if (control.getAttribute("aria-describedby") === errorId) control.removeAttribute("aria-describedby");
    }
    setErrors(messages);
    if (first) { first.focus(); return; }
    onSubmit?.(event);
  }}>{errors.length > 0 && <div id={errorId} className="wp-error" role="alert">{errors.map((message, index) => <p key={index}>{message}</p>)}</div>}{children}</form>;
}
export function FormFooter({ busy, error, onClose }: { busy: boolean; error: string; onClose: () => void }) {
  const l = useLabels();
  return <>{error && <p className="wp-error" role="alert">{error}</p>}<div className="wp-form-actions"><button type="button" onClick={onClose} disabled={busy}>{l("cancel", "Cancel")}</button><button className="wp-primary" type="submit" disabled={busy} aria-busy={busy} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>{busy ? <><Spinner size="sm" />{l("saving", "Saving…")}</> : l("save", "Save")}</button></div></>;
}
export function ConfirmDelete({ title, name, message, onClose, onDelete }: { title?: string; name: string; message?: string; onClose: () => void; onDelete: () => Promise<unknown> }) {
  const l = useLabels(); const action = useAction(onClose);
  return <WorkspaceDialog title={title || l("delete", "Delete")} onClose={onClose}><p className="wp-confirm">{message || l("deleteConfirm", "Delete this item? This cannot be undone.")} <strong>{name}</strong></p>{action.error && <p role="alert" className="wp-error">{action.error}</p>}<div className="wp-form-actions"><button onClick={onClose} disabled={action.busy}>{l("cancel", "Cancel")}</button><button className="wp-danger" disabled={action.busy} aria-busy={action.busy} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }} onClick={() => void action.run(onDelete)}>{action.busy ? <><Spinner size="sm" />{l("deleting", "Deleting…")}</> : title || l("delete", "Delete")}</button></div></WorkspaceDialog>;
}
