"use client";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { AddContext, applyContext, ContextChips, CreateProjectDialog, PROJECT_FILES, useDropZone, useProjectCopy, useWorkspace, workspaceRequest, type ContextChip, type ProjectContext, type WorkspaceProject } from "@/features/workspace";
import { useLanguage } from "@/shared/i18n";
import { ProjectGlyph } from "@/shared/ui/project-icons";
import { WorkspaceIcon, WorkspaceMenu, WorkspaceTooltip } from "@/shared/ui/workspace";
import { byName, FilterMenu, filterGroup, includesText, NoMatches } from "./filter-menu";
import { BackButton, ConfirmDelete, jsonBody, ResourceState, SearchButton, usePageQuery, useQueryState, useScrollReturn } from "./page-tools";
import { BarAction, DELETE, SelectBox, SelectionBar, useSelection } from "./selection";
import { ProjectSkeleton, ProjectsSkeleton } from "./skeletons";
import "./library-page.css";
import "./projects-page.css";

type Patch = Partial<Record<"pinned" | "archived" | "unread" | "muted", boolean>> & { repository?: string | null };
type Copy = ReturnType<typeof useProjectCopy>;
const hrefOf = (id: number) => `/projects?id=${id}`;

function patched(project: WorkspaceProject, patch: Patch): WorkspaceProject {
  const { pinned, archived, ...rest } = patch;
  const now = new Date().toISOString();
  return { ...project, ...rest, ...(pinned === undefined ? {} : { pinnedAt: pinned ? now : null }), ...(archived === undefined ? {} : { archivedAt: archived ? now : null }) };
}

function useProjectChanges() {
  const copy = useProjectCopy();
  const { projects, refresh, notify } = useWorkspace();
  const [patches, setPatches] = useState<Readonly<Record<number, Patch>>>({});
  const change = async (project: WorkspaceProject, patch: Patch, done?: string) => {
    setPatches((now) => ({ ...now, [project.id]: { ...now[project.id], ...patch } }));
    try {
      await workspaceRequest(`projects/${project.id}`, jsonBody(patch, "PATCH"));
      await refresh();
      if (done) notify(done, "success");
    } catch (error) { notify(error instanceof Error ? error.message : copy("saveFailed", "Unable to save the project"), "error"); }
    finally {
      setPatches((now) => {
        const left = { ...now[project.id] };
        (Object.keys(patch) as (keyof Patch)[]).forEach((key) => { if (left[key] === patch[key]) delete left[key]; });
        return { ...now, [project.id]: left };
      });
    }
  };
  return { projects: projects.map((project) => patched(project, patches[project.id] || {})), change };
}

type Change = ReturnType<typeof useProjectChanges>["change"];

function ProjectMenu({ project, trigger, change, onDelete, onClose }: { project: WorkspaceProject; trigger: HTMLElement; change: Change; onDelete: () => void; onClose: () => void }) {
  const copy = useProjectCopy();
  const { notify, openProject } = useWorkspace();
  const actions = {
    p: () => void change(project, { pinned: !project.pinnedAt }),
    u: () => void change(project, { unread: !project.unread }),
    c: () => void navigator.clipboard.writeText(new URL(hrefOf(project.id), location.origin).href).then(
      () => notify(copy("linkCopied", "Link copied. It opens only in your account."), "success"),
      () => notify(copy("linkFailed", "The link was not copied"), "error"),
    ),
    s: () => openProject(project.id),
    a: () => void change(project, { archived: !project.archivedAt }, project.archivedAt ? copy("restored", "Project restored") : copy("archived", "Project archived")),
    backspace: onDelete,
  };
  const run = (action: () => void) => { onClose(); action(); };
  const keys = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = event.code.startsWith("Key") ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
    if (!Object.hasOwn(actions, name)) return;
    event.preventDefault();
    event.stopPropagation();
    run(actions[name as keyof typeof actions]);
  };
  const item = (label: string, icon: string, action: () => void, hotkey?: string, danger = false) => <button type="button" role="menuitem" className={danger ? "lb-danger" : undefined} aria-keyshortcuts={hotkey === "⌫" ? "Backspace" : hotkey} onClick={() => run(action)}><WorkspaceIcon name={icon} size={17} />{label}{hotkey && <kbd aria-hidden="true">{hotkey}</kbd>}</button>;
  return <WorkspaceMenu trigger={trigger} placement="auto" className="lb-menu pj-menu" onClose={onClose}><div onKeyDown={keys}>
    <a role="menuitem" href={hrefOf(project.id)} target="_blank" rel="noopener" onClick={onClose}><WorkspaceIcon name="external" size={17} />{copy("openNewTab", "Open in new tab")}</a>
    <hr />
    {item(project.pinnedAt ? copy("unpin", "Unpin") : copy("pin", "Pin"), "pin", actions.p, "P")}
    {item(project.unread ? copy("markRead", "Mark as read") : copy("markUnread", "Mark as unread"), "mail", actions.u, "U")}
    {item(copy("copyLink", "Copy link"), "link", actions.c, "C")}
    <hr />
    {item(project.muted ? copy("muteOff", "Turn on notifications") : copy("muteOn", "Turn off notifications"), "bell", () => void change(project, { muted: !project.muted }))}
    {item(copy("settings", "Settings"), "settings", actions.s, "S")}
    <hr />
    {item(project.archivedAt ? copy("fromArchive", "Restore from archive") : copy("toArchive", "Archive"), "archive", actions.a, "A")}
    {item(copy("delete", "Delete"), "trash", actions.backspace, "⌫", true)}
  </div></WorkspaceMenu>;
}

function DeleteProject({ project, onClose, onDeleted }: { project: WorkspaceProject; onClose: () => void; onDeleted?: () => void }) {
  const copy = useProjectCopy();
  const { refresh, activeProjectId, setActiveProjectId } = useWorkspace();
  return <ConfirmDelete name={project.name} message={copy("deleteHint", "Chats will be kept outside the project. Its instructions, files and project memory will be deleted for good.")} onClose={onClose} onDelete={async () => {
    await workspaceRequest(`projects/${project.id}`, { method: "DELETE" });
    if (activeProjectId === project.id) setActiveProjectId(null);
    onDeleted?.();
    await refresh();
  }} />;
}

function useDay() {
  const { lang } = useLanguage();
  return (value?: string) => {
    const date = new Date(value || "");
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(lang, { day: "numeric", month: "short", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
  };
}

export function WorkspaceProjectsPage() {
  const [query, setQuery] = usePageQuery();
  const { loading, error, refresh } = useWorkspace();
  const copy = useProjectCopy();
  const { projects, change } = useProjectChanges();
  const id = Number(query.get("id")) || null;
  const open = (next: number | null) => setQuery({ id: next ? String(next) : null });
  if (loading || error) return <section className="wp-library lb-page pj-page">{id ? <BackButton label={copy("allProjects", "All projects")} onBack={() => open(null)} /> : <header className="lb-head"><h1>{copy("projects", "Projects")}</h1></header>}<ResourceState skeleton={id ? <ProjectSkeleton /> : <ProjectsSkeleton />} loading={loading} error={error} retry={() => void refresh()} /></section>;
  const project = id ? projects.find((item) => item.id === id) : null;
  if (id && project) return <ProjectDetail key={id} project={project} change={change} onBack={() => open(null)} />;
  if (id) return <section className="wp-library lb-page pj-page"><div className="wp-state"><span className="gx-state-icon"><WorkspaceIcon name="folder" size={28} /></span><h2>{copy("notFound", "Project not found")}</h2><p>{copy("notFoundHint", "It was deleted or belongs to another account.")}</p><button type="button" onClick={() => open(null)}>{copy("allProjects", "All projects")}</button></div></section>;
  return <ProjectList projects={projects} change={change} onOpen={open} copy={copy} />;
}

function ProjectList({ projects: all, change, onOpen, copy }: { projects: WorkspaceProject[]; change: Change; onOpen: (id: number) => void; copy: Copy }) {
  const [search, setSearch] = useQueryState<string>("q", "");
  useScrollReturn("projects", true);
  const [searchKey, setSearchKey] = useState(0);
  const [state, setState] = useQueryState<"active" | "archived">("state", "active", ["active", "archived"]);
  const [sort, setSort] = useQueryState<"updated" | "created" | "name">("sort", "updated", ["updated", "created", "name"]);
  const [menu, setMenu] = useState<{ id: number; trigger: HTMLElement } | null>(null);
  const [deleting, setDeleting] = useState<WorkspaceProject | null>(null);
  const [creating, setCreating] = useState(false);
  const day = useDay();
  const { refresh, activeProjectId, setActiveProjectId } = useWorkspace();
  const selection = useSelection(all);
  const projects = selection.items;
  const { chosen } = selection;
  const archive = async () => {
    const targets = [...chosen];
    selection.clear();
    await selection.each(targets, (project) => workspaceRequest(`projects/${project.id}`, jsonBody({ archived: state === "active" }, "PATCH")));
    await refresh();
  };
  const removeChosen = () => selection.remove(chosen, async (project) => {
    await workspaceRequest(`projects/${project.id}`, DELETE);
    if (activeProjectId === project.id) setActiveProjectId(null);
  }, refresh);
  const time = (project: WorkspaceProject) => (sort === "created" ? project.createdAt : project.updatedAt) || "";
  const shown = projects.filter((project) => Boolean(project.archivedAt) === (state === "archived") && includesText(search, project.name, project.instructions || ""))
    .sort(sort === "name" ? byName((project) => project.name) : (first, second) => time(second).localeCompare(time(first)));
  const pinned = shown.filter((project) => project.pinnedAt);
  const others = shown.filter((project) => !project.pinnedAt);
  const active = projects.find((project) => project.id === menu?.id);
  const cards = (items: readonly WorkspaceProject[]) => <ul className="pj-cards">{items.map((project) => <li key={project.id} data-menu={menu?.id === project.id || undefined}>
    <Link className="pj-card" href={hrefOf(project.id)} title={project.instructions || undefined} onClick={(event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onOpen(project.id);
    }}>
      <span className="pj-glyph"><ProjectGlyph icon={project.icon} color={project.color} size={20} /></span>
      <span className="pj-copy"><strong><span>{project.name}</span>{project.unread && <i role="img" aria-label={copy("unread", "Unread")} />}</strong><small>{day(time(project))}</small></span>
    </Link>
    <SelectBox id={project.id} name={project.name} selection={selection} />
    <div className="pj-actions">
      <WorkspaceTooltip label={copy("projectActions", "Project actions")} side="bottom"><button type="button" className="lb-icon" aria-label={`${copy("projectActions", "Project actions")}: ${project.name}`} aria-haspopup="menu" aria-expanded={menu?.id === project.id} onClick={(event) => setMenu(menu ? null : { id: project.id, trigger: event.currentTarget })}><WorkspaceIcon name="more" size={18} /></button></WorkspaceTooltip>
      <WorkspaceTooltip label={project.pinnedAt ? copy("unpin", "Unpin") : copy("pin", "Pin")} side="bottom"><button type="button" className="lb-icon" aria-label={`${project.pinnedAt ? copy("unpin", "Unpin") : copy("pin", "Pin")}: ${project.name}`} aria-pressed={Boolean(project.pinnedAt)} onClick={() => void change(project, { pinned: !project.pinnedAt })}><WorkspaceIcon name="pin" size={17} /></button></WorkspaceTooltip>
    </div>
  </li>)}</ul>;
  return <section className="wp-library lb-page pj-page" aria-labelledby="projects-title">
    <header className="lb-head">
      <h1 id="projects-title">{copy("projects", "Projects")}</h1>
      <div className="lb-toolbar">
        <SearchButton key={searchKey} value={search} onChange={setSearch} label={copy("searchProjects", "Search projects")} />
        <FilterMenu groups={[
          filterGroup(copy("sortBy", "Sort by"), sort, [["updated", copy("lastUpdated", "Last updated")], ["created", copy("created", "Created")], ["name", copy("aToZ", "A to Z")]], setSort),
          filterGroup(copy("show", "Show"), state, [["active", copy("active", "Active")], ["archived", copy("archive", "Archive")]], setState),
        ]} />
        <button type="button" className="lb-create pj-create" onClick={() => setCreating(true)}>{copy("newProject", "New project")}</button>
      </div>
    </header>
    {shown.length === 0 && (search.trim() ? <NoMatches onReset={() => { setSearch(""); setSearchKey((key) => key + 1); }} />
      : state === "archived" ? <div className="wp-state"><span className="gx-state-icon"><WorkspaceIcon name="archive" size={28} /></span><h2>{copy("archiveEmpty", "The archive is empty")}</h2></div>
      : <div className="wp-state"><span className="gx-state-icon"><WorkspaceIcon name="folder" size={28} /></span><h2>{copy("noProjects", "No projects yet")}</h2><p>{copy("noProjectsHint", "A project keeps chats, files and instructions on one topic together.")}</p></div>)}
    {pinned.length > 0 && <section className="pj-group"><h2>{copy("pinned", "Pinned")}</h2>{cards(pinned)}</section>}
    {others.length > 0 && <section className="pj-group">{pinned.length > 0 && <h2>{copy("allProjects", "All projects")}</h2>}{cards(others)}</section>}
    <SelectionBar selection={selection} onAll={() => selection.all(shown)}>
      <BarAction icon="archive" label={state === "archived" ? copy("fromArchive", "Restore from archive") : copy("toArchive", "Archive")} onClick={() => void archive()} />
      <BarAction danger icon="trash" label={copy("delete", "Delete")} onClick={removeChosen} />
    </SelectionBar>
    {menu && active && <ProjectMenu project={active} trigger={menu.trigger} change={change} onDelete={() => setDeleting(active)} onClose={() => setMenu(null)} />}
    {deleting && <DeleteProject project={deleting} onClose={() => setDeleting(null)} />}
    {creating && <CreateProjectDialog onClose={() => setCreating(false)} onCreated={(project) => { setCreating(false); onOpen(project.id); }} />}
  </section>;
}

function ProjectDetail({ project, change, onBack }: { project: WorkspaceProject; change: Change; onBack: () => void }) {
  const copy = useProjectCopy();
  const workspace = useWorkspace();
  const day = useDay();
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState<{ id: string | number; name: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const files = project.files || [];
  const taken = files.map((file) => file.name);
  const chats = workspace.conversations.filter((chat) => chat.projectId === project.id && !chat.archivedAt);
  const seen = useRef(false);
  useEffect(() => {
    if (seen.current) return;
    seen.current = true;
    if (project.unread) void change(project, { unread: false });
  }, [change, project]);
  const add = (context: ProjectContext) => {
    setAdding(true);
    void applyContext(project.id, context)
      .catch((error: unknown) => workspace.notify(error instanceof Error ? error.message : copy("saveFailed", "Unable to save the project"), "error"))
      .then(workspace.refresh)
      .finally(() => setAdding(false));
  };
  const drop = useDropZone(taken, add, adding);
  const chips: ContextChip[] = [
    ...(project.repository ? [{ key: "repository", icon: "branch", label: project.repository, href: `https://github.com/${project.repository}`, remove: () => void change(project, { repository: null }) }] : []),
    ...files.map((file) => ({ key: `file-${file.id ?? file.name}`, icon: "file", label: file.name, remove: () => setRemoving({ id: file.id ?? file.name, name: file.name }) })),
  ];
  return <section className="wp-library lb-page pj-page" aria-labelledby="project-title">
    <BackButton label={copy("allProjects", "All projects")} onBack={onBack} />
    <header className="lb-head">
      <h1 id="project-title" className="pj-title"><ProjectGlyph icon={project.icon} color={project.color} size={26} /><span>{project.name}</span></h1>
      <div className="lb-toolbar">
        <WorkspaceTooltip label={copy("projectActions", "Project actions")} side="bottom"><button type="button" className="lb-icon" aria-label={copy("projectActions", "Project actions")} aria-haspopup="menu" aria-expanded={Boolean(trigger)} onClick={(event) => setTrigger(trigger ? null : event.currentTarget)}><WorkspaceIcon name="more" size={20} /></button></WorkspaceTooltip>
        <button type="button" className="lb-create pj-create" onClick={() => workspace.startNewChat(project.id)}><WorkspaceIcon name="new" size={17} />{copy("newChat", "New chat")}</button>
      </div>
    </header>
    <section className="pj-block">
      <header><h2>{copy("instructions", "Instructions")}</h2><button type="button" onClick={() => workspace.openProject(project.id)}>{project.instructions ? copy("edit", "Edit") : copy("add", "Add")}</button></header>
      <p>{project.instructions || copy("notSet", "Not set.")}</p>
    </section>
    <section className="pj-block">
      <header><h2>{copy("context", "Context")}{files.length > 0 && <small>{files.length}/{PROJECT_FILES}</small>}</h2></header>
      <div className="pc-context" role="group" aria-label={copy("context", "Context")} {...drop}>
        {chips.length ? <ContextChips items={chips} disabled={adding} /> : <p>{copy("dropHere", "Drop files or a folder here, or add…")}</p>}
        <AddContext taken={taken} repository={project.repository ?? null} onAdd={add} busy={adding} />
      </div>
    </section>
    <section className="pj-block">
      <header><h2>{copy("chats", "Chats")}</h2></header>
      {chats.length ? <ul className="pj-chats">{chats.map((chat) => <li key={chat.id}><button type="button" onClick={() => workspace.selectChat(chat.id)}><span>{chat.title}</span><time dateTime={chat.lastActivityAt || chat.updatedAt}>{day(chat.lastActivityAt || chat.updatedAt)}</time></button></li>)}</ul> : <p>{copy("noChats", "No chats here yet.")}</p>}
      {workspace.conversationHasMore && <button type="button" className="pj-more" disabled={workspace.loadingMore} onClick={() => void workspace.loadMore()}>{copy("moreChats", "Show older chats")}</button>}
    </section>
    {trigger && <ProjectMenu project={project} trigger={trigger} change={change} onDelete={() => setDeleting(true)} onClose={() => setTrigger(null)} />}
    {deleting && <DeleteProject project={project} onClose={() => setDeleting(false)} onDeleted={onBack} />}
    {removing && <ConfirmDelete title={copy("remove", "Remove")} name={removing.name} message={copy("fileRemove", "The file will no longer be used in this project.")} onClose={() => setRemoving(null)} onDelete={async () => { await workspaceRequest(`projects/${project.id}`, jsonBody({ removeFileIds: [removing.id] }, "PATCH")); await workspace.refresh(); }} />}
  </section>;
}
