"use client";
import { useRef, useState, type FormEvent } from "react";
import { Spinner } from "@/shared/ui/Spinner";
import { ProjectIconPicker } from "@/shared/ui/project-icons";
import { WorkspaceDialog } from "@/shared/ui/workspace";
import { useProjectCopy } from "../model/project-copy";
import type { WorkspaceProject } from "../model/types";
import { useWorkspace } from "../model/workspace-provider";
import { AddContext, applyContext, ContextChips, emptyContext, useDropZone, type ContextChip, type ProjectContext } from "./ProjectContext";

const without = <T,>(items: readonly T[], item: T) => items.filter((entry) => entry !== item);
const join = <T extends { id: number }>(now: readonly T[], next: readonly T[]) => [...now, ...next.filter((item) => !now.some((old) => old.id === item.id))];

export function CreateProjectDialog({ onClose, onCreated, moveChatId }: { onClose: () => void; onCreated: (project: WorkspaceProject) => void; moveChatId?: number }) {
  const { request, refresh, notify } = useWorkspace();
  const copy = useProjectCopy();
  const [name, setName] = useState("");
  const [appearance, setAppearance] = useState<{ icon: string | null; color: string | null }>({ icon: null, color: null });
  const [instructions, setInstructions] = useState("");
  const [context, setContext] = useState(emptyContext);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const taken = [...context.files, ...context.library].map((file) => file.name);
  const add = (part: ProjectContext) => setContext((now) => ({
    files: [...now.files, ...part.files],
    library: join(now.library, part.library),
    chats: join(now.chats, part.chats),
    repository: part.repository ?? now.repository,
  }));
  const drop = useDropZone(taken, add, busy);
  const chips: ContextChip[] = [
    ...(context.repository ? [{ key: "repository", icon: "branch", label: context.repository, remove: () => setContext((now) => ({ ...now, repository: null })) }] : []),
    ...context.files.map((file) => ({ key: `file-${file.name}`, icon: "file", label: file.name, remove: () => setContext((now) => ({ ...now, files: without(now.files, file) })) })),
    ...context.library.map((item) => ({ key: `library-${item.id}`, icon: "library", label: item.name, remove: () => setContext((now) => ({ ...now, library: without(now.library, item) })) })),
    ...context.chats.map((item) => ({ key: `chat-${item.id}`, icon: "chat", label: item.name, remove: () => setContext((now) => ({ ...now, chats: without(now.chats, item) })) })),
  ];
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (locked.current) return;
    if (!name.trim()) { setError(copy("enterName", "Enter a name")); input.current?.focus(); return; }
    locked.current = true;
    setBusy(true);
    setError("");
    let project: WorkspaceProject;
    try {
      project = await request<WorkspaceProject>("projects", { method: "POST", body: JSON.stringify({ name: name.trim(), ...appearance, instructions: instructions.trim() }) });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy("saveFailed", "Unable to save the project"));
      locked.current = false;
      setBusy(false);
      return;
    }
    const chats = moveChatId ? join(context.chats, [{ id: moveChatId, name: "" }]) : context.chats;
    await applyContext(project.id, { ...context, chats }).catch((caught: unknown) =>
      notify(`${copy("contextFailed", "The project was created, but part of the context was not added.")} ${caught instanceof Error ? caught.message : ""}`.trim(), "error"));
    await refresh();
    onCreated(project);
  };
  return <WorkspaceDialog title={copy("createProject", "Create project")} onClose={() => { if (!busy) onClose(); }}>
    <form className="ws-project-create-form" noValidate onSubmit={(event) => void submit(event)}>
      <label htmlFor="workspace-project-name">{copy("projectName", "Project name")}</label>
      <div className="ws-project-name-field">
        <ProjectIconPicker icon={appearance.icon} color={appearance.color} onChange={setAppearance} label={copy("projectIcon", "Project icon")} searchLabel={copy("searchIcons", "Search icons")} clearLabel={copy("clear", "Clear")} disabled={busy} />
        <input ref={input} id="workspace-project-name" value={name} maxLength={100} autoComplete="off" disabled={busy} placeholder={copy("projectNamePlaceholder", "Trip to Copenhagen")} aria-invalid={Boolean(error) && !name.trim()} aria-describedby={error ? "workspace-project-error" : undefined} onChange={(event) => { setName(event.target.value); setError(""); }} />
      </div>
      <label htmlFor="workspace-project-instructions">{copy("workOn", "What do you want to work on? (optional)")}</label>
      <textarea className="pc-brief" id="workspace-project-instructions" rows={3} value={instructions} maxLength={8000} disabled={busy} placeholder={copy("workOnHint", "Genyxo will keep this in mind in every chat of the project")} onChange={(event) => setInstructions(event.target.value)} />
      <p className="pc-label" id="workspace-project-context">{copy("contextOptional", "Context (optional)")}</p>
      <div className="pc-context" role="group" aria-labelledby="workspace-project-context" {...drop}>
        {chips.length ? <ContextChips items={chips} disabled={busy} /> : <p>{copy("dropHere", "Drop files or a folder here, or add…")}</p>}
        <AddContext taken={taken} repository={context.repository} onAdd={add} busy={busy} />
      </div>
      {error && <p id="workspace-project-error" role="alert" className="ws-inline-error">{error}</p>}
      <div className="ws-dialog-actions">
        <button type="button" className="ws-btn" disabled={busy} onClick={onClose}>{copy("cancel", "Cancel")}</button>
        <button type="submit" className="ws-btn ws-sidebar-primary" disabled={busy} aria-busy={busy}>{busy && <Spinner size="sm" />}{copy("create", "Create")}</button>
      </div>
    </form>
  </WorkspaceDialog>;
}
