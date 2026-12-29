"use client";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CHAT_MODELS } from "@/entities/chat-model";
import { Choice, createTask, loadSavedPlaces, REPEATS, TaskSwitch, useTaskCopy, useWorkspace, type Repeat, type ScheduledTask, type TaskNotify } from "@/features/workspace";
import { ProjectGlyph } from "@/shared/ui/project-icons";
import { Spinner } from "@/shared/ui/Spinner";
import { WorkspaceDialog, WorkspaceIcon } from "@/shared/ui/workspace";
import styles from "./task-dialog.module.css";

export type TaskDraft = { title?: string; prompt?: string; repeat?: Repeat; time?: string; date?: string; model?: string; timezone?: string; location?: boolean; projectId?: number | null; newChat?: boolean; notify?: TaskNotify };

const pad = (value: number) => String(value).padStart(2, "0");
export const dayAfter = (days: number) => { const date = new Date(); date.setDate(date.getDate() + days); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; };
const position = () => new Promise<{ lat: number; lng: number } | null>((resolve) => {
  if (!navigator.geolocation) return resolve(null);
  navigator.geolocation.getCurrentPosition((found) => resolve({ lat: found.coords.latitude, lng: found.coords.longitude }), () => resolve(null), { timeout: 8000, maximumAge: 600_000 });
});
const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = () => {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set([here(), "UTC", ...all])];
};
const offset = (timeZone: string, instant: string) => {
  try { return new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "shortOffset" }).formatToParts(new Date(instant)).find((part) => part.type === "timeZoneName")?.value || ""; }
  catch { return ""; }
};

// Mirror the scheduler's wall-clock rules, including end-of-month clamping.
export function previewRun(repeat: Repeat, date: string, time: string, zone: string, now: Date) {
  const clock = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23",
  });
  const local = (instant: number) => {
    const part = Object.fromEntries(clock.formatToParts(instant).map(p => [p.type, Number(p.value)]));
    return Date.UTC(part.year, part.month-1, part.day, part.hour, part.minute);
  };
  const day = 86400000;
  const today = Math.floor(local(now.getTime()) / day) * day;
  const first = repeat === "daily" || repeat === "weekdays" ? today : Date.parse(date + "T00:00:00Z");
  const start = new Date(first);
  const [h, m] = time.split(":").map(Number);
  if (!Number.isFinite(first) || !Number.isFinite(h+m)) return null;
  for (let t = repeat === "once" ? first : Math.max(today, first); t <= Math.max(today, first) + 62*day; t += day) {
    const current = new Date(t);
    const weekday = current.getUTCDay();
    if (repeat === "weekdays" && (weekday === 0 || weekday === 6)) continue;
    if (repeat === "weekly" && weekday !== start.getUTCDay()) continue;
    if (repeat === "monthly" && current.getUTCDate() !== start.getUTCDate() &&
      !(new Date(t+day).getUTCDate() === 1 && current.getUTCDate() < start.getUTCDate())) continue;
    const target = t + (h*60+m)*60000;
    let instant = target;
    for (let i=0;i<3;i++) {
      const delta = target - local(instant);
      if (!delta) break;
      instant += delta;
    }
    if (instant > now.getTime()) return new Date(instant).toISOString();
    if (repeat === "once") break;
  }
  return null;
}

export function TaskDialog({ draft, onClose, onCreated }: { draft: TaskDraft; onClose: () => void; onCreated: (task: ScheduledTask) => void }) {
  const { text, run, repeat: repeatLabel } = useTaskCopy();
  const { projects } = useWorkspace();
  const [title, setTitle] = useState(draft.title || "");
  const [prompt, setPrompt] = useState(draft.prompt || "");
  const [repeat, setRepeat] = useState<Repeat>(draft.repeat || "daily");
  const [date, setDate] = useState(draft.date || dayAfter(0));
  const [time, setTime] = useState(draft.time || "09:00");
  const [timezone, setTimezone] = useState(draft.timezone || here());
  const [model, setModel] = useState(draft.model || "google/gemini-3.5-flash-lite");
  const [projectId, setProjectId] = useState(String(draft.projectId || ""));
  const [newChat, setNewChat] = useState(draft.newChat || false);
  const [notify, setNotify] = useState<TaskNotify>(draft.notify || "all");
  const [advanced, setAdvanced] = useState(Boolean(draft.projectId || draft.newChat || (draft.notify && draft.notify !== "all")));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const brief = useRef<HTMLTextAreaElement>(null);
  const dated = repeat !== "daily" && repeat !== "weekdays";
  const [now,setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(tick);
  }, []);
  const next = useMemo(() => previewRun(repeat,date,time,timezone,now), [repeat,date,time,timezone,now]);
  const zoneList = useMemo(() => zones(), []);
  const models = CHAT_MODELS.filter((item) => item.mode === "chat" && item.id !== "auto").map((item) => ({ value: item.id, label: item.label, group: item.provider, hint: item.credits ? `${item.credits} ${text("credits", "credits")}` : undefined }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (locked.current) return;
    const what = prompt.trim();
    if (!what) { setError(text("enterInstructions", "Describe what to do")); brief.current?.focus(); return; }
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const [location, places] = await Promise.all([draft.location ? position() : null, loadSavedPlaces().catch(() => [])]);
      onCreated(await createTask({
        title: title.trim() || what.split("\n")[0].slice(0, 80), prompt: what, repeat, time, timezone, model, newChat, notify,
        projectId: projectId ? Number(projectId) : null, date: dated ? date : undefined, location,
        places: places.slice(0, 6).map((place) => ({ name: place.label, lat: place.lat, lng: place.lng, address: place.address })),
      }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("createFailed", "Couldn't add the task"));
      locked.current = false;
      setBusy(false);
    }
  };
  return <WorkspaceDialog title={text("newTask", "New task")} className={styles.dialog} onClose={() => { if (!busy) onClose(); }}>
    <form className={styles.form} noValidate onSubmit={(event) => void submit(event)}>
      <label className={styles.field}><span>{text("name", "Name")}</span><input value={title} maxLength={80} autoComplete="off" disabled={busy} placeholder={text("namePlaceholder", "Morning briefing")} onChange={(event) => setTitle(event.target.value)} /></label>
      <div className={styles.field}>
        <label htmlFor="task-instructions">{text("instructions", "Instructions")}</label>
        <div className={styles.brief}>
          <textarea ref={brief} id="task-instructions" rows={4} value={prompt} maxLength={4000} disabled={busy} autoFocus={!draft.prompt} aria-invalid={Boolean(error) && !prompt.trim()} placeholder={text("instructionsPlaceholder", "Every morning, collect the main AI news with links")} onChange={(event) => setPrompt(event.target.value)} />
          <Choice label={text("model", "Model")} value={model} options={models} onChange={setModel} disabled={busy} />
        </div>
      </div>
      <section className={styles.group} aria-label={text("when", "When")}>
        <div className={styles.row}><span>{text("repeat", "Repeat")}</span><Choice label={text("repeat", "Repeat")} value={repeat} options={REPEATS.map((value) => ({ value, label: repeatLabel(value) }))} onChange={setRepeat} disabled={busy} /></div>
        {dated && <label className={styles.row}><span>{repeat === "once" ? text("date", "Date") : text("starts", "Starts")}</span><input type="date" required value={date} min={dayAfter(0)} disabled={busy} onChange={(event) => event.target.value && setDate(event.target.value)} /></label>}
        <label className={styles.row}><span>{text("time", "Time")}</span><input type="time" required value={time} disabled={busy} onChange={(event) => event.target.value && setTime(event.target.value)} /></label>
        <label className={styles.row}><span>{text("timezone", "Time zone")}</span><select value={timezone} disabled={busy} onChange={(event) => setTimezone(event.target.value)}>{zoneList.map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, " ")}</option>)}</select></label>
      </section>
      <p className={styles.nextRun} role="status">{next ? <>{text("nextRun","Next run")} <time dateTime={next}>{run(next,timezone)} · {timezone.replace(/_/g," ")} ({offset(timezone, next)})</time></> : text("pastRun","Choose a future time")}</p>
      <button type="button" className={styles.more} aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>{text("advanced", "Advanced")}<WorkspaceIcon name="chevron-down" size={14} /></button>
      {advanced && <section className={styles.group} aria-label={text("advanced", "Advanced")}>
        <div className={styles.row}><span>{text("project", "Project")}</span><Choice label={text("project", "Project")} value={projectId} disabled={busy} onChange={setProjectId} options={[{ value: "", label: text("noProject", "No project") }, ...projects.filter((project) => !project.archivedAt).map((project) => ({ value: String(project.id), label: project.name, icon: <ProjectGlyph icon={project.icon} color={project.color} size={16} /> }))]} /></div>
        <div className={styles.row}><span>{text("newChat", "New chat for every run")}<small>{text("newChatHint", "Otherwise all answers collect in one chat")}</small></span><TaskSwitch label={text("newChat", "New chat for every run")} checked={newChat} onChange={setNewChat} disabled={busy} /></div>
        <div className={styles.row}><span>{text("notify", "Notifications")}</span><Choice label={text("notify", "Notifications")} value={notify} onChange={setNotify} disabled={busy} options={[{ value: "all", label: text("notifyAll", "Every run") }, { value: "errors", label: text("notifyErrors", "Errors only") }, { value: "none", label: text("notifyNone", "Off") }]} /></div>
      </section>}
      {error && <p className="ws-inline-error" role="alert">{error}</p>}
      <div className="ws-dialog-actions">
        <button type="button" className="ws-btn" disabled={busy} onClick={onClose}>{text("cancel", "Cancel")}</button>
        <button type="submit" className="ws-btn ws-sidebar-primary" disabled={busy} aria-busy={busy}>{busy && <Spinner size="sm" />}{text("create", "Create")}</button>
      </div>
    </form>
  </WorkspaceDialog>;
}
