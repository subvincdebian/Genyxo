"use client";

import { useState, type FormEvent } from "react";
import { workspaceRequest, useWorkspace } from "@/features/workspace";
import { WorkspaceDialog, WorkspaceIcon, WorkspaceMenu, WorkspaceTooltip } from "@/shared/ui/workspace";
import type { InstalledSkill, SkillView } from "../model/skills";
import { CatalogHeader, ConfirmDelete, Field, Form, FormFooter, jsonBody, ResourceState, Search, tabKeys, useAction, useLabels, usePageQuery, usePins, useQueryState, useResource, useScrollReturn, type CatalogTab } from "./page-tools";
import { byName, FilterMenu, filterGroup, includesText, NoMatches } from "./filter-menu";
import { BarAction, DELETE, SelectBox, SelectionBar, useSelection } from "./selection";
import { GithubSkillDialog, InstalledSkills, RecommendedSkills, SkillDialog, SkillsDirectory, type SkillSort } from "./skills-directory";
import { RowsSkeleton } from "./skeletons";
import "./skills-page.css";

type Preset = { id: number; name: string; description: string; instructions: string; version: number; isPublic?: boolean; model?: string };
const VIEWS: readonly SkillView[] = ["popular", "trending", "official"];

export function SkillsCatalog({ onTab }: { onTab: (tab: CatalogTab) => void }) {
  const l = useLabels(); const workspace = useWorkspace(); const [query, setQuery] = usePageQuery();
  const scope = query.get("scope");
  const view = scope === "public" || scope === "personal" ? null : VIEWS.find((item) => item === scope) || "popular";
  const [search, setSearch] = useQueryState<string>("q", "");
  const [searchKey, setSearchKey] = useState(0);
  const [state, setState] = useQueryState<"all" | "on" | "off">("status", "all", ["all", "on", "off"]);
  const [sort, setSort] = useQueryState<"date" | "name">("sort", "date", ["date", "name"]);
  const [order, setOrder] = useQueryState<SkillSort>("order", "popular", ["popular", "installs", "name"]);
  useScrollReturn(`skills:${scope || "popular"}`, true);
  const presets = useResource<{ items: Preset[] }>("presets");
  const installed = useResource<{ items: InstalledSkill[] }>("skills");
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [addMenu, setAddMenu] = useState<HTMLElement | null>(null);
  const [github, setGithub] = useState(query.get("add") === "github");
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);
  const [presetEditor, setPresetEditor] = useState<Preset | "new" | null>(query.get("add") === "new" ? "new" : null);
  const [presetMenu, setPresetMenu] = useState<{ preset: Preset; x: number; y: number } | null>(null);
  const [deleting, setDeleting] = useState<Preset | null>(null);
  const [apply, setApply] = useState<Preset | null>(null);
  const action = useAction();
  const mutate = async (path: string, init?: RequestInit) => { const result = await workspaceRequest(path, init); presets.reload(); return result; };
  const needle = search.trim().toLocaleLowerCase();
  const matches = (item: { name: string; description: string }) => includesText(needle, item.name, item.description);
  const pins = usePins("skill");
  const ordered = <T extends { id: string | number; name: string }>(list: T[]) => pins.first(sort === "name" ? list.sort(byName((item) => item.name)) : list, (item) => item.id);
  const narrowed = Boolean(needle) || state !== "all";
  const selection = useSelection<{ id: string | number; name: string; enabled?: boolean }>([...(installed.data?.items || []), ...(presets.data?.items || [])]);
  const visible = new Set(selection.items.map((item) => item.id));
  const skills = (installed.data?.items || []).filter((skill) => visible.has(skill.id)).map((skill) => ({ ...skill, enabled: toggled[skill.id] ?? skill.enabled }));
  const mine = ordered(skills.filter((skill) => (state === "all" || skill.enabled === (state === "on")) && matches(skill)));
  const listed = state === "all" ? (presets.data?.items || []).filter((preset) => visible.has(preset.id)) : [];
  const own = ordered(listed.filter((preset) => !preset.isPublic && matches(preset)));
  const ready = ordered(listed.filter((preset) => preset.isPublic && matches(preset)));
  const toggle = async (id: string, enabled: boolean) => {
    setToggled((current) => ({ ...current, [id]: enabled }));
    try { await workspaceRequest("skills", jsonBody({ id, enabled }, "PATCH")); return true; }
    catch (error) { setToggled((current) => ({ ...current, [id]: !enabled })); workspace.notify(error instanceof Error ? error.message : l("saveError", "Unable to save changes"), "error"); return false; }
  };
  const applyPreset = async (preset: Preset, target: string) => {
    if (await action.run(async () => {
      if (target.startsWith("project:")) {
        const projectId = Number(target.slice(8)); await workspaceRequest(`projects/${projectId}`, jsonBody({ presetId: preset.id }, "PATCH"));
        await workspace.refresh(); workspace.startNewChat(projectId);
      } else if (target === "current" && workspace.selectedChatId) {
        await workspaceRequest(`conversations/${workspace.selectedChatId}/preset`, jsonBody({ presetId: preset.id })); workspace.selectChat(workspace.selectedChatId);
      } else workspace.startNewChat();
      document.dispatchEvent(new CustomEvent("genyxo:workspace-preset", { detail: { presetId: preset.id, name: preset.name } }));
    })) setApply(null);
  };
  const chosenSkills = skills.filter((skill) => selection.has(skill.id));
  const switchOn = !chosenSkills.every((skill) => skill.enabled);
  const removeChosen = () => selection.remove(selection.chosen, (item) => workspaceRequest(typeof item.id === "string" ? `skills?id=${encodeURIComponent(item.id)}` : `presets/${item.id}`, DELETE), () => { installed.reload(); presets.reload(); });
  const presetRow = (preset: Preset) => <li className="pl-row" key={preset.id}>
    {!preset.isPublic && <SelectBox id={preset.id} name={preset.name} selection={selection} />}
    <button className="pl-row-main" aria-label={`${l("use", "Use")} ${preset.name}`} onClick={() => setApply(preset)}><span className="pl-tile"><WorkspaceIcon name="sparkles" size={20} /></span><span className="pl-row-copy"><strong><span role="heading" aria-level={3}>{preset.name}</span>{pins.has(preset.id) && <WorkspaceIcon name="pin" size={13} />}</strong><span>{preset.description}</span></span></button>
    <WorkspaceTooltip label={`${l("itemActions", "Actions for")} ${preset.name}`} side="bottom"><button className="pl-row-action" aria-label={`${l("itemActions", "Actions for")} ${preset.name}`} onClick={(event) => setPresetMenu({ preset, x: event.clientX, y: event.clientY })}><WorkspaceIcon name="more" /></button></WorkspaceTooltip>
  </li>;
  const tabs: readonly { id: string; label: string }[] = [
    { id: "popular", label: l("popular", "Popular") },
    { id: "trending", label: l("skillTrending", "Trending") },
    { id: "official", label: l("skillOfficial", "Official") },
    { id: "personal", label: l("skillYours", "Yours") },
  ];
  return <section className="wp-page wp-plugins pl-page" aria-label={l("pluginsAndSkills", "Plugins and skills")}>
    <CatalogHeader current="skills" onTab={onTab}>
      <button className="pl-add" aria-haspopup="menu" aria-expanded={Boolean(addMenu)} onClick={(event) => setAddMenu(addMenu ? null : event.currentTarget)}>{l("add", "Add")}<WorkspaceIcon name="chevron-down" size={14} /></button>
      {addMenu && <WorkspaceMenu trigger={addMenu} onClose={() => setAddMenu(null)} className="pl-menu"><button role="menuitem" onClick={() => { setAddMenu(null); setGithub(true); }}><WorkspaceIcon name="link" size={17} />{l("skillFromGithub", "Add from GitHub")}</button><button role="menuitem" onClick={() => { setAddMenu(null); setPresetEditor("new"); }}><WorkspaceIcon name="sparkles" size={17} />{l("newSkill", "New skill")}</button></WorkspaceMenu>}
    </CatalogHeader>
    <div className="pl-hero"><h1>{l("skills", "Skills")}</h1><p>{l("skillsSubtitle", "Ready know-how from around the world. Genyxo opens the right skill by itself")}</p></div>
    <div className="pl-find">
      <Search key={searchKey} value={search} onChange={setSearch} label={l("searchSkills", "Search skills")} />
      {!view && <FilterMenu groups={[
        filterGroup(l("status", "Status"), state, [["all", l("all", "All")], ["on", l("skillOn", "Switched on")], ["off", l("skillOff", "Switched off")]], setState),
        filterGroup(l("sort", "Sort"), sort, [["date", l("newest", "Newest first")], ["name", l("byName", "Name")]], setSort),
      ]} />}
      {view && <FilterMenu groups={[
        filterGroup(l("sort", "Sort"), order, [["popular", l("catalogOrder", "Catalog order")], ["installs", l("mostInstalled", "Most installed")], ["name", l("byName", "Name")]], setOrder),
      ]} />}
    </div>
    <div className="wp-tabs pl-scope" role="tablist" onKeyDown={tabKeys} aria-label={l("catalogScope", "Catalog scope")}>{tabs.map((tab) => <button key={tab.id} role="tab" aria-selected={(view || "personal") === tab.id} tabIndex={(view || "personal") === tab.id ? 0 : -1} onClick={() => setQuery({ scope: tab.id })}>{tab.label}</button>)}</div>
    {action.error && <p className="wp-error" role="alert">{action.error}</p>}
    {view ? <SkillsDirectory sort={order} key={needle.length > 1 ? `search:${needle}` : view} view={view} query={needle.length > 1 ? needle : ""} added={new Set(skills.map((skill) => skill.id))} onOpen={setOpen} /> : <>
      <ResourceState skeleton={<RowsSkeleton count={6} switches />} icon="sparkles" loading={presets.loading || installed.loading} error={presets.error || installed.error} retry={() => { presets.reload(); installed.reload(); }} empty={!narrowed && !mine.length && !own.length && !ready.length} emptyText={l("skillsEmptyHint", "Add a skill or copy a public template into your collection.")} />
      {!presets.loading && !installed.loading && !presets.error && !installed.error && <>
        {narrowed && !mine.length && !own.length && !ready.length && <NoMatches onReset={() => { setSearch(""); setSearchKey((key) => key + 1); setState("all"); }} />}
        {mine.length > 0 && <section className="pl-section"><h2 className="pl-section-title">{l("skillFromCatalog", "From the catalog")}</h2><InstalledSkills skills={mine} selection={selection} pins={pins} onOpen={setOpen} onToggle={(skill, enabled) => void toggle(skill.id, enabled)} /></section>}
        {own.length > 0 && <section className="pl-section"><h2 className="pl-section-title">{l("skillOwn", "Created by you")}</h2><ul className="pl-list">{own.map(presetRow)}</ul></section>}
        {ready.length > 0 && <section className="pl-section"><h2 className="pl-section-title">{l("skillByGenyxo", "By Genyxo")}</h2><ul className="pl-list">{ready.map(presetRow)}</ul></section>}
        <SelectionBar selection={selection} onAll={() => selection.all([...mine, ...own])}>
          {chosenSkills.length > 0 && <BarAction icon={switchOn ? "check" : "pause"} label={switchOn ? l("switchOn", "Switch on") : l("switchOff", "Switch off")} onClick={() => { selection.clear(); chosenSkills.forEach((skill) => void toggle(skill.id, switchOn)); }} />}
          <BarAction danger icon="trash" label={l("delete", "Delete")} onClick={removeChosen} />
        </SelectionBar>
        {!narrowed && <RecommendedSkills added={new Set(skills.map((skill) => skill.id))} onOpen={setOpen} />}
      </>}
    </>}
    {github && <GithubSkillDialog onClose={() => { setGithub(false); setQuery({ add: null }); }} onFound={(skill) => { setGithub(false); setQuery({ add: null }); setOpen(skill); }} />}
    {open && <SkillDialog key={open.id} id={open.id} name={open.name} onClose={() => setOpen(null)} onChanged={() => { setToggled({}); installed.reload(); }} onToggle={toggle} />}
    {presetMenu && <WorkspaceMenu anchor={presetMenu} onClose={() => setPresetMenu(null)}><button role="menuitem" onClick={() => { pins.toggle(presetMenu.preset.id); setPresetMenu(null); }}>{pins.has(presetMenu.preset.id) ? l("unpin", "Unpin") : l("pin", "Pin")}</button>{!presetMenu.preset.isPublic && <button role="menuitem" onClick={() => { setPresetEditor(presetMenu.preset); setPresetMenu(null); }}>{l("edit", "Edit")}</button>}<button role="menuitem" onClick={() => { const preset = presetMenu.preset; setPresetMenu(null); void action.run(async () => { await mutate("presets", jsonBody({ name: `${preset.name} ${l("copySuffix", "copy")}`, description: preset.description, instructions: preset.instructions, model: preset.model, isPublic: false })); setQuery({ scope: "personal" }); }); }}>{l("duplicate", "Duplicate")}</button>{!presetMenu.preset.isPublic && <button role="menuitem" className="ws-danger" onClick={() => { setDeleting(presetMenu.preset); setPresetMenu(null); }}>{l("delete", "Delete")}</button>}</WorkspaceMenu>}
    {presetEditor && <PresetEditor preset={presetEditor === "new" ? null : presetEditor} onClose={() => { setPresetEditor(null); setQuery({ add: null }); }} onSave={async (body) => { await mutate(`presets${presetEditor === "new" ? "" : `/${presetEditor.id}`}`, jsonBody(body, presetEditor === "new" ? "POST" : "PATCH")); setQuery({ scope: "personal" }); }} />}
    {deleting && <ConfirmDelete name={deleting.name} onClose={() => setDeleting(null)} onDelete={() => mutate(`presets/${deleting.id}`, { method: "DELETE" })} />}
    {apply && <ApplyDialog preset={apply} busy={action.busy} error={action.error} onClose={() => setApply(null)} onApply={(target) => void applyPreset(apply, target)} />}
  </section>;
}

function PresetEditor({ preset, onClose, onSave }: { preset: Preset | null; onClose: () => void; onSave: (body: unknown) => Promise<unknown> }) {
  const l = useLabels(); const action = useAction(onClose); const [name, setName] = useState(preset?.name || ""); const [description, setDescription] = useState(preset?.description || ""); const [instructions, setInstructions] = useState(preset?.instructions || ""); const [model, setModel] = useState(preset?.model || "");
  const submit = (event: FormEvent) => { event.preventDefault(); if (name.trim() && instructions.trim()) void action.run(() => onSave({ name: name.trim(), description: description.trim(), instructions: instructions.trim(), model: model.trim() || null, isPublic: false })); };
  return <WorkspaceDialog title={preset ? l("editSkill", "Edit skill") : l("newSkill", "New skill")} onClose={onClose} wide><Form noValidate className="wp-form" onSubmit={submit}><Field label={l("name", "Name")}><input autoFocus required value={name} maxLength={200} onChange={(event) => setName(event.target.value)} /></Field><Field label={l("description", "Description")}><input value={description} maxLength={500} onChange={(event) => setDescription(event.target.value)} /></Field><Field label={l("instructions", "Instructions")}><textarea className="resize-none" required rows={9} maxLength={30000} value={instructions} onChange={(event) => setInstructions(event.target.value)} /></Field><Field label={l("optionalModel", "Model (optional)")}><input value={model} placeholder="openai/gpt-4o-mini" onChange={(event) => setModel(event.target.value)} /></Field><p className="wp-muted">{l("skillVersionHint", "Changes create a new version. Apply it explicitly to update an existing conversation.")}</p><FormFooter {...action} onClose={onClose} /></Form></WorkspaceDialog>;
}
function ApplyDialog({ preset, busy, error, onClose, onApply }: { preset: Preset; busy: boolean; error: string; onClose: () => void; onApply: (target: string) => void }) {
  const l = useLabels(); const workspace = useWorkspace(); const [target, setTarget] = useState(workspace.selectedChatId ? "current" : "new");
  return <WorkspaceDialog title={`${l("use", "Use")} ${preset.name}`} onClose={onClose}><Form noValidate className="wp-form" onSubmit={(event) => { event.preventDefault(); onApply(target); }}><p>{l("applyHint", "Choose where to apply these instructions. No message will be sent.")}</p><Field label={l("applyTo", "Apply to")}><select value={target} onChange={(event) => setTarget(event.target.value)}>{workspace.selectedChatId && <option value="current">{l("currentChat", "Current chat")}</option>}<option value="new">{l("newChat", "New chat")}</option>{workspace.projects.filter((project) => !project.archivedAt).map((project) => <option value={`project:${project.id}`} key={project.id}>{project.name}</option>)}</select></Field>{error && <p role="alert" className="wp-error">{error}</p>}<div className="wp-form-actions"><button type="button" onClick={onClose}>{l("cancel", "Cancel")}</button><button className="wp-primary" disabled={busy} type="submit">{l("apply", "Apply")}</button></div></Form></WorkspaceDialog>;
}
