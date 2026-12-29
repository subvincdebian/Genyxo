"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { workspaceRequest, useWorkspace } from "@/features/workspace";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceDialog, WorkspaceIcon, WorkspaceTooltip } from "@/shared/ui/workspace";
import { DIRECTORY_OFF, skillBody, skillQuery, type InstalledSkill, type SkillChoices, type SkillDetail, type SkillListing, type SkillPage, type SkillView } from "../model/skills";
import { RowsSkeleton, SkillSkeleton } from "./skeletons";
import { byName } from "./filter-menu";
import { SelectBox, type Selection } from "./selection";
import { Field, Form, jsonBody, ResourceState, useLabels, usePins, useResource } from "./page-tools";

const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export function SkillMark({ source }: { source: string }) {
  return <span className="pl-tile sk-mark" aria-hidden="true">{(source.match(/[\p{L}\p{N}]/u)?.[0] || "#").toLocaleUpperCase()}</span>;
}

function useInstalls() {
  const l = useLabels(); const { lang } = useLanguage();
  return (value: number | null) => value === null ? "" : `${new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 }).format(value)} ${l("skillInstalls", "installs")}`;
}

function useSkillPages(view: SkillView, query: string) {
  const l = useLabels();
  const [state, setState] = useState<{ items: SkillListing[]; hasMore: boolean; loading: boolean; error: string }>({ items: [], hasMore: false, loading: true, error: "" });
  const [request, setRequest] = useState({ page: 0, attempt: 0 });
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(query ? { query: skillQuery(query) } : { view, page: String(request.page) });
    workspaceRequest<SkillPage>(`skills/catalog?${params}`, { signal: controller.signal }).then(
      (data) => {
        if (controller.signal.aborted) return;
        const found = data.items || [];
        setState((current) => {
          const known = new Set(current.items.map((item) => item.id));
          return { items: request.page ? [...current.items, ...found.filter((item) => !known.has(item.id))] : found, hasMore: data.hasMore === true, loading: false, error: "" };
        });
      },
      (error: unknown) => { if (!controller.signal.aborted) setState((current) => ({ ...current, loading: false, error: message(error, l("skillsFailed", "Skills did not load")) })); },
    );
    return () => controller.abort();
  }, [view, query, request, l]);
  const load = (page: number) => { setState((current) => ({ ...current, loading: true, error: "" })); setRequest((current) => ({ page, attempt: current.attempt + 1 })); };
  return { ...state, retry: () => load(request.page), more: () => load(request.page + 1) };
}

export type SkillSort = "popular" | "installs" | "name";
const ORDERS: Readonly<Partial<Record<SkillSort, (first: SkillListing, second: SkillListing) => number>>> = {
  installs: (first, second) => (second.installs ?? 0) - (first.installs ?? 0),
  name: byName((skill) => skill.name),
};

export function SkillsDirectory({ view, query, added, onOpen, limit = Infinity, sort = "popular" }: { limit?: number; sort?: SkillSort; view: SkillView; query: string; added: ReadonlySet<string>; onOpen: (skill: SkillListing) => void }) {
  const l = useLabels();
  const { items: found, hasMore, loading, error, retry, more } = useSkillPages(view, query);
  const order = ORDERS[sort];
  const items = order ? found.toSorted(order) : found;
  if (error === DIRECTORY_OFF) return <div className="wp-state"><span className="gx-state-icon"><WorkspaceIcon name="sparkles" size={28} /></span><h2>{l("skillsOffTitle", "The skill catalog is not connected yet")}</h2><p>{l("skillsOffText", "You can still add a skill from GitHub or create your own.")}</p></div>;
  if (!items.length) return <ResourceState skeleton={<RowsSkeleton count={Math.min(limit, 8)} />} icon={query ? "search" : "sparkles"} loading={loading} error={error} retry={retry} empty emptyTitle={query ? l("noResults", "No results found") : l("noSkillsYet","No skills yet")} emptyText={query ? l("skillsSearchHint", "Try another word, or add a skill from GitHub.") : l("addFirstSkill","Add a skill from GitHub to get started.")} />;
  return <>
    <ul className="pl-list sk-list" aria-busy={loading}>{items.slice(0, limit).map((skill) => <SkillListingRow key={skill.id} skill={skill} mine={added.has(skill.id)} onOpen={onOpen} />)}</ul>
    {error && <p className="wp-error" role="alert">{error}</p>}
    {loading && <RowsSkeleton count={4} />}
    {hasMore && limit === Infinity && <button className="sk-more" disabled={loading} onClick={error ? retry : more}>{loading ? l("loading", "Loading") : l("loadMore", "Show more")}</button>}
  </>;
}

function SkillListingRow({ skill, mine, onOpen }: { skill: SkillListing; mine: boolean; onOpen: (skill: SkillListing) => void }) {
  const l = useLabels(); const installs = useInstalls();
  return <li className="pl-row">
    <button className="pl-row-main" onClick={() => onOpen(skill)}>
      <SkillMark source={skill.source} />
      <span className="pl-row-copy"><strong><span>{skill.name}</span></strong><span>{[skill.source, installs(skill.installs)].filter(Boolean).join(" · ")}</span></span>
      <span className="sk-state" data-added={mine || undefined}>{mine && <span className="wp-sr">{l("skillAdded", "Added")}</span>}<WorkspaceIcon name={mine ? "check" : "plus"} size={18} /></span>
    </button>
  </li>;
}

export function RecommendedSkills({ added, onOpen }: { added: ReadonlySet<string>; onOpen: (skill: SkillListing) => void }) {
  const l = useLabels();
  const { items } = useSkillPages("official", "");
  const shown = items.filter((skill) => !added.has(skill.id)).slice(0, 4);
  if (!shown.length) return null;
  return <section className="pl-section" aria-labelledby="sk-recommended"><h2 id="sk-recommended" className="pl-section-title">{l("recommended", "Recommended")}</h2><ul className="pl-list sk-list">{shown.map((skill) => <SkillListingRow key={skill.id} skill={skill} mine={false} onOpen={onOpen} />)}</ul></section>;
}

export function InstalledSkills({ skills, selection, pins, onOpen, onToggle }: { skills: InstalledSkill[]; selection: Selection; pins: ReturnType<typeof usePins>; onOpen: (skill: InstalledSkill) => void; onToggle: (skill: InstalledSkill, enabled: boolean) => void }) {
  const l = useLabels();
  return <ul className="pl-list sk-list">{skills.map((skill) => <li className="pl-row" key={skill.id}>
    <button className="pl-row-main" onClick={() => onOpen(skill)}><SkillMark source={skill.source} /><span className="pl-row-copy"><strong><span>{skill.name}</span></strong><span>{skill.description || skill.source}</span></span></button>
    <SelectBox id={skill.id} name={skill.name} selection={selection} />
    <WorkspaceTooltip label={pins.has(skill.id) ? l("unpin", "Unpin") : l("pin", "Pin")} side="bottom"><button className="pl-row-action sk-pin" aria-label={`${pins.has(skill.id) ? l("unpin", "Unpin") : l("pin", "Pin")}: ${skill.name}`} aria-pressed={pins.has(skill.id)} onClick={() => pins.toggle(skill.id)}><WorkspaceIcon name="pin" size={16} /></button></WorkspaceTooltip>
    <SkillSwitch name={skill.name} enabled={skill.enabled} label={l("skillUseInChats", "Use in chats")} onChange={(enabled) => onToggle(skill, enabled)} />
  </li>)}</ul>;
}

function SkillSwitch({ name, enabled, label, onChange }: { name: string; enabled: boolean; label: string; onChange: (enabled: boolean) => void }) {
  return <WorkspaceTooltip label={label} side="bottom"><button type="button" className="sk-switch" role="switch" aria-checked={enabled} aria-label={`${label}: ${name}`} onClick={() => onChange(!enabled)} /></WorkspaceTooltip>;
}

export function SkillDialog({ id, name, onClose, onChanged, onToggle }: { id: string; name: string; onClose: () => void; onChanged: () => void; onToggle: (id: string, enabled: boolean) => Promise<boolean> }) {
  const l = useLabels(); const workspace = useWorkspace(); const installs = useInstalls();
  const detail = useResource<SkillDetail>(`skills/item?id=${encodeURIComponent(id)}`);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const skill = detail.data; const on = enabled ?? skill?.enabled ?? false;
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true); setError("");
    try { await work(); workspace.notify(done); onChanged(); onClose(); }
    catch (failure) { setError(message(failure, l("saveError", "Unable to save changes"))); setBusy(false); }
  };
  const install = (item: SkillDetail) => run(() => workspaceRequest("skills", jsonBody({ id: item.id, hash: item.hash, accepted: item.safety !== "safe" })), `${item.name}: ${item.installed ? l("skillUpdated", "updated") : l("skillReady", "added, Genyxo will use it when it fits")}`);
  const tryNow = (item: SkillDetail) => {
    onClose(); workspace.startNewChat();
    requestAnimationFrame(() => document.dispatchEvent(new CustomEvent("genyxo:composer-draft", { detail: { text: l("skillDraft", "Use the “{name}” skill: ").replace("{name}", item.name) } })));
  };
  const toggle = async (item: SkillDetail) => { const next = !on; setEnabled(next); if (!await onToggle(item.id, next)) setEnabled(!next); };
  return <WorkspaceDialog title={skill?.name || name} onClose={onClose} wide className="sk-dialog">
    {!skill ? <ResourceState skeleton={<SkillSkeleton />} loading={detail.loading} error={detail.error} retry={detail.reload} /> : <>
      <p className="sk-meta"><a href={skill.url} target="_blank" rel="noopener noreferrer">{skill.source}<WorkspaceIcon name="external" size={13} /></a>{skill.installs !== null && <span>{installs(skill.installs)}</span>}</p>
      {skill.description && <p className="sk-about">{skill.description}</p>}
      <Safety skill={skill} />
      {skill.partial && <p className="sk-note">{l("skillPartial", "Works partially: Genyxo follows its instructions but does not run its scripts.")}</p>}
      {skill.updateAvailable && <p className="sk-note" role="status">{l("skillUpdateReady", "The author changed this skill. Read the new text below before you update.")}</p>}
      <div className="sk-text" tabIndex={0} role="region" aria-label={l("instructions", "Instructions")}>{skillBody(skill.text)}</div>
      {skill.files.length > 1 && <details className="sk-files"><summary>{l("skillFiles", "Other files")} · {skill.files.length - 1}</summary><ul>{skill.files.slice(1).map((file) => <li key={file.path}>{file.path}</li>)}</ul></details>}
      {error && <p className="wp-error" role="alert">{error}</p>}
      <div className="sk-actions">
        {skill.installed ? <>
          <SkillSwitch name={skill.name} enabled={on} label={l("skillUseInChats", "Use in chats")} onChange={() => void toggle(skill)} />
          <span className="sk-switch-label" aria-hidden="true">{l("skillUseInChats", "Use in chats")}</span>
          <button className="sk-quiet sk-danger" disabled={busy} onClick={() => void run(() => workspaceRequest(`skills?id=${encodeURIComponent(skill.id)}`, { method: "DELETE" }), `${skill.name}: ${l("skillRemoved", "removed")}`)}>{l("skillRemove", "Remove")}</button>
          {skill.updateAvailable && skill.safety !== "danger" ? <button className="wp-primary" disabled={busy} onClick={() => void install(skill)}>{l("skillUpdate", "Update")}</button> : <button className="wp-primary" disabled={!on} onClick={() => tryNow(skill)}>{l("skillTry", "Try in chat")}</button>}
        </> : skill.safety !== "danger" && <button className="wp-primary" disabled={busy} onClick={() => void install(skill)}>{skill.safety === "safe" ? l("add", "Add") : l("skillAddAnyway", "I trust it, add")}</button>}
      </div>
    </>}
  </WorkspaceDialog>;
}

function Safety({ skill }: { skill: SkillDetail }) {
  const l = useLabels();
  const text = {
    safe: l("skillSafe", "Passed the security checks"),
    caution: l("skillCaution", "The security checks have remarks. Read the text before you add it."),
    danger: l("skillDanger", "The security checks found this skill dangerous, so it cannot be added."),
    unchecked: l("skillUnchecked", "Nobody has checked this skill yet. Add it only if you trust the author."),
  }[skill.safety];
  return <div className="sk-safety" data-safety={skill.safety}><WorkspaceIcon name={skill.safety === "safe" ? "check" : "info"} size={17} /><div><p>{text}</p>{skill.safety !== "safe" && skill.audits.some((audit) => audit.status !== "pass") && <ul>{skill.audits.filter((audit) => audit.status !== "pass").map((audit) => <li key={audit.provider}>{audit.provider}{audit.summary ? `: ${audit.summary}` : ""}</li>)}</ul>}{skill.safety === "safe" && skill.audits.length > 0 && <small>{skill.audits.map((audit) => audit.provider).join(", ")}</small>}</div></div>;
}

export function GithubSkillDialog({ onClose, onFound }: { onClose: () => void; onFound: (skill: { id: string; name: string }) => void }) {
  const l = useLabels(); const [link, setLink] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [choices, setChoices] = useState<SkillChoices["choices"] | null>(null); const [filter, setFilter] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!link.trim() || busy) return;
    const current = new AbortController(); controller.current = current; setBusy(true); setError("");
    try {
      const found = await workspaceRequest<SkillDetail | SkillChoices>(`skills/item?link=${encodeURIComponent(link.trim())}`, { signal: current.signal });
      if ("choices" in found) setChoices(found.choices); else onFound(found);
    } catch (failure) { if (!current.signal.aborted) setError(message(failure, l("skillsFailed", "Skills did not load"))); }
    if (!current.signal.aborted) setBusy(false);
  };
  const shown = choices?.filter((choice) => choice.id.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  return <WorkspaceDialog title={choices ? l("skillChoose", "Choose a skill") : l("skillFromGithub", "Add from GitHub")} onClose={onClose}>
    {choices ? <>{choices.length > 8 && <div className="wp-form"><Field label={l("searchSkills", "Search skills")}><input autoFocus value={filter} onChange={(event) => setFilter(event.target.value)} /></Field></div>}<ul className="sk-choices">{shown?.map((choice) => <li key={choice.id}><button onClick={() => onFound(choice)}>{choice.name}<WorkspaceIcon name="chevron" size={15} /></button></li>)}</ul></>
      : <Form noValidate className="wp-form" onSubmit={(event) => void submit(event)}><Field label={l("skillLink", "Link to a public repository or skill folder")}><input autoFocus type="url" value={link} maxLength={600} placeholder="https://github.com/anthropics/skills" onChange={(event) => setLink(event.target.value)} /></Field>{error && <p className="wp-error" role="alert">{error}</p>}<div className="wp-form-actions"><button type="button" onClick={onClose}>{l("cancel", "Cancel")}</button><button type="submit" className="wp-primary" disabled={busy || !link.trim()}>{busy ? l("loading", "Loading") : l("skillFind", "Find")}</button></div></Form>}
  </WorkspaceDialog>;
}
