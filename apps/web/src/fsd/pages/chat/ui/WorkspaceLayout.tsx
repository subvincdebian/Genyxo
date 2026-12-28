"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { matchesShortcut } from "@/shared/lib/interaction-settings";
import { leaveGhost } from "@/shared/lib/motion";
import { ShortcutHelp } from "@/shared/ui/ShortcutHelp";
import { usePathname, useRouter } from "next/navigation";
import { WorkspaceProvider, useWorkspace, type WorkspaceConversation } from "@/features/workspace";
import { WorkspaceSidebar } from "@/widgets/workspace/ui/WorkspaceSidebar";
import { CanvasPanel } from "@/widgets/canvas";
import { mapAnswer, MapCardsHost, MapsHome } from "@/widgets/maps";
import { AnswerMap, IntelligenceHost, MemoryManager, ReaderView, ReplyNotifier, SelectionMenu, TaskPanel, ThinkingOrbs } from "@/widgets/chat";
import { WorkspaceIcon, WorkspaceTooltip, lockWorkspaceScroll } from "@/shared/ui/workspace";
import { useLanguage } from "@/shared/i18n";
import { isChatPath } from "@/shared/lib/chat-url";
import { ChatPage } from "./ChatPage";
import { CommandPalette } from "./CommandPalette";
import type { CommandId } from "../model/commands";
import { WorkspaceProjectDialog } from "./WorkspaceProjectDialog";

// Sidebar widths in px. Dragging the edge below `snap` folds it into the rail.
const SIDEBAR = { fallback: 280, min: 220, max: 480, snap: 150, step: 16 };
// Keep at least this much room for the chat beside a wide sidebar.
const sidebarMax = () => Math.max(SIDEBAR.min, Math.min(SIDEBAR.max, innerWidth - 600));
const clampSidebar = (value: number) => Math.round(Math.min(sidebarMax(), Math.max(SIDEBAR.min, value)));
const storeSidebar = (key: string, value: string) => { try { localStorage.setItem(`genyxo:sidebar-${key}`, value); } catch { /* Storage is optional. */ } };
// A toast drifts down and fades when it goes, however it is dismissed.
const toastExit = (node: HTMLDivElement | null) => () => leaveGhost(node, [{ opacity: 1, transform: "none", filter: "blur(0)" }, { opacity: 0, transform: "translateY(10px) scale(.96)", filter: "blur(4px)" }], 220);
// Shortcuts that run a command straight away. Esc (stop) lives with the chat and
// ↑ (edit last message) only works in an empty message box, so both are handled apart.
const KEY_COMMANDS: CommandId[] = ["sidebar", "new", "focus", "attach", "effort", "help", "delete", "settings", "instructions", "dictate", "voice", "regenerate", "copyLast", "copyCode", "prevChat", "nextChat"];
/** Chats in the order the sidebar shows them: latest activity first. */
const recentChats = (conversations: WorkspaceConversation[], limit = Infinity) =>
  conversations
    .filter((chat) => !chat.archivedAt)
    .slice()
    .sort((a, b) => new Date(b.lastActivityAt || b.updatedAt || b.createdAt).getTime() - new Date(a.lastActivityAt || a.updatedAt || a.createdAt).getTime() || b.id - a.id)
    .slice(0, limit);

function WorkspaceFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { startNewChat, projects, conversations, selectChat, selectedChatId } = useWorkspace();
  const { t } = useLanguage();
  const [collapsed, setCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR.fallback);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ message: string; type: string } | null>(null);
  const [preset, setPreset] = useState<{ presetId: number; name: string } | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const toggle = useCallback(() => {
    if (window.matchMedia("(max-width: 767px)").matches) setMobileOpen((value) => !value);
    else setCollapsed((value) => { storeSidebar("collapsed", String(!value)); return !value; });
  }, []);
  const setRail = useCallback((value: boolean) => { storeSidebar("collapsed", String(value)); setCollapsed(value); }, []);
  const commitWidth = useCallback((value: number) => { storeSidebar("width", String(value)); setSidebarWidth(value); }, []);
  /**
   * Drag the sidebar edge: the width follows the pointer with no easing, and
   * crossing the snap point folds it into the rail (or out of it) with the
   * shell's own grid transition, as in ChatGPT.
   */
  const startResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const shell = frameRef.current;
    if (event.button !== 0 || !shell) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const left = shell.getBoundingClientRect().left;
    let rail = collapsed;
    let width = sidebarWidth;
    // A data attribute, not a class: React rewrites className when the rail toggles.
    let settle: ReturnType<typeof setTimeout> | undefined;
    shell.dataset.resizing = "true";
    const move = (moveEvent: PointerEvent) => {
      const x = moveEvent.clientX - left;
      if (x < SIDEBAR.snap !== rail) {
        rail = !rail;
        // Let the fold animate, then go back to following the pointer.
        delete shell.dataset.resizing;
        clearTimeout(settle);
        settle = setTimeout(() => { shell.dataset.resizing = "true"; }, 260);
        setRail(rail);
      }
      if (!rail) { width = clampSidebar(x); shell.style.setProperty("--ws-sidebar-width", `${width}px`); }
    };
    const end = () => {
      clearTimeout(settle);
      delete shell.dataset.resizing;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      commitWidth(width);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }, [collapsed, sidebarWidth, setRail, commitWidth]);
  const resizeByKey = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter") { event.preventDefault(); setRail(!collapsed); return; }
    const delta = event.key === "ArrowRight" ? SIDEBAR.step : event.key === "ArrowLeft" ? -SIDEBAR.step : 0;
    if (!delta && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    if (collapsed) { if (delta > 0 || event.key === "End") setRail(false); return; }
    if (event.key === "Home" || (delta < 0 && sidebarWidth <= SIDEBAR.min)) { setRail(true); return; }
    commitWidth(event.key === "End" ? sidebarMax() : clampSidebar(sidebarWidth + delta));
  }, [collapsed, sidebarWidth, setRail, commitWidth]);
  /** One place that does what a shortcut or the command palette asks for. */
  const runCommand = useCallback((id: CommandId) => {
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();
    const chat = (action: string) => document.dispatchEvent(new CustomEvent("genyxo:chat-command", { detail: { action } }));
    const go = (path: string) => router.push(path);
    switch (id) {
      case "new": startNewChat(); break;
      case "sidebar": toggle(); break;
      case "help": setShortcutsOpen(true); break;
      case "settings": go("/profile"); break;
      case "instructions": go("/profile#personalization"); break;
      case "library": case "plugins": case "scheduled": case "maps": go(`/${id}`); break;
      case "focus": document.getElementById("userInput")?.focus(); break;
      case "attach": click("#fileInput"); break;
      case "effort": click("#customModelSelect"); break;
      case "dictate": click("#voiceBtn"); break;
      case "voice": void import("@/widgets/chat/model/voice-session").then((voice) => (voice.getVoiceSnapshot().active ? voice.stopVoice() : voice.startVoice())); break;
      case "web": case "research": case "agent":
        document.dispatchEvent(new CustomEvent("genyxo:composer-mode", { detail: { mode: id === "web" ? "search" : id } }));
        document.getElementById("userInput")?.focus();
        break;
      case "stop": chat("stop"); break;
      case "regenerate": chat("regenerate"); break;
      case "copyLast": chat("copy-last"); break;
      case "copyCode": chat("copy-code"); break;
      case "editLast": chat("edit-last"); break;
      case "readAloud": chat("read-aloud"); break;
      case "delete": if (selectedChatId) document.dispatchEvent(new CustomEvent("genyxo:shortcut-delete")); break;
      case "prevChat": case "nextChat": {
        const list = recentChats(conversations);
        if (!list.length) break;
        const at = list.findIndex((item) => item.id === selectedChatId);
        const next = at < 0 ? 0 : at + (id === "nextChat" ? 1 : -1);
        if (!list[next]) break;
        // The chat travels through the list in depth: down for the next one, up for the previous.
        document.documentElement.dataset.gxNavIntent = id === "nextChat" ? "next" : "prev";
        selectChat(list[next].id);
        break;
      }
      default: break;
    }
  }, [router, startNewChat, toggle, conversations, selectedChatId, selectChat]);
  useEffect(() => {
    // Legacy message actions use this optional icon font. Loading it after
    // hydration keeps an unavailable CDN from suspending the workspace layout.
    if (document.querySelector('link[data-workspace-icons]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css";
    link.dataset.workspaceIcons = "true";
    document.head.appendChild(link);
  }, []);
  useEffect(() => {
    queueMicrotask(() => {
      try {
        setCollapsed(localStorage.getItem("genyxo:sidebar-collapsed") === "true");
        const stored = Number(localStorage.getItem("genyxo:sidebar-width"));
        if (stored) setSidebarWidth(clampSidebar(stored));
      } catch { /* Storage is optional. */ }
    });
    const toggleEvent = () => toggle();
    const projectEvent = (e: Event) => setProjectId((e as CustomEvent).detail.id);
    const notify = (e: Event) => setToast((e as CustomEvent).detail);
    const presetEvent = (e: Event) => setPreset((e as CustomEvent).detail.presetId ? (e as CustomEvent).detail : null);
    const resetPreset = () => setPreset(null);
    const backgroundReady = () => startNewChat();
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || document.documentElement.dataset.gxShortcutRecording || document.querySelector("dialog[open]")) return;
      if (matchesShortcut(event, "search")) { event.preventDefault(); setSearchOpen(open => !open); return; }
      // ↑ in an empty message box brings back the last message, as in Slack, Claude and Codex.
      if (matchesShortcut(event, "editLast")) {
        const field = event.target as HTMLTextAreaElement | null;
        if (field?.id === "userInput" && !field.value) { event.preventDefault(); runCommand("editLast"); }
        return;
      }
      const id = KEY_COMMANDS.find((command) => matchesShortcut(event, command));
      if (id) { event.preventDefault(); runCommand(id); return; }
      const recent = recentChats(conversations, 9);
      const index = Array.from({ length: 9 }, (_, i) => i).find(i => matchesShortcut(event, `recent${i + 1}`));
      if (index !== undefined && recent[index]) { event.preventDefault(); selectChat(recent[index].id); }
    };
    document.addEventListener("genyxo:workspace-toggle", toggleEvent);
    document.addEventListener("genyxo:workspace-project", projectEvent);
    document.addEventListener("genyxo:workspace-notify", notify);
    document.addEventListener("genyxo:workspace-preset", presetEvent);
    document.addEventListener("genyxo:workspace-new", resetPreset);
    document.addEventListener("genyxo:workspace-select", resetPreset);
    document.addEventListener("genyxo:shortcut-background-ready", backgroundReady);
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("genyxo:workspace-toggle", toggleEvent);
      document.removeEventListener("genyxo:workspace-project", projectEvent);
      document.removeEventListener("genyxo:workspace-notify", notify);
      document.removeEventListener("genyxo:workspace-preset", presetEvent);
      document.removeEventListener("genyxo:workspace-new", resetPreset);
      document.removeEventListener("genyxo:workspace-select", resetPreset);
      document.removeEventListener("genyxo:shortcut-background-ready", backgroundReady);
      document.removeEventListener("keydown", keydown);
    };
  }, [toggle, startNewChat, conversations, selectChat, runCommand]);
  useEffect(() => { queueMicrotask(() => setMobileOpen(false)); }, [pathname]);
  useEffect(() => {
    const resize = () => { setIsMobile(innerWidth < 768); if (innerWidth >= 768) setMobileOpen(false); };
    resize();
    window.addEventListener("resize", resize); return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const unlock = lockWorkspaceScroll();
    const aside = asideRef.current;
    aside?.querySelector<HTMLElement>("button,a")?.focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setMobileOpen(false); }
      if (event.key === "Tab") {
        const controls = Array.from(aside?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input') || []).filter((node) => node.getClientRects().length);
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", handle);
    return () => { unlock(); document.removeEventListener("keydown", handle); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, [mobileOpen]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 4800); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => {
    const timers = new Map<Element, ReturnType<typeof setTimeout>>();
    const activity = (event: Event) => {
      const node = event.target;
      if (!(node instanceof HTMLElement) || !frameRef.current?.contains(node)) return;
      node.classList.add("ws-is-scrolling"); clearTimeout(timers.get(node));
      timers.set(node, setTimeout(() => { node.classList.remove("ws-is-scrolling"); timers.delete(node); }, 700));
    };
    document.addEventListener("scroll", activity, true);
    return () => { document.removeEventListener("scroll", activity, true); timers.forEach(clearTimeout); };
  }, []);
  return <div ref={frameRef} className={`workspace-shell${collapsed ? " is-collapsed" : ""}${mobileOpen ? " is-mobile-open" : ""}`} style={{ "--ws-sidebar-width": `${sidebarWidth}px` } as CSSProperties}>
    {mobileOpen && <button className="workspace-drawer-backdrop" tabIndex={-1} aria-label={t("workspace.close_navigation", "Close navigation")} onClick={() => setMobileOpen(false)}/>}
    <aside id="sidebar" ref={asideRef} className="workspace-sidebar" inert={isMobile && !mobileOpen ? true : undefined} role={isMobile && mobileOpen ? "dialog" : undefined} aria-modal={isMobile && mobileOpen ? true : undefined} aria-label={t("workspace.navigation", "Workspace navigation")}><WorkspaceSidebar collapsed={collapsed && !isMobile} onToggle={toggle} onSearch={() => { setMobileOpen(false); setSearchOpen(true); }} onCloseMobile={() => setMobileOpen(false)}/>
      {!isMobile && <div className="workspace-sidebar-resizer" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t("workspace.resize_sidebar", "Resize sidebar")} aria-valuemin={0} aria-valuemax={SIDEBAR.max} aria-valuenow={collapsed ? 0 : sidebarWidth} onPointerDown={startResize} onDoubleClick={() => setRail(!collapsed)} onKeyDown={resizeByKey}/>}
    </aside>
    <div className="workspace-main" inert={mobileOpen ? true : undefined}>
      <AnswerMap.Provider value={mapAnswer}><ChatPage isChatRoute={isChatPath(pathname) || pathname === "/maps"}>{children}</ChatPage></AnswerMap.Provider>
      <CanvasPanel active={isChatPath(pathname) || pathname === "/maps"}/>
      <MapCardsHost/>
      <ThinkingOrbs/>
      <ReplyNotifier/>
      <ReaderView/>
      <SelectionMenu/>
      <IntelligenceHost/>
      <MemoryManager/>
      <TaskPanel/>
      {pathname === "/maps" && <MapsHome/>}
      {preset && isChatPath(pathname) && <div className="workspace-preset-badge"><WorkspaceIcon name="sparkles" size={14}/><span>{preset.name}</span><WorkspaceTooltip label={t("workspace.remove_preset", "Remove skill")} side="bottom"><button className="ws-icon-btn" onClick={() => { document.dispatchEvent(new CustomEvent("genyxo:workspace-preset", { detail: { presetId: null } })); setPreset(null); }} aria-label={t("workspace.remove_preset", "Remove skill")}><WorkspaceIcon name="close" size={14}/></button></WorkspaceTooltip></div>}
    </div>
    {shortcutsOpen && <ShortcutHelp onClose={() => setShortcutsOpen(false)} />}
    {searchOpen && <CommandPalette onClose={() => setSearchOpen(false)} onCommand={runCommand}/>}
    {projectId !== null && <WorkspaceProjectDialog project={projects.find((item) => item.id === projectId)} onClose={() => setProjectId(null)}/>}
    <div className="ws-toast-region" aria-live="polite" aria-atomic="true">{toast && <div className={`ws-toast ws-toast-${toast.type}`} ref={toastExit}><WorkspaceIcon name={toast.type === "error" ? "info" : "check"} size={17}/>{toast.message}<WorkspaceTooltip label={t("workspace.dismiss", "Dismiss")} side="bottom"><button className="ws-icon-btn" onClick={() => setToast(null)} aria-label={t("workspace.dismiss", "Dismiss")}><WorkspaceIcon name="close" size={16}/></button></WorkspaceTooltip></div>}</div>
  </div>;
}
export function WorkspaceLayout({ children }: { children: ReactNode }) { return <WorkspaceProvider><WorkspaceFrame>{children}</WorkspaceFrame></WorkspaceProvider>; }
