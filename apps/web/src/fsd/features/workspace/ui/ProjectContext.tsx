"use client";
import { Bone, bones, SkeletonShell } from "@/shared/ui/Skeleton";
import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { WorkspaceDialog, WorkspaceIcon, WorkspaceMenu, WorkspaceTooltip } from "@/shared/ui/workspace";
import { Spinner } from "@/shared/ui/Spinner";
import { useProjectCopy } from "../model/project-copy";
import { droppedFiles, inBatches, PROJECT_FILES, readProjectFiles, repositoryName, type FoundFile } from "../model/project-documents";
import { workspaceRequest, type WorkspaceConversation, type WorkspaceFile } from "../model/types";
import { useWorkspace } from "../model/workspace-provider";
import "./project-context.css";

type Picked = Readonly<{ id: number; name: string }>;
export type ProjectContext = Readonly<{ files: readonly WorkspaceFile[]; library: readonly Picked[]; chats: readonly Picked[]; repository: string | null }>;
export const emptyContext: ProjectContext = { files: [], library: [], chats: [], repository: null };

const patch = (path: string, body: unknown) => workspaceRequest(path, { method: "PATCH", body: JSON.stringify(body) });

export async function applyContext(id: number, context: ProjectContext) {
  if (context.repository || context.library.length)
    await patch(`projects/${id}`, {
      ...(context.repository ? { repository: context.repository } : {}),
      ...(context.library.length ? { libraryIds: context.library.map((item) => item.id) } : {}),
    });
  for (const files of inBatches(context.files)) await patch(`projects/${id}`, { files });
  for (const chat of context.chats) await patch(`conversations/${chat.id}`, { projectId: id });
}

export function useProjectFiles() {
  const copy = useProjectCopy();
  const { notify } = useWorkspace();
  return useCallback(async (found: readonly FoundFile[], folder: boolean, taken: readonly string[]) => {
    const files = await readProjectFiles(found, folder, taken);
    if (files.length < found.length)
      notify(copy("filesSkipped", "Added {added} of {total}. A project keeps up to 20 text, PDF or DOCX documents of up to 3 MB; images, archives, keys and service files are skipped.").replace("{added}", String(files.length)).replace("{total}", String(found.length)), files.length ? "info" : "error");
    return files;
  }, [copy, notify]);
}

export function useDropZone(taken: readonly string[], onAdd: (context: ProjectContext) => void, disabled = false) {
  const read = useProjectFiles();
  const [over, setOver] = useState(false);
  const hover = (event: DragEvent) => {
    if (disabled || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    setOver(true);
  };
  return {
    "data-over": over || undefined,
    onDragEnter: hover,
    onDragOver: hover,
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); },
    onDrop: (event: DragEvent) => {
      if (disabled || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.stopPropagation();
      setOver(false);
      void droppedFiles(event.dataTransfer)
        .then(({ files, folder }) => read(files, folder, taken))
        .then((files) => { if (files.length) onAdd({ ...emptyContext, files }); })
        .catch(() => undefined);
    },
  };
}

export type ContextChip = Readonly<{ key: string; icon: string; label: string; href?: string; remove: () => void }>;

export function ContextChips({ items, disabled = false }: { items: readonly ContextChip[]; disabled?: boolean }) {
  const copy = useProjectCopy();
  return <ul className="pc-chips">{items.map((item) => <li key={item.key}>
    <WorkspaceIcon name={item.icon} size={15} />
    {item.href ? <a href={item.href} target="_blank" rel="noopener noreferrer" title={item.label}>{item.label}</a> : <span title={item.label}>{item.label}</span>}
    <button type="button" disabled={disabled} aria-label={`${copy("remove", "Remove")} ${item.label}`} onClick={item.remove}><WorkspaceIcon name="close" size={12} /></button>
  </li>)}</ul>;
}

function Picker({ title, empty, load, limit, onPick, onClose }: { title: string; empty: string; load: (query: string, signal: AbortSignal) => Promise<readonly Picked[]>; limit: number; onPick: (items: readonly Picked[]) => void; onClose: () => void }) {
  const copy = useProjectCopy();
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ items: readonly Picked[] | null; error: string }>({ items: null, error: "" });
  const [chosen, setChosen] = useState<ReadonlyMap<number, Picked>>(new Map());
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      load(query.trim(), controller.signal).then(
        (items) => { if (!controller.signal.aborted) setState({ items, error: "" }); },
        (error: unknown) => { if (!controller.signal.aborted) setState({ items: null, error: error instanceof Error ? error.message : copy("saveFailed", "Unable to load") }); },
      );
    }, query ? 220 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [attempt, copy, load, query]);
  const toggle = (item: Picked) => setChosen((now) => {
    const next = new Map(now);
    if (!next.delete(item.id) && next.size < limit) next.set(item.id, item);
    return next;
  });
  return <WorkspaceDialog title={title} onClose={onClose}>
    <input className="pc-input" type="search" autoFocus value={query} placeholder={copy("search", "Search")} aria-label={copy("search", "Search")} onChange={(event) => setQuery(event.target.value)} />
    <div className="pc-picker" aria-busy={!state.items && !state.error}>
      {!state.items && !state.error && <SkeletonShell label={copy("loading", "Loading")}>{bones(6, (index) => <span key={index} style={{ display: "flex", alignItems: "center", gap: 12, height: 40, padding: "0 10px" }}><Bone width={18} height={18} radius={6} /><Bone width={`${38 + ((index * 17) % 40)}%`} height={13} /></span>)}</SkeletonShell>}
      {state.error && <p role="alert">{state.error} <button type="button" className="ws-btn" onClick={() => setAttempt((value) => value + 1)}>{copy("retry", "Try again")}</button></p>}
      {state.items?.length === 0 && <p>{query.trim() ? copy("noResults", "No results found") : empty}</p>}
      {state.items?.map((item) => <button key={item.id} type="button" role="checkbox" aria-checked={chosen.has(item.id)} onClick={() => toggle(item)}><span className="pc-check" aria-hidden="true"><WorkspaceIcon name="check" size={13} /></span><span>{item.name}</span></button>)}
    </div>
    <div className="ws-dialog-actions">
      <button type="button" className="ws-btn" onClick={onClose}>{copy("cancel", "Cancel")}</button>
      <button type="button" className="ws-btn ws-sidebar-primary" disabled={!chosen.size} onClick={() => { onPick([...chosen.values()]); onClose(); }}>{copy("add", "Add")}{chosen.size > 0 && ` · ${chosen.size}`}</button>
    </div>
  </WorkspaceDialog>;
}

function RepositoryDialog({ value, onSave, onClose }: { value: string; onSave: (name: string) => void; onClose: () => void }) {
  const copy = useProjectCopy();
  const [link, setLink] = useState(value);
  const name = repositoryName(link);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!name) return;
    onSave(name);
    onClose();
  };
  return <WorkspaceDialog title={copy("repository", "GitHub repository")} onClose={onClose}>
    <form noValidate onSubmit={submit}>
      <label className="pc-field"><span>{copy("link", "Link")}</span><input className="pc-input" autoFocus spellCheck={false} value={link} maxLength={300} placeholder="github.com/owner/repository" aria-invalid={link.trim() !== "" && !name} onChange={(event) => setLink(event.target.value)} /></label>
      <p className="pc-note">{copy("repositoryHint", "Genyxo reads the code through your own GitHub plugin. Connect it in Plugins first.")}</p>
      <div className="ws-dialog-actions">
        <button type="button" className="ws-btn" onClick={onClose}>{copy("cancel", "Cancel")}</button>
        <button type="submit" className="ws-btn ws-sidebar-primary" disabled={!name}>{copy("add", "Add")}</button>
      </div>
    </form>
  </WorkspaceDialog>;
}

async function freeChats(query: string, signal: AbortSignal) {
  const found: WorkspaceConversation[] = [];
  for (let offset = 0; offset < 200; offset += 50) {
    const page = await workspaceRequest<{ items: WorkspaceConversation[]; hasMore: boolean }>(`conversations?offset=${offset}&limit=50`, { signal });
    found.push(...page.items);
    if (!page.hasMore) break;
  }
  const needle = query.toLocaleLowerCase();
  return found.filter((chat) => !chat.projectId && !chat.archivedAt && chat.title.toLocaleLowerCase().includes(needle)).map((chat) => ({ id: chat.id, name: chat.title || "…" }));
}

async function libraryDocuments(search: string, signal: AbortSignal) {
  const params = new URLSearchParams({ tab: "all", type: "document", sort: "date", search });
  return (await workspaceRequest<{ items: Picked[] }>(`library?${params}`, { signal })).items.map(({ id, name }) => ({ id, name }));
}

export function AddContext({ taken, repository, onAdd, busy = false }: { taken: readonly string[]; repository: string | null; onAdd: (context: ProjectContext) => void; busy?: boolean }) {
  const copy = useProjectCopy();
  const read = useProjectFiles();
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<"repository" | "chats" | "library" | null>(null);
  const add = (part: Partial<ProjectContext>) => onAdd({ ...emptyContext, ...part });
  const choose = async (input: HTMLInputElement, whole: boolean) => {
    const found = [...(input.files || [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
    input.value = "";
    if (!found.length) return;
    const next = await read(found, whole, taken);
    if (next.length) add({ files: next });
  };
  const pick = (action: () => void) => { setTrigger(null); action(); };
  const label = copy("addContext", "Add context");
  return <>
    <WorkspaceTooltip label={label} side="bottom"><button type="button" className="pc-add" aria-label={label} aria-haspopup="menu" aria-expanded={Boolean(trigger)} disabled={busy} onClick={(event) => setTrigger(trigger ? null : event.currentTarget)}>{busy ? <Spinner size="sm" /> : <WorkspaceIcon name="plus" size={18} />}</button></WorkspaceTooltip>
    {trigger && <WorkspaceMenu trigger={trigger} placement="auto" className="pc-menu" onClose={() => setTrigger(null)}>
      <button type="button" role="menuitem" onClick={() => pick(() => setDialog("repository"))}><WorkspaceIcon name="branch" size={17} />{repository ? copy("changeRepository", "Change repository") : copy("addRepository", "Add repository")}</button>
      <button type="button" role="menuitem" onClick={() => pick(() => setDialog("chats"))}><WorkspaceIcon name="chat" size={17} />{copy("addChats", "Add chats")}</button>
      <hr />
      <button type="button" role="menuitem" onClick={() => pick(() => files.current?.click())}><WorkspaceIcon name="file" size={17} />{copy("uploadFiles", "Upload files")}</button>
      <button type="button" role="menuitem" onClick={() => pick(() => folder.current?.click())}><WorkspaceIcon name="folder" size={17} />{copy("uploadFolder", "Upload folder")}</button>
      <hr />
      <button type="button" role="menuitem" onClick={() => pick(() => setDialog("library"))}><WorkspaceIcon name="library" size={17} />{copy("fromLibrary", "Add from library")}</button>
    </WorkspaceMenu>}
    <input ref={files} type="file" multiple hidden data-project-files="" onChange={(event) => void choose(event.currentTarget, false)} />
    <input ref={(element) => { folder.current = element; if (element) element.webkitdirectory = true; }} type="file" hidden data-project-folder="" onChange={(event) => void choose(event.currentTarget, true)} />
    {dialog && createPortal(<>
      {dialog === "repository" && <RepositoryDialog value={repository ?? ""} onSave={(name) => add({ repository: name })} onClose={() => setDialog(null)} />}
      {dialog === "chats" && <Picker title={copy("addChats", "Add chats")} empty={copy("noFreeChats", "No free chats")} load={freeChats} limit={50} onPick={(chats) => add({ chats })} onClose={() => setDialog(null)} />}
      {dialog === "library" && <Picker title={copy("fromLibrary", "Add from library")} empty={copy("noDocuments", "No documents yet")} load={libraryDocuments} limit={Math.max(0, PROJECT_FILES - taken.length)} onPick={(library) => add({ library })} onClose={() => setDialog(null)} />}
    </>, document.body)}
  </>;
}
