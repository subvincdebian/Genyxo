import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { policyUrls, supportUrl } from "../native-workspace/product-help";
import { choices } from "../p02/preferences";
import { api } from "./api";
import { artifacts, useWorkspace } from "./app-context";
import { readCard } from "./artifact-types";
import type { Command } from "../native-workspace/menu-items";
import type { AppCommands } from "./AppMenu";
import { codeApi } from "./code-api";
import { browserAgent, browserStore, hasBrowser } from "./browser-instance";
import { codeStore, sendQueue } from "./code-instance";
import { useBrowserKeys } from "./use-browser";
import { openedProject } from "./code-project";
import { codeTaskOf } from "./chat-actions";
import { currentCodeTask, onCodeTask } from "./Code";
import { edit, editTarget, type EditTarget } from "./edit-commands";
import type { FindRequest } from "./FindBar";
import { dropHandoff, leaveHandoff, takeHandoff } from "./handoff";
import type { MenuDialogId } from "./MenuDialogs";
import { ownSettings } from "./own-settings";
import { usePreferences } from "./preferences-context";
import { copyProse, visibleProse } from "./code-agent";
import { commandOf, type AppCommand } from "./shortcuts";
import { fileTab, sides } from "./side-instance";
import { PAGES, type SideChange } from "./side-store";
import {
  keepPlace,
  newTerminal,
  shows,
  showTab,
  type Side,
  type SideKind,
  type SidePlace,
} from "./side-tabs";
import { hasSignal, signal, useSignal } from "./signals";
import { terminalBusy } from "./TerminalTab";
import { finishClosing, useFeedback } from "./ui";
import {
  isMainWindow,
  otherWindow,
  showOtherWindow,
  windowLabel,
} from "./windows";
import { isMac } from "./platform";

const helpUrl = "https://genyxo.com/policies/faq";
const lastCode = (prose: string) =>
  [...prose.matchAll(/^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)^\1/gm)]
    .at(-1)?.[2]
    .trimEnd() ?? "";
const zooms = [...choices.zoom].sort((left, right) => +left - +right);

function useCaret() {
  const [caret, setCaret] = useState(false);
  useEffect(() => {
    const stage = document.querySelector(".gx-stage");
    if (!caret || !stage) return;
    const threads = () =>
      stage.querySelectorAll<HTMLElement>(".gx-thread > .gx-column");
    const mark = () => {
      for (const thread of threads())
        if (thread.contentEditable !== "true") {
          thread.contentEditable = "true";
          thread.spellcheck = false;
        }
    };
    const keep = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".gx-thread"))
        event.preventDefault();
    };
    mark();
    threads()[0]?.focus();
    const observer = new MutationObserver(mark);
    observer.observe(stage, { childList: true, subtree: true });
    const kinds = ["beforeinput", "paste", "cut", "drop"];
    for (const kind of kinds) stage.addEventListener(kind, keep, true);
    return () => {
      observer.disconnect();
      for (const kind of kinds) stage.removeEventListener(kind, keep, true);
      for (const thread of threads()) thread.removeAttribute("contenteditable");
    };
  }, [caret]);
  return [caret, setCaret] as const;
}

const singles: Readonly<Record<string, AppCommand>> = {
  "/": "focus",
  "?": "shortcuts",
  n: "new-chat",
  s: "sidebar",
};
function singleCommand(event: KeyboardEvent): AppCommand | undefined {
  if (
    !ownSettings().single ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.repeat ||
    (event.target instanceof Element &&
      event.target.closest(
        "input, textarea, select, [contenteditable], [role=textbox], [popover], .xterm",
      ))
  )
    return undefined;
  return (
    singles[event.key.toLowerCase()] ??
    (event.code === "KeyN" || event.code === "KeyS"
      ? singles[event.code.slice(3).toLowerCase()]
      : undefined)
  );
}

export function useCommands({
  sidebar,
  toggleSidebar,
}: {
  sidebar: boolean;
  toggleSidebar: () => void;
}) {
  const { t, appearance, change, explain } = usePreferences();
  const { notify, confirm } = useFeedback();
  const {
    chats,
    view,
    code,
    navigate,
    newChat,
    openConversation,
    conversations,
    openSettings,
    deleteConversation,
    back,
    forward,
  } = useWorkspace();
  useEffect(() => {
    void codeApi.terminalClose(null).catch(() => {});
  }, []);
  const [dialog, setDialog] = useState<MenuDialogId | null>(null);
  const [search, setSearch] = useState<"all" | "chats" | null>(null);
  const [find, setFind] = useState<FindRequest | null>(null);
  const [caret, setCaret] = useCaret();
  const lastChat = useRef<string | null>(null);
  useEffect(() => {
    if (view.page === "chat") lastChat.current = view.key;
  }, [view]);

  const lastTask = useSyncExternalStore(onCodeTask, currentCodeTask);
  const viewKey =
    view.page === "chat"
      ? view.key
      : view.page === "code"
        ? (view.task ?? lastTask)
        : null;
  const side = useSyncExternalStore(sides.subscribe, () => sides.at(viewKey));
  const face = useSyncExternalStore(sides.subscribe, sides.turn);
  const arriving = useRef<SideChange | null>(null);
  useLayoutEffect(() => {
    sides.enter(viewKey);
    if (view.page !== "code" || !viewKey || !arriving.current) return;
    sides.change(viewKey, arriving.current);
    arriving.current = null;
  }, [view.page, viewKey]);
  const setSide = (change: SideChange) => sides.change(viewKey, change);
  const changeSide = (patch: Partial<Side>) =>
    setSide((now) => ({ ...now, ...patch }));
  const endSideTab = useCallback((id: string) => sides.drop(id), []);
  const sideChat = side.tabs.find((tab) => tab.kind === "chat")?.chat;

  const goCode = useCallback(
    (toCode: boolean) => {
      if (view.page === (toCode ? "code" : "chat")) return;
      const last = lastChat.current && chats.revive(lastChat.current);
      if (toCode) navigate({ page: "code" });
      else if (last) navigate({ page: "chat", key: last });
      else newChat();
    },
    [chats, navigate, newChat, view.page],
  );
  const newTask = useCallback(
    () => navigate({ page: "code", task: chats.create(null, "code-") }),
    [chats, navigate],
  );

  const current = viewKey ? chats.get(viewKey) : undefined;
  const listed =
    conversations?.filter((item) => (codeTaskOf(item.id) !== null) === code) ??
    [];
  const at = listed.findIndex((item) => item.id === current?.conversationId);
  const neighbour = (step: 1 | -1) =>
    at < 0 ? (step === 1 ? listed[0] : undefined) : listed[at + step];

  const failed = (error: unknown) => notify(explain(error), { tone: "error" });
  const window_ = (action: Parameters<typeof api.window>[0]) =>
    void api.window(action).catch(failed);

  function leave(
    action: string,
    run: () => void,
    terminals = true,
    kept?: string,
    onAsk?: () => void,
  ) {
    const ask = async (working: boolean) => {
      if (artifacts.unsaved()) await artifacts.flushAll();
      const unsaved =
        chats.unsaved(kept) || artifacts.unsaved() || sendQueue.any();
      if (!unsaved && !working) return run();
      onAsk?.();
      confirm({
        title: t("Leave now?", "Выйти сейчас?"),
        text: [
          unsaved &&
            t(
              "An answer is still running or there is unsent text. The unsent text will be lost.",
              "Ответ ещё пишется или есть неотправленный текст. Неотправленный текст пропадёт.",
            ),
          working &&
            t(
              "A program is still running in the terminal. It will be stopped.",
              "В терминале ещё работает программа. Она будет остановлена.",
            ),
        ]
          .filter(Boolean)
          .join(" "),
        action,
        onConfirm: run,
      });
    };
    if (terminals) codeApi.terminalBusy(null).then(ask, () => ask(false));
    else void ask(false);
  }

  function handOver(to: string): string {
    const draft = viewKey ? chats.draft(viewKey).text : "";
    leaveHandoff({
      to,
      code,
      conversation: current?.conversationId
        ? {
            id: current.conversationId,
            title: current.title,
            projectId: current.projectId,
          }
        : null,
      view: view.page === "chat" || view.page === "code" ? null : view,
      draft,
    });
    return draft;
  }

  function restart(run: () => void, onAsk?: () => void) {
    leave(
      t("Restart", "Перезапустить"),
      () => {
        handOver("main");
        run();
      },
      true,
      viewKey ?? undefined,
      onAsk,
    );
  }

  function quit(again: boolean) {
    const step = (name: Parameters<typeof api.leave>[0]) => () =>
      void api.leave(name).catch(failed);
    if (again) restart(step("restart"), step("show"));
    else leave(t("Exit", "Выйти"), step("quit"), true, undefined, step("show"));
  }

  function move() {
    const draft = handOver(otherWindow);
    showOtherWindow().then(
      () => {
        if (draft) signal("fill", "");
        if (code) newTask();
        else newChat();
      },
      (error: unknown) => {
        dropHandoff();
        failed(error);
      },
    );
  }

  useEffect(() => {
    const receive = () => {
      const value = takeHandoff(windowLabel);
      if (!value) return;
      if (value.settings) return openSettings(value.settings);
      if (value.view) navigate(value.view, { code: value.code });
      else if (value.code)
        navigate({
          page: "code",
          task: value.conversation
            ? chats.open(value.conversation)
            : chats.create(null, "code-"),
        });
      else if (value.conversation) openConversation(value.conversation);
      else newChat();
      if (value.draft) setTimeout(() => signal("fill", value.draft), 100);
    };
    receive();
    window.addEventListener("storage", receive);
    return () => window.removeEventListener("storage", receive);
  }, [chats, navigate, newChat, openConversation, openSettings]);

  function openSide(split: boolean) {
    if (shows(side, "chat") && side.split === split)
      return changeSide({ open: false, split: false });
    const other =
      split && !sideChat
        ? conversations?.find(
            (item) =>
              codeTaskOf(item.id) === null &&
              item.id !== current?.conversationId,
          )
        : undefined;
    const chat =
      sideChat ?? (other ? chats.open(other) : chats.create(null, "side-"));
    setSide((now) => ({
      ...showTab(now, { id: "chat", kind: "chat", chat }),
      split,
    }));
  }

  function inCode(change: SideChange) {
    if (view.page === "code") return setSide(change);
    arriving.current = change;
    goCode(true);
  }

  function addSide(kind: SideKind) {
    if (kind === "artifact") return;
    if (kind === "chat") {
      if (!shows(side, "chat")) openSide(false);
      return;
    }
    if (kind === "browser") {
      const id = browserStore.newId();
      setSide((now) => showTab(now, { id, kind }));
      return;
    }
    const show: SideChange = (now, room) =>
      showTab(
        now,
        kind === "terminal" ? newTerminal(now, room) : { id: kind, kind },
      );
    if (kind === "tasks" || openedProject()) return setSide(show);
    inCode(show);
  }

  useSignal("artifact", (file) =>
    setSide((now) => showTab(now, fileTab(file))),
  );
  useSignal("artifact-open", (value) => {
    const card = readCard(JSON.parse(value));
    if (!card) return;
    const file = artifacts.open(card.id, card.kind, card.title);
    if (viewKey && chats.get(viewKey)) artifacts.link(viewKey, file);
    signal("artifact", file);
  });
  useSignal("terminal", () => addSide("terminal"));
  useSignal("activity", togglePane);
  useSignal("changes", () => shows(side, "changes") || toggleTab("changes"));
  useSignal("tasks", () => shows(side, "tasks") || toggleTab("tasks"));
  useSignal("file-view", (path) => openFile(path));
  useSignal("browser-tab", (id) => {
    const home = sides.home(id);
    const key = home && home !== PAGES ? chats.revive(home) : null;
    if (!key || sides.roomOf(key) === sides.roomOf(viewKey)) {
      if (home === PAGES) sides.drop(id);
      return setSide((now) => showTab(now, { id, kind: "browser" }));
    }
    sides.show(id);
    const owner = chats.get(key)?.conversationId ?? null;
    navigate(
      key.startsWith("code-") || (owner && codeTaskOf(owner) !== null)
        ? { page: "code", task: key }
        : { page: "chat", key },
    );
  });
  useSignal("browser-url", (url) => {
    const id = browserStore.newId();
    setSide((now) => showTab(now, { id, kind: "browser" }));
    void browserStore.load(id, url).catch(() => {});
  });
  useSignal("browser-small", (id) => {
    browserStore.shrink(id);
    changeSide({ open: false, wide: false });
  });
  useSignal("browser-marks", (files) => {
    if (side.wide) changeSide({ wide: false });
    signal("files", files);
  });
  useBrowserKeys((id, key) => {
    if (key === "new") addSide("browser");
    else if (key === "close") closeSideTab(id);
    else if (key === "panel") changeSide({ open: false });
    else if (key === "palette") setSearch("all");
    else browserStore.want(id, key);
  });
  useSignal("ask", (quote) => {
    const chat =
      sideChat && sideChat !== viewKey ? sideChat : chats.create(null, "side-");
    setSide((now) => ({
      ...showTab(now, { id: "chat", kind: "chat", chat }),
      split: false,
    }));
    signal("quote", quote);
  });

  const wideEnough = () => window.matchMedia("(min-width: 1001px)").matches;
  function togglePane() {
    if (!viewKey) return;
    const covered = side.open && (side.wide || !wideEnough());
    if (side.pane && !covered) return changeSide({ pane: false });
    changeSide({
      pane: true,
      wide: false,
      open: side.open && wideEnough(),
    });
  }

  function toggleTab(kind: Exclude<SideKind, "chat">) {
    if (shows(side, kind)) return changeSide({ open: false });
    const known = side.tabs.find((tab) => tab.kind === kind);
    if (known) setSide((now) => showTab(now, known));
    else addSide(kind);
  }

  function closeSideTab(id: string) {
    if (side.tabs.some((tab) => tab.id === id && tab.kind === "browser")) {
      browserAgent.leave(id);
      browserStore.close(id);
      endSideTab(id);
      return;
    }
    const file = side.tabs.find((tab) => tab.id === id)?.file;
    if (file) {
      endSideTab(id);
      if (sides.home(id) === null) artifacts.close(file);
      return;
    }
    void terminalBusy(id).then((busy) => {
      if (!busy) return endSideTab(id);
      confirm({
        title: t("Close the terminal?", "Закрыть терминал?"),
        text: t(
          "A program is still running in it. It will be stopped.",
          "В нём ещё работает программа. Она будет остановлена.",
        ),
        action: t("Close", "Закрыть"),
        onConfirm: () => endSideTab(id),
      });
    });
  }

  function findFile() {
    addSideFiles();
    signal("file-search");
  }

  function openFile(path: string) {
    if (viewKey && codeStore.get(viewKey)?.project) addSideFiles();
    else inCode((now) => showTab(now, { id: "files", kind: "files" }));
    signal("file-open", path);
  }
  function addSideFiles() {
    if (!shows(side, "files")) addSide("files");
  }

  const run: AppCommands["run"] = (id, target = editTarget()) => {
    switch (id) {
      case "new-chat":
        if (code) newTask();
        else newChat();
        return;
      case "new-code":
        if (isMainWindow) window_("new-code-window");
        else newTask();
        return;
      case "new-project":
        navigate({ page: "projects" });
        signal("project");
        return;
      case "open-file":
        if (!hasSignal("attach")) {
          if (code) newTask();
          else newChat();
        }
        signal("attach");
        return;
      case "open-folder":
        if (!hasSignal("folder")) goCode(true);
        signal("folder");
        return;
      case "settings":
        openSettings("general");
        return;
      case "close-window":
        if (isMac && windowLabel === "main") window_("close-window");
        else leave(t("Close", "Закрыть"), () => window_("close-window"), false);
        return;
      case "exit":
        leave(t("Exit", "Выйти"), () => window_("exit"));
        return;
      case "reload":
        leave(t("Reload", "Обновить"), () => window.location.reload());
        return;
      case "undo":
      case "redo":
      case "cut":
      case "copy":
      case "paste":
      case "delete":
      case "select-all":
        edit(id, target).catch(() =>
          notify(
            t(
              "The clipboard is unavailable.",
              "Буфер обмена сейчас недоступен.",
            ),
            { tone: "error" },
          ),
        );
        return;
      case "find":
      case "find-next":
      case "find-prev":
        if (id === "find" && hasSignal("page-search")) {
          signal("page-search");
          return;
        }
        setFind((now) => ({
          step: id === "find" || !now ? 0 : id === "find-next" ? 1 : -1,
          serial: (now?.serial ?? 0) + 1,
        }));
        return;
      case "find-files":
        findFile();
        return;
      case "activity":
        togglePane();
        return;
      case "changes":
      case "tasks":
      case "files":
        toggleTab(id);
        return;
      case "palette":
        setSearch("all");
        return;
      case "search":
        setSearch("chats");
        return;
      case "sidebar":
        toggleSidebar();
        return;
      case "browser":
        if (hasBrowser) toggleTab("browser");
        else setDialog(id);
        return;
      case "shortcuts":
      case "release-notes":
      case "troubleshoot":
      case "feedback":
      case "update":
        setDialog(id);
        return;
      case "terminal":
        toggleTab("terminal");
        return;
      case "side-chat":
        openSide(false);
        return;
      case "split":
        openSide(true);
        return;
      case "close-pane":
        if (find) setFind(null);
        else changeSide({ open: false });
        return;
      case "zoom-reset":
      case "zoom-in":
      case "zoom-out": {
        const zoom =
          id === "zoom-reset"
            ? "100"
            : zooms[
                zooms.findIndex((item) => item === appearance.zoom) +
                  (id === "zoom-in" ? 1 : -1)
              ];
        if (zoom) change({ appearance: { ...appearance, zoom } });
        return;
      }
      case "caret":
        setCaret((value) => !value);
        return;
      case "fullscreen":
        window_("full-screen");
        return;
      case "back":
        back?.();
        return;
      case "forward":
        forward?.();
        return;
      case "genyxo":
      case "code":
        goCode(id === "code");
        return;
      case "prev-chat":
      case "next-chat": {
        const next = neighbour(id === "next-chat" ? 1 : -1);
        if (!next) return;
        if (code) navigate({ page: "code", task: chats.open(next) });
        else openConversation(next);
        return;
      }
      case "move":
        move();
        return;
      case "main":
        window_("main-window");
        return;
      case "help":
        void api.openLink(helpUrl).catch(failed);
        return;
      case "support":
        void api.openLink(supportUrl).catch(failed);
        return;
      case "policy":
        void api.openLink(policyUrls.usage).catch(failed);
        return;
      case "privacy":
      case "terms":
        void api.openLink(policyUrls[id]).catch(failed);
        return;
      case "about":
        openSettings("about");
        return;
      default:
        id satisfies never;
    }
  };

  const state: AppCommands["state"] = (id, target) => {
    switch (id) {
      case "cut":
        return { disabled: !target.field || !target.selected };
      case "copy":
        return { disabled: !target.selected };
      case "undo":
      case "redo":
      case "paste":
      case "delete":
        return { disabled: !target.field };
      case "back":
        return { disabled: !back };
      case "forward":
        return { disabled: !forward };
      case "prev-chat":
        return { disabled: !neighbour(-1) };
      case "next-chat":
        return { disabled: !neighbour(1) };
      case "zoom-in":
        return { disabled: appearance.zoom === zooms.at(-1) };
      case "zoom-out":
        return { disabled: appearance.zoom === zooms[0] };
      case "zoom-reset":
        return { disabled: appearance.zoom === "100" };
      case "sidebar":
        return { checked: sidebar };
      case "side-chat":
        return { checked: shows(side, "chat") && !side.split };
      case "split":
        return { checked: shows(side, "chat") && side.split };
      case "activity":
        return { checked: viewKey !== null && side.pane, disabled: !viewKey };
      case "caret":
        return { checked: caret };
      case "genyxo":
        return { checked: !code };
      case "code":
        return { checked: code };
      case "main":
        return { checked: isMainWindow };
      case "close-pane":
        return { disabled: !find && !side.open };
      case "move":
        return {
          disabled:
            Boolean(current?.active) ||
            (code && viewKey !== null && codeStore.pending(viewKey) !== null),
        };
      default:
        return {};
    }
  };

  const toggleWide = () => {
    if (side.tabs.length)
      changeSide({ open: true, wide: !side.open || !side.wide });
  };
  const toggleSide = () => changeSide({ open: !side.open });
  const act = (id: AppCommand, target?: EditTarget) => {
    finishClosing();
    switch (id) {
      case "side-panel":
        return toggleSide();
      case "wide":
        return toggleWide();
      case "go-file":
        return findFile();
      case "file-tree":
        if (!shows(side, "files")) addSide("files");
        else if (hasSignal("file-tree")) signal("file-tree");
        return;
      case "dictate":
        if (!hasSignal("dictate")) {
          if (code) newTask();
          else newChat();
        }
        signal("dictate");
        return;
      case "talk":
      case "model":
      case "focus":
        if (!hasSignal(id)) {
          if (code) newTask();
          else newChat();
        }
        signal(id);
        return;
      case "regenerate":
        if (hasSignal("again")) signal("again");
        return;
      case "copy-answer":
      case "copy-code": {
        const answer = current?.messages
          .filter((message) => message.role === "assistant" && message.text)
          .at(-1);
        const prose = answer ? copyProse(visibleProse(answer.text)) : "";
        const value = id === "copy-code" ? lastCode(prose) : prose;
        if (!value) return;
        navigator.clipboard
          .writeText(value)
          .then(() => notify(t("Copied", "Скопировано")), failed);
        return;
      }
      case "delete-chat":
        if (current?.conversationId)
          deleteConversation({
            id: current.conversationId,
            title: current.title,
          });
        return;
      case "instructions":
        openSettings("personalization");
        return;
      default:
        if (id.startsWith("recent-")) {
          const next = listed[Number(id.slice(7)) - 1];
          if (!next) return;
          if (code) navigate({ page: "code", task: chats.open(next) });
          else openConversation(next);
          return;
        }
        return run(id as Command, target);
    }
  };
  const latest = useRef(act);
  useEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const id = commandOf(event) ?? singleCommand(event);
      if (!id) return;
      event.preventDefault();
      if (document.querySelector("dialog[open]")) return;
      if (
        event.repeat &&
        !["zoom-in", "zoom-out", "find-next", "find-prev"].includes(id)
      )
        return;
      const target = editTarget();
      for (const popup of document.querySelectorAll<HTMLElement>(
        ":popover-open",
      ))
        popup.hidePopover();
      latest.current(id, target);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  return {
    commands: { run, state } satisfies AppCommands,
    goCode,
    viewKey,
    side,
    room: sides.roomOf(viewKey),
    resting: useMemo(() => {
      void face;
      return sides.resting(viewKey);
    }, [face, viewKey]),
    selectSide: (id: string) => {
      const tab = side.tabs.find((item) => item.id === id);
      if (tab) setSide((now) => showTab(now, tab));
    },
    closeSideTab,
    endSideTab,
    addSide,
    toggleWide,
    placeSide: (at: SidePlace) => {
      keepPlace(at);
      sides.move(at);
    },
    toggleSide,
    togglePane,
    dialog,
    closeDialog: () => setDialog(null),
    search,
    openFile,
    openSearch: () => setSearch("all"),
    closeSearch: () => setSearch(null),
    find,
    closeFind: () => setFind(null),
    restart,
    newTask,
    quit,
  };
}
