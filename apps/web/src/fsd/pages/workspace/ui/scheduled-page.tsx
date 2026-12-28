"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { deleteTask, openTask, patchTask, runTask, useTaskCopy, useWorkspace, workspaceRequest, type ScheduledTask, type TaskStatus } from "@/features/workspace";
import { WorkspaceIcon, WorkspaceMenu, WorkspaceTooltip } from "@/shared/ui/workspace";
import { RECIPES, type Recipe } from "../model/task-recipes";
import { byName, FilterMenu, filterGroup, includesText, NoMatches } from "./filter-menu";
import { ConfirmDelete, ResourceState, SearchButton, useLabels, usePins, useQueryState } from "./page-tools";
import { BarAction, SelectBox, SelectionBar, useSelection } from "./selection";
import { TasksSkeleton } from "./skeletons";
import { dayAfter, TaskDialog, type TaskDraft } from "./task-dialog";

const Glyph = ({ path }: { path: string }) => <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>;
const dueAt = (task: ScheduledTask) => (task.nextRunAt && Date.parse(task.nextRunAt)) || Number.MAX_SAFE_INTEGER;
const nextWeekday = (weekday: number) => dayAfter((weekday - new Date().getDay() + 7) % 7);
function copyDate({ repeat, date, time }: ScheduledTask["schedule"]) {
  if (repeat === "once") return new Date(`${date}T${time}`) > new Date() ? date : dayAfter(1);
  return repeat === "weekly" ? nextWeekday(new Date(`${date}T12:00:00`).getDay()) : date;
}

export function WorkspaceScheduledPage() {
  const l = useLabels();
  const { text, describe, lang } = useTaskCopy();
  const workspace = useWorkspace();
  const [loaded, setTasks] = useState<ScheduledTask[] | null>(null);
  const selection = useSelection(loaded || []);
  const tasks = loaded && selection.items;
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useQueryState<TaskStatus | "all">("status", "all", ["all", "active", "paused", "completed"]);
  const [kind, setKind] = useQueryState<"all" | "recurring" | "once">("repeat", "all", ["all", "recurring", "once"]);
  const [sort, setSort] = useQueryState<"next" | "name">("sort", "next", ["next", "name"]);
  const [search, setSearch] = useQueryState<string>("q", "");
  const [searchKey, setSearchKey] = useState(0);
  const [draft, setDraft] = useState("");
  const [creating, setCreating] = useState<TaskDraft | null>(null);
  const composer = useRef<HTMLInputElement>(null);
  const pins = usePins("task");
  const [menu, setMenu] = useState<{ task: ScheduledTask; trigger: HTMLElement } | null>(null);
  const [deleting, setDeleting] = useState<ScheduledTask | null>(null);

  useEffect(() => {
    const load = () => workspaceRequest<{ items: ScheduledTask[] }>("scheduled").then((data) => { setTasks(data.items || []); setError(""); }, (caught: unknown) => setError(caught instanceof Error ? caught.message : "Unable to load tasks"));
    void load();
    document.addEventListener("genyxo:task-updated", load);
    document.addEventListener("genyxo:generation-finished", load);
    return () => { document.removeEventListener("genyxo:task-updated", load); document.removeEventListener("genyxo:generation-finished", load); };
  }, [revision]);

  const describeInChat = (event: FormEvent) => {
    event.preventDefault();
    const words = draft.trim();
    if (!words) return;
    workspace.startNewChat();
    requestAnimationFrame(() => document.dispatchEvent(new CustomEvent("genyxo:composer-draft", { detail: { text: words, send: true } })));
  };
  const fromRecipe = (recipe: Recipe): TaskDraft => ({ ...(recipe.text[lang] || recipe.text.en), repeat: recipe.repeat, time: recipe.time, date: recipe.weekday === undefined ? undefined : nextWeekday(recipe.weekday), location: recipe.location });
  const duplicate = (task: ScheduledTask) => setCreating({
    title: `${task.title.slice(0, 68)} ${l("copySuffix", "copy")}`, prompt: task.prompt, model: task.model, timezone: task.timezone, repeat: task.schedule.repeat, time: task.schedule.time,
    date: copyDate(task.schedule), location: task.hasLocation, projectId: task.projectId, newChat: task.newChat, notify: task.notify,
  });
  const act = (work: Promise<unknown>, done?: string) => void work.then(() => { if (done) workspace.notify(done); }, (caught: unknown) => workspace.notify(caught instanceof Error ? caught.message : text("saveFailed", "Couldn't save"), "error"));

  const statuses: readonly (readonly [TaskStatus | "all", string])[] = [["all", l("all", "All")], ["active", l("taskActive", "Active")], ["paused", l("paused", "Paused")], ["completed", l("taskCompleted", "Completed")]];
  const narrowed = status !== "all" || kind !== "all" || Boolean(search.trim());
  const shown = pins.first((tasks || []).filter((task) => (status === "all" || task.status === status) && (kind === "all" || (task.schedule.repeat === "once") === (kind === "once")) && includesText(search, task.title, task.prompt))
    .sort(sort === "name" ? byName((task) => task.title) : (first, second) => dueAt(first) - dueAt(second)), (task) => task.id);
  const taken = new Set((tasks || []).map((task) => task.title));
  const recipes = narrowed ? [] : RECIPES.filter((recipe) => !Object.values(recipe.text).some((entry) => taken.has(entry.title)));
  const reset = () => { setStatus("all"); setKind("all"); setSearch(""); setSearchKey((key) => key + 1); };
  const empty = tasks?.length === 0;
  const item = menu?.task;
  const canPause = selection.chosen.filter((task) => task.status !== "completed");
  const resume = canPause.every((task) => task.status === "paused");
  return <section className="wp-page gx-sched" aria-labelledby="scheduled-title">
    <header className="gx-sched-head">
      <h1 id="scheduled-title">{l("scheduled", "Scheduled")}</h1>
      <div className="lb-toolbar">
        <SearchButton key={searchKey} value={search} onChange={setSearch} label={l("searchTasks", "Search tasks")} />
        <FilterMenu groups={[
          filterGroup(l("status", "Status"), status, statuses, setStatus),
          filterGroup(text("repeat", "Repeat"), kind, [["all", l("anySchedule", "Any schedule")], ["recurring", l("recurring", "Recurring")], ["once", l("oneTime", "One-time")]], setKind),
          filterGroup(l("sort", "Sort"), sort, [["next", l("nextRunFirst", "Next run first")], ["name", l("byName", "Name")]], setSort),
        ]} />
        <button type="button" className="lb-create" onClick={() => setCreating({})}><WorkspaceIcon name="plus" size={16} />{text("newTask", "New task")}</button>
      </div>
      <p>{l("scheduledLead", "Ask Genyxo to schedule tasks, set reminders or track updates")}</p>
    </header>

    <form className="gx-sched-composer" onSubmit={describeInChat}>
      <WorkspaceIcon name="clock" size={18} />
      <input ref={composer} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={l("describeTask", "Describe a task, e.g. “every morning at 8 send me the weather”")} aria-label={l("describeTaskLabel", "Describe a task")} maxLength={2000} />
      <button type="submit" aria-label={l("createInChat", "Create in chat")} disabled={!draft.trim()}><WorkspaceIcon name="arrow-up" size={17} /></button>
    </form>

    {!tasks && <section className="gx-sched-section"><ResourceState skeleton={<TasksSkeleton />} loading={!error} error={error} retry={() => { setError(""); setRevision((value) => value + 1); }} /></section>}
    {tasks && error && <p className="wp-error" role="alert">{error}</p>}
    {empty && !narrowed && <div className="gx-sched-intro">
      <div className="gx-sched-fan" aria-hidden="true"><span><Glyph path={RECIPES[1].icon} /></span><span><Glyph path={RECIPES[2].icon} /></span><span><WorkspaceIcon name="clock" size={24} /></span></div>
      <h2>{l("tasksIntro", "Put routine on a schedule")}</h2>
      <p>{l("tasksIntroHint", "Genyxo runs the request on time, even when the site is closed, and sends you the answer.")}</p>
    </div>}
    {tasks && !empty && <section className="gx-sched-section">
      <h2 className="gx-sched-section-title">{status === "all" ? l("yourTasks", "Your tasks") : statuses.find(([id]) => id === status)![1]}<span>{shown.length || ""}</span></h2>
      {shown.length === 0 ? <NoMatches onReset={reset} /> : <ul className="gx-sched-rows">
        {shown.map((task) => <li key={task.id}>
          <button type="button" className="gx-sched-row" onClick={() => openTask(task.id)}>
            <span className="gx-sched-tile"><WorkspaceIcon name={task.status === "paused" ? "pause" : task.status === "completed" ? "check" : "clock"} size={18} /></span>
            <span className="gx-sched-copy"><strong>{task.title}{pins.has(task.id) && <WorkspaceIcon name="pin" size={13} />}</strong><small>{describe(task)}{task.lastError ? ` · ${text("failed", "Last run failed")}` : ""}</small></span>
          </button>
          <WorkspaceTooltip label={`${l("itemActions", "Actions for")} ${task.title}`} side="bottom"><button type="button" className="gx-sched-add" aria-label={`${l("itemActions", "Actions for")} ${task.title}`} aria-haspopup="menu" aria-expanded={menu?.task.id === task.id} onClick={(event) => setMenu(menu ? null : { task, trigger: event.currentTarget })}><WorkspaceIcon name="more" size={18} /></button></WorkspaceTooltip>
          <SelectBox id={task.id} name={task.title} selection={selection} />
        </li>)}
      </ul>}
    </section>}
    {tasks && recipes.length > 0 && <section className="gx-sched-section">
      <h2 className="gx-sched-section-title">{l("templates", "Templates")}</h2>
      <ul className="gx-sched-templates">
        {recipes.map((recipe) => { const entry = recipe.text[lang] || recipe.text.en; return <li key={recipe.id}><button type="button" onClick={() => setCreating(fromRecipe(recipe))}><span className="gx-sched-tile"><Glyph path={recipe.icon} /></span><span className="gx-sched-copy"><strong>{entry.title}</strong><small>{entry.hint}</small></span></button></li>; })}
      </ul>
    </section>}

    <SelectionBar selection={selection} onAll={() => selection.all(shown)}>
      {canPause.length > 0 && <BarAction icon={resume ? "clock" : "pause"} label={resume ? text("resume", "Resume") : text("pause", "Pause")} onClick={() => { selection.clear(); void selection.each(canPause, (task) => patchTask(task.id, { status: resume ? "active" : "paused" })); }} />}
      <BarAction danger icon="trash" label={l("delete", "Delete")} onClick={() => selection.remove(selection.chosen, (task) => deleteTask(task.id), () => setRevision((value) => value + 1))} />
    </SelectionBar>
    {menu && item && <WorkspaceMenu trigger={menu.trigger} placement="auto" className="lb-menu" onClose={() => setMenu(null)}>
      <button type="button" role="menuitem" disabled={item.running} onClick={() => { act(runTask(item.id), text("started", "Task started")); setMenu(null); }}><WorkspaceIcon name="play" size={17} />{text("runNow", "Run now")}</button>
      {item.status !== "completed" && <button type="button" role="menuitem" onClick={() => { act(patchTask(item.id, { status: item.status === "paused" ? "active" : "paused" })); setMenu(null); }}><WorkspaceIcon name={item.status === "paused" ? "clock" : "pause"} size={17} />{item.status === "paused" ? text("resume", "Resume") : text("pause", "Pause")}</button>}
      {item.conversationId && <button type="button" role="menuitem" onClick={() => { setMenu(null); workspace.selectChat(item.conversationId!); }}><WorkspaceIcon name="chat" size={17} />{text("openChat", "Open chat")}</button>}
      <hr />
      <button type="button" role="menuitem" onClick={() => { openTask(item.id); setMenu(null); }}><WorkspaceIcon name="edit" size={17} />{text("edit", "Edit")}</button>
      <button type="button" role="menuitem" onClick={() => { pins.toggle(item.id); setMenu(null); }}><WorkspaceIcon name="pin" size={17} />{pins.has(item.id) ? l("unpin", "Unpin") : l("pin", "Pin")}</button>
      <button type="button" role="menuitem" onClick={() => { duplicate(item); setMenu(null); }}><WorkspaceIcon name="copy" size={17} />{l("duplicate", "Duplicate")}</button>
      <hr />
      <button type="button" role="menuitem" className="lb-danger" onClick={() => { setDeleting(item); setMenu(null); }}><WorkspaceIcon name="trash" size={17} />{l("delete", "Delete")}</button>
    </WorkspaceMenu>}
    {creating && <TaskDialog draft={creating} onClose={() => setCreating(null)} onCreated={(task) => { setCreating(null); openTask(task.id); }} />}
    {deleting && <ConfirmDelete name={deleting.title} onClose={() => setDeleting(null)} onDelete={() => deleteTask(deleting.id)} />}
  </section>;
}
