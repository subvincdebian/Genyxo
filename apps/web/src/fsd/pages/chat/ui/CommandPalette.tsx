"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import { Fragment, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useWorkspace, type WorkspaceConversation } from "@/features/workspace";
import { WorkspaceIcon, lockWorkspaceScroll } from "@/shared/ui/workspace";
import { Keys } from "@/shared/ui/Keys";
import { prefersReducedMotion } from "@/shared/lib/motion";
import { getInteractions, getServerInteractions, subscribeInteractions } from "@/shared/lib/interaction-settings";
import { useLanguage } from "@/shared/i18n";
import { Bone, bones, SkeletonShell } from "@/shared/ui/Skeleton";
import { paletteText, type PaletteText } from "../model/palette-copy";
import { COMMANDS, SETTING_PAGES, matchScore, modelIcon, type CommandId } from "../model/commands";
import styles from "./CommandPalette.module.css";

type Result = WorkspaceConversation & { snippet?: string; messageId?: number };
type RecallHit = { n: number; messageId: number; conversationId: number; title: string; sender: "user" | "bot"; createdAt: string; snippet: string };
type Ask = { question: string; status: "loading" | "done" | "error"; answer?: string; hits?: RecallHit[]; error?: string };
type Scope = "models" | "skills" | "settings";
const TABS = ["all", "chats", "projects", "library", "scheduled", "plugins", "actions"] as const;
type Tab = (typeof TABS)[number];
type FileHit = { id: number; name: string; type: "image" | "video" | "document"; updatedAt?: string; createdAt?: string };
type Task = { id: number; title: string; summary: string };
type Connector = { id: string; name: string; description: string; status: string };
type Row = {
  key: string;
  group: string;
  title: ReactNode;
  label: string;
  hint?: ReactNode;
  meta?: string;
  icon?: string;
  image?: string;
  binding?: string;
  current?: boolean;
  opens?: boolean;
  run: () => void;
};

const SCOPE_ICONS: Record<Scope, string> = { models: "cube", skills: "sparkles", settings: "settings" };

async function askChats(question: string, signal: AbortSignal) {
  const token = localStorage.getItem("authToken");
  const response = await fetch("/api/chat/recall", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(Array.isArray(data.message) ? data.message.join(". ") : data.message || "Chat search is unavailable right now.");
  return data as { answer: string; hits: RecallHit[] };
}

const when = (iso: string, lang: string) => new Date(iso).toLocaleDateString(lang, { month: "short", day: "numeric", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });

function Match({ text, query }: { text: string; query: string }) {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return <>{text}</>;
  const parts: ReactNode[] = [];
  const source = text.toLocaleLowerCase();
  let from = 0;
  let index = source.indexOf(term);
  while (index !== -1) {
    parts.push(text.slice(from, index), <mark key={index}>{text.slice(index, index + term.length)}</mark>);
    from = index + term.length;
    index = source.indexOf(term, from);
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
}

/** The answer from past chats, with [n] marks that open the message they cite. */
function AskAnswer({ ask, copy, lang, onOpen, onRetry }: { ask: Ask; copy: PaletteText; lang: string; onOpen: (hit: RecallHit) => void; onRetry: () => void }) {
  if (ask.status === "loading")
    return <div className={styles.ask} aria-live="polite"><div className={styles.askHead}><WorkspaceIcon name="sparkles" size={15} /><span>{copy("asking")}</span></div><div className={styles.shimmer} aria-hidden="true"><Bone height={11} /><Bone width="92%" height={11} /><Bone width="60%" height={11} /></div></div>;
  if (ask.status === "error")
    return <div className={styles.ask} role="alert"><div className={styles.askHead}><WorkspaceIcon name="sparkles" size={15} /><span>{ask.error}</span></div><button type="button" className={styles.askRetry} onClick={onRetry}>{copy("retry")}</button></div>;
  const hits = ask.hits || [];
  const byNumber = new Map(hits.map((hit) => [hit.n, hit]));
  const cited = hits.filter((hit) => (ask.answer || "").includes(`[${hit.n}]`));
  const shown = (cited.length ? cited : hits).slice(0, 4);
  return <div className={styles.ask} aria-live="polite">
    <div className={styles.askHead}><WorkspaceIcon name="sparkles" size={15} /><span>{copy("answered")}</span></div>
    <p className={styles.askAnswer}>{(ask.answer || "").split(/(\[\d+\])/g).map((part, index) => {
      const hit = /^\[(\d+)\]$/.test(part) ? byNumber.get(Number(part.slice(1, -1))) : undefined;
      return hit ? <button key={index} type="button" className={styles.cite} title={`${hit.title} · ${when(hit.createdAt, lang)}`} onClick={() => onOpen(hit)}>{hit.n}</button> : <span key={index}>{part}</span>;
    })}</p>
    {shown.length > 0 && <ul className={styles.hits}>{shown.map((hit) => <li key={hit.messageId}><button type="button" onClick={() => onOpen(hit)}>
      <span className={styles.hitN}>{hit.n}</span>
      <span className={styles.hitCopy}><strong>{hit.title}</strong><small>{when(hit.createdAt, lang)} · {copy(hit.sender === "user" ? "you" : "assistant")}</small><span>{hit.snippet}</span></span>
    </button></li>)}</ul>}
  </div>;
}

type Preset = { id: number; name: string; description?: string };
// One palette is open at a time; its "Ask your chats" request lives here, outside render.
const askAbort: { current: AbortController | null } = { current: null };

/**
 * Ctrl+K: one place to reach everything with the keyboard. Type to search
 * chats, actions, models, skills, projects and settings at once; "Change
 * model" and the like narrow the list to one kind; ">" shows only actions.
 */
export function CommandPalette({ onClose, onCommand, initialScope }: { onClose: () => void; onCommand: (id: CommandId) => void; initialScope?: Scope }) {
  const { conversations, projects, request, selectChat, selectedChatId } = useWorkspace();
  const { lang } = useLanguage();
  const copy = useMemo(() => paletteText(lang), [lang]);
  const [tab, setTab] = useState<Tab>("all");
  const [files, setFiles] = useState<{ query: string; items: FileHit[]; failed?: boolean } | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [connectors, setConnectors] = useState<Connector[] | null>(null);
  const { settings } = useSyncExternalStore(subscribeInteractions, getInteractions, getServerInteractions);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope | null>(initialScope || null);
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<{ query: string; items: Result[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [presets, setPresets] = useState<Preset[] | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const inputId = `${listId}-input`;
  const dialogId = `${listId}-dialog`;

  // Models come from the chat's own picker, so the list always matches the plan and providers.
  const [models] = useState(() => {
    const select = typeof document === "undefined" ? null : (document.getElementById("modelSelect") as HTMLSelectElement | null);
    return select ? Array.from(select.options).filter((option) => !option.disabled && option.value).map((option) => ({ value: option.value, label: (option.textContent || option.value).replace(/\s*\([^)]*\bcr\)\s*$/, "").trim(), cost: /\((\d+)\s*cr\)/.exec(option.textContent || "")?.[1], current: option.value === select.value })) : [];
  });

  useEffect(() => {
    const node = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    const unlock = lockWorkspaceScroll();
    node?.showModal();
    input.current?.focus();
    return () => { node?.close(); unlock(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => () => askAbort.current?.abort(), []);

  const text = query.trim();
  const typedCommand = text.startsWith(">");
  const commandsOnly = typedCommand || tab === "actions";
  const term = typedCommand ? text.slice(1).trim() : text;
  const shows = (kind: Tab) => !scope && !commandsOnly && (tab === kind || (tab === "all" && term.length > 0));

  // Skills load the first time they could be shown.
  const wantPresets = scope === "skills" || (!scope && tab === "all" && term.length > 0);
  useEffect(() => {
    if (!wantPresets || presets) return;
    let live = true;
    request<{ items: Preset[] }>("presets").then((data) => { if (live) setPresets(data.items || []); }).catch(() => { if (live) setPresets([]); });
    return () => { live = false; };
  }, [wantPresets, presets, request]);

  // Chats: titles and messages on the server, debounced.
  const searchChats = shows("chats") && term.length > 0;
  useEffect(() => {
    if (!searchChats) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      request<{ items: Result[] }>(`conversations?search=${encodeURIComponent(term)}&limit=20&archived=all`, { signal: abort.signal })
        .then((data) => { if (!abort.signal.aborted) setFound({ query: term, items: data.items || [] }); })
        .catch(() => { if (!abort.signal.aborted) setFound({ query: term, items: [] }); })
        .finally(() => { if (!abort.signal.aborted) setSearching(false); });
    }, 220);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [searchChats, term, request]);

  const wantFiles = shows("library");
  useEffect(() => {
    if (!wantFiles) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      request<{ items: FileHit[] }>(`library?tab=all&sort=date&limit=20${term ? `&search=${encodeURIComponent(term)}` : ""}`, { signal: abort.signal })
        .then((data) => { if (!abort.signal.aborted) setFiles({ query: term, items: data.items || [] }); })
        .catch(() => { if (!abort.signal.aborted) setFiles({ query: term, items: [], failed: true }); });
    }, term ? 220 : 0);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [wantFiles, term, request]);
  const wantTasks = shows("scheduled") && !tasks;
  useEffect(() => {
    if (!wantTasks) return;
    let live = true;
    request<{ items: Task[] }>("scheduled").then((data) => { if (live) setTasks(data.items || []); }).catch(() => { if (live) setTasks([]); });
    return () => { live = false; };
  }, [wantTasks, request]);
  const wantConnectors = shows("plugins") && !connectors;
  useEffect(() => {
    if (!wantConnectors) return;
    let live = true;
    let token: string | null = null;
    try { token = localStorage.getItem("authToken"); } catch { token = null; }
    fetch("/api/integrations", { credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : undefined })
      .then((response) => (response.ok ? (response.json() as Promise<{ plugins?: Connector[] }>) : { plugins: [] }))
      .then((data) => { if (live) setConnectors(data.plugins || []); })
      .catch(() => { if (live) setConnectors([]); });
    return () => { live = false; };
  }, [wantConnectors]);
  const pickTab = (next: Tab) => {
    setTab(next);
    setActive(0);
    setAsk(null);
    list.current?.scrollTo(0, 0);
    input.current?.focus({ preventScroll: true });
  };

  /** The palette lifts away, then closes; an action runs once focus is back. */
  const dismiss = (after?: () => void) => {
    const node = document.getElementById(dialogId);
    const done = () => {
      onClose();
      if (after) requestAnimationFrame(() => requestAnimationFrame(after));
    };
    if (!node || prefersReducedMotion()) { done(); return; }
    if (node.hasAttribute("data-closing")) return;
    node.setAttribute("data-closing", "");
    window.setTimeout(done, 150);
  };
  // Actions run after the dialog has closed and given focus back, so they can move it.
  const finish = (action: () => void) => dismiss(action);
  const runAsk = (question = term) => {
    askAbort.current?.abort();
    const abort = new AbortController();
    askAbort.current = abort;
    setAsk({ question, status: "loading" });
    askChats(question, abort.signal)
      .then((data) => { if (!abort.signal.aborted) setAsk({ question, status: "done", answer: data.answer, hits: data.hits }); })
      .catch((caught) => { if (!abort.signal.aborted) setAsk({ question, status: "error", error: caught.message }); });
  };
  const openHit = (hit: RecallHit) => finish(() => {
    selectChat(hit.conversationId);
    document.dispatchEvent(new CustomEvent("genyxo:focus-message", { detail: { id: hit.messageId } }));
  });
  const enter = (next: Scope) => { setScope(next); setQuery(""); setActive(0); setAsk(null); document.getElementById(inputId)?.focus(); };

  const rows = useMemo(() => {
    const out: Row[] = [];
    const binding = (id: string) => (settings.shortcuts[id]?.enabled ? settings.shortcuts[id].binding : undefined);
    const commandRow = (id: CommandId, group: string): Row | null => {
      const command = COMMANDS.find((item) => item.id === id);
      if (!command) return null;
      const scopeFor: Partial<Record<CommandId, Scope>> = { effort: "models", settings: "settings", skills: "skills" };
      const target = scopeFor[id];
      return {
        key: `cmd-${id}`,
        group,
        label: copy(`c.${id}`),
        title: <Match text={copy(`c.${id}`)} query={term} />,
        hint: copy(`h.${id}`),
        icon: command.icon,
        binding: binding(id === "help" ? "help" : id),
        opens: Boolean(target) || id === "projects",
        run: target ? () => enter(target) : id === "projects" ? () => { setQuery(""); pickTab("projects"); } : () => finish(() => onCommand(id)),
      };
    };
    const modelRows = (limit: number, group: string) =>
      models
        .map((model) => ({ model, score: matchScore(term, model.label, `${model.value} model`) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => (term ? b.score - a.score || a.model.label.length - b.model.label.length : 0))
        .slice(0, limit)
        .map(({ model }): Row => ({
          key: `model-${model.value}`,
          group,
          label: model.label,
          title: <Match text={model.label} query={term} />,
          hint: model.cost ? copy("credits", { count: model.cost }) : copy(model.value === "auto" ? "auto" : "free"),
          image: modelIcon(model.value),
          current: model.current,
          run: () => finish(() => {
            const select = document.getElementById("modelSelect") as HTMLSelectElement | null;
            if (!select) return;
            select.value = model.value;
            select.dispatchEvent(new Event("change", { bubbles: true }));
            document.dispatchEvent(new CustomEvent("genyxo:workspace-notify", { detail: { message: copy("using", { name: model.label }), type: "success" } }));
            document.getElementById("userInput")?.focus();
          }),
        }));
    const skillRows = (limit: number, group: string) =>
      (presets || [])
        .filter((preset) => matchScore(term, preset.name, preset.description || "") > 0)
        .slice(0, limit)
        .map((preset): Row => ({
          key: `skill-${preset.id}`,
          group,
          label: preset.name,
          title: <Match text={preset.name} query={term} />,
          hint: preset.description || copy("skills"),
          icon: "sparkles",
          run: () => finish(() => {
            document.dispatchEvent(new CustomEvent("genyxo:composer-mention", { detail: { kind: "skill", id: String(preset.id), name: preset.name } }));
            document.getElementById("userInput")?.focus();
          }),
        }));
    const projectRows = (limit: number, group: string) =>
      projects
        .filter((project) => !project.archivedAt && matchScore(term, project.name) > 0)
        .slice(0, limit)
        .map((project): Row => ({
          key: `project-${project.id}`,
          group,
          label: project.name,
          title: <Match text={project.name} query={term} />,
          meta: copy("project"),
          icon: "folder",
          run: () => finish(() => router.push(`/projects?id=${project.id}`)),
        }));
    const settingRows = (limit: number, group: string) =>
      SETTING_PAGES
        .map((page) => ({ page, score: matchScore(term, copy(`s.${page.id}`), `${page.title} ${page.keywords}`) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => (term ? b.score - a.score : 0))
        .slice(0, limit)
        .map(({ page }): Row => ({
          key: `setting-${page.id}`,
          group,
          label: copy(`s.${page.id}`),
          title: <Match text={copy(`s.${page.id}`)} query={term} />,
          meta: copy("settings"),
          icon: page.icon,
          run: () => finish(() => router.push(`/profile#${page.id}`)),
        }));
    const chatRow = (chat: Result, group: string): Row => ({
      key: `chat-${chat.id}`,
      group,
      label: chat.title,
      title: <Match text={chat.title} query={term} />,
      hint: chat.snippet ? <Match text={chat.snippet} query={term} /> : undefined,
      meta: projects.find((project) => project.id === chat.projectId)?.name || when(chat.lastActivityAt || chat.updatedAt || chat.createdAt, lang),
      icon: chat.archivedAt ? "archive" : "chat",
      current: chat.id === selectedChatId,
      run: () => finish(() => {
        selectChat(chat.id);
        if (chat.messageId) document.dispatchEvent(new CustomEvent("genyxo:focus-message", { detail: { id: chat.messageId } }));
      }),
    });

    const fileRows = (limit: number): Row[] => (files && files.query === term ? files.items : []).slice(0, limit).map((file) => ({
      key: `file-${file.id}`,
      group: copy("library"),
      label: file.name,
      title: <Match text={file.name} query={term} />,
      meta: copy(file.type),
      icon: file.type === "image" ? "image" : file.type === "video" ? "play" : "file",
      run: () => finish(() => router.push(`/library?q=${encodeURIComponent(file.name)}`)),
    }));
    const taskRows = (limit: number): Row[] => (tasks || []).filter((task) => matchScore(term, task.title, task.summary) > 0).slice(0, limit).map((task) => ({
      key: `task-${task.id}`,
      group: copy("scheduled"),
      label: task.title,
      title: <Match text={task.title} query={term} />,
      icon: "clock",
      run: () => finish(() => router.push(`/scheduled?q=${encodeURIComponent(task.title)}`)),
    }));
    const pluginRows = (limit: number): Row[] => (connectors || [])
      .map((plugin) => ({ plugin, score: matchScore(term, plugin.name, plugin.description) + (plugin.status === "connected" ? 2 : 0) }))
      .filter(({ plugin }) => matchScore(term, plugin.name, plugin.description) > 0)
      .sort((a, b) => b.score - a.score || a.plugin.name.localeCompare(b.plugin.name))
      .slice(0, limit)
      .map(({ plugin }) => ({
        key: `plugin-${plugin.id}`,
        group: copy("plugins"),
        label: plugin.name,
        title: <Match text={plugin.name} query={term} />,
        meta: copy(plugin.status === "connected" ? "connected" : "plugin"),
        icon: "plugins",
        run: () => finish(() => router.push(`/plugins/${encodeURIComponent(plugin.id)}`)),
      }));

    if (scope === "models") return modelRows(80, "");
    if (scope === "skills") return skillRows(60, "");
    if (scope === "settings") return settingRows(20, "");

    if (tab === "projects" && !typedCommand) return projectRows(60, "");
    if (tab === "library" && !typedCommand) return fileRows(20).map((row) => ({ ...row, group: "" }));
    if (tab === "scheduled" && !typedCommand) return taskRows(60).map((row) => ({ ...row, group: "" }));
    if (tab === "plugins" && !typedCommand) return pluginRows(80).map((row) => ({ ...row, group: "" }));
    if (tab === "chats" && !typedCommand && !term) return conversations.filter((chat) => !chat.archivedAt).slice(0, 40).map((chat) => chatRow(chat, ""));

    if (!term) {
      const suggested = COMMANDS.filter((command) => command.suggested).map((command) => commandRow(command.id, copy("quick"))).filter(Boolean) as Row[];
      if (commandsOnly) return COMMANDS.map((command) => commandRow(command.id, copy("actions"))).filter(Boolean) as Row[];
      out.push(...suggested);
      out.push(...conversations.filter((chat) => !chat.archivedAt).slice(0, 6).map((chat) => chatRow(chat, copy("recent"))));
      return out;
    }
    const actions = COMMANDS
      .map((command) => ({ command, score: matchScore(term, copy(`c.${command.id}`), `${command.title} ${command.keywords || ""} ${copy(`h.${command.id}`)}`) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, commandsOnly ? 20 : 5)
      .map(({ command }) => commandRow(command.id, copy("actions")))
      .filter(Boolean) as Row[];
    if (commandsOnly) return actions;
    if (tab === "all") out.push(...actions, ...projectRows(3, copy("projects")), ...fileRows(4), ...taskRows(3), ...pluginRows(4), ...modelRows(4, copy("models")), ...skillRows(3, copy("skills")), ...settingRows(3, copy("settings")));
    // Matching actions come first; asking across all chats leads the chat results.
    const chats = found && found.query === term ? found.items : [];
    if (term.length >= 3)
      out.push({ key: "ask", group: copy("chats"), label: copy("ask"), title: copy("ask"), hint: copy("askHint", { name: term }), icon: "sparkles", run: () => runAsk() });
    out.push(...chats.slice(0, 12).map((chat) => chatRow(chat, copy("chats"))));
    return out;
    // `enter`, `finish` and `runAsk` only close over refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, term, commandsOnly, models, presets, projects, conversations, found, settings.shortcuts, selectedChatId, tab, typedCommand, files, tasks, connectors, copy, lang]);

  const current = Math.min(active, Math.max(0, rows.length - 1));
  const move = (step: number) => {
    if (!rows.length) return;
    const next = (current + step + rows.length) % rows.length;
    setActive(next);
    document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
  };
  const waiting = (searchChats && (searching || !found || found.query !== term)) || (wantFiles && files?.query !== term) || wantTasks || wantConnectors || (scope === "skills" && !presets);
  const failed = tab === "library" && files?.failed;

  return (
    <dialog
      ref={dialog}
      id={dialogId}
      className={`ws-dialog gx-own-motion ${styles.palette}`}
      aria-label={copy("placeholder")}
      onCancel={(event) => { event.preventDefault(); if (scope) { setScope(null); setQuery(""); } else dismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}
    >
      <div className={styles.field}>
        <WorkspaceIcon name="search" size={18} />
        {scope && (
          <button type="button" className={styles.scope} onClick={() => { setScope(null); setQuery(""); input.current?.focus(); }} aria-label={`${copy("clear")}: ${copy(scope)}`}>
            <WorkspaceIcon name={SCOPE_ICONS[scope]} size={13} />
            {copy(scope)}
            <WorkspaceIcon name="close" size={12} />
          </button>
        )}
        <input
          ref={input}
          id={inputId}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={rows.length ? `${listId}-${current}` : undefined}
          aria-autocomplete="list"
          aria-label={copy("placeholder")}
          placeholder={scope ? "" : tab === "all" ? copy("search") : copy("find", { name: copy(tab) })}
          value={query}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            if (ask && event.target.value.trim() !== ask.question) { askAbort.current?.abort(); setAsk(null); }
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
            else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
            else if (event.key === "Home" && event.ctrlKey) { event.preventDefault(); setActive(0); }
            else if (event.key === "Enter") { event.preventDefault(); rows[current]?.run(); }
            else if (event.key === "Backspace" && !query && scope) { event.preventDefault(); setScope(null); }
            else if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && !scope && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
              const field = event.currentTarget;
              const step = event.key === "ArrowRight" ? 1 : -1;
              if (field.selectionStart !== field.selectionEnd || field.selectionStart !== (step > 0 ? query.length : 0)) return;
              event.preventDefault();
              pickTab(TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]);
            }
            else if (event.key === "Tab" && rows[current]?.opens) { event.preventDefault(); rows[current].run(); }
          }}
        />
        <button
          type="button"
          className={styles.clear}
          aria-label={copy(query ? "clear" : "close")}
          onClick={() => {
            if (!query) { dismiss(); return; }
            setQuery("");
            setActive(0);
            input.current?.focus();
          }}
        >
          <WorkspaceIcon name="close" size={16} />
        </button>
      </div>
      {!scope && <div className={styles.tabs} role="tablist" aria-label={copy("types")}>{TABS.map((item) => <button key={item} type="button" role="tab" id={`${listId}-tab-${item}`} tabIndex={-1} aria-selected={item === tab} aria-controls={listId} onMouseDown={(event) => event.preventDefault()} onClick={() => pickTab(item)}>{copy(item)}</button>)}</div>}
      <div ref={list} className={styles.list} role="listbox" id={listId} aria-label={copy(tab)} aria-busy={waiting}>
        {ask && <AskAnswer ask={ask} copy={copy} lang={lang} onOpen={openHit} onRetry={() => runAsk(ask.question)} />}
        {rows.map((row, index) => (
          <Fragment key={row.key}>
            {row.group && row.group !== rows[index - 1]?.group && <div className={styles.group} role="presentation">{row.group}</div>}
            <button
              type="button"
              role="option"
              id={`${listId}-${index}`}
              aria-selected={index === current}
              className={styles.row}
              data-active={index === current || undefined}
              onMouseMove={() => { if (index !== current) setActive(index); }}
              onClick={row.run}
            >
              <span className={styles.icon} aria-hidden="true">
                {row.image ? <SafeImage src={row.image} alt="" width={16} height={16} /> : <WorkspaceIcon name={row.icon || "grid"} size={16} />}
              </span>
              <span className={styles.copy}>
                <strong>{row.title}</strong>
                {row.hint && <small>{row.hint}</small>}
              </span>
              {row.meta && <span className={styles.meta}>{row.meta}</span>}
              {row.current && <span className={styles.current} aria-hidden="true"><WorkspaceIcon name="check" size={15} /></span>}
              {row.binding && <Keys binding={row.binding} size="sm" className={styles.shortcut} />}
              {row.opens && <WorkspaceIcon name="chevron" size={14} />}
              <span className={styles.enter} aria-hidden="true">↵</span>
            </button>
          </Fragment>
        ))}
        {waiting && <SkeletonShell label={copy("loading")}>{bones(rows.length ? 2 : 6, (index) => <span key={index} className={styles.row}><Bone width={32} height={32} radius={9} /><Bone width={`${34 + ((index * 19) % 36)}%`} height={13} /><span style={{ marginLeft: "auto" }}><Bone width={58} height={11} /></span></span>)}</SkeletonShell>}
        {!rows.length && !waiting && <div className={styles.empty}>{failed ? copy("failed") : term ? copy("none", { name: term }) : copy("nothing")}</div>}
      </div>
      <footer className={styles.footer}>
        <span><Keys keys={["↑", "↓"]} size="sm" /> {copy("move")}</span>
        <span><Keys keys={["↵"]} size="sm" /> {copy("open")}</span>
        {!scope && <span><Keys keys={["←", "→"]} size="sm" /> {copy("types")}</span>}
        <span><Keys keys={["Esc"]} size="sm" /> {copy("close")}</span>
        <span className={styles.footerEnd}><Keys keys={["Ctrl", "/"]} size="sm" /> {copy("allKeys")}</span>
      </footer>
    </dialog>
  );
}
