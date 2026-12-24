import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { policyUrls, supportUrl } from "../native-workspace/product-help";
import { choices } from "../p02/preferences";
import { api } from "./api";
import { useWorkspace, type View } from "./app-context";
import type { AppCommands } from "./AppMenu";
import { codeApi } from "./code-api";
import { codeStore } from "./code-instance";
import { openedProject } from "./code-project";
import { codeTaskOf, currentCodeTask } from "./Code";
import { edit, editTarget, type EditTarget } from "./edit-commands";
import type { FindRequest } from "./FindBar";
import { dropHandoff, leaveHandoff, takeHandoff } from "./handoff";
import type { MenuDialogId } from "./MenuDialogs";
import { usePreferences } from "./preferences-context";
import { commandOf, type AppCommand } from "./shortcuts";
import {
  closeTab,
  newTerminal,
  shows,
  showTab,
  type Side,
  type SideKind,
} from "./side-tabs";
import { hasSignal, signal } from "./signals";
import { terminalBusy } from "./TerminalTab";
import { useFeedback } from "./ui";

const helpUrl = "https://genyxo.com/policies/faq";
const windowLabel = isTauri() ? getCurrentWindow().label : "main";
export const isMainWindow = windowLabel === "main";
const sideKey = "genyxo.desktop.side-panel.v1";
const roomy = () => window.innerWidth > 1_100;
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
    back,
    forward,
  } = useWorkspace();
  const [side, setSide] = useState<Side>(() => ({
    open: roomy() && localStorage.getItem(sideKey) === "open",
    tabs: [],
    active: null,
    split: false,
    wide: false,
  }));
  const changeSide = useCallback(
    (patch: Partial<Side>) => setSide((now) => ({ ...now, ...patch })),
    [],
  );
  const endSideTab = useCallback(
    (id: string) => setSide((now) => closeTab(now, id)),
    [],
  );
  useEffect(() => {
    void codeApi.terminalClose(null).catch(() => {});
  }, []);
  useEffect(() => {
    localStorage.setItem(sideKey, side.open ? "open" : "closed");
  }, [side.open]);
  const [dialog, setDialog] = useState<MenuDialogId | null>(null);
  const [search, setSearch] = useState<"all" | "chats" | null>(null);
  const [find, setFind] = useState<FindRequest | null>(null);
  const [caret, setCaret] = useCaret();
  const lastView = useRef<View | null>(null);
  useEffect(() => {
    if (!code) lastView.current = view;
  }, [code, view]);

  const viewKey =
    view.page === "chat"
      ? view.key
      : view.page === "code"
        ? (view.task ?? currentCodeTask())
        : null;
  const sideChat = side.tabs.find((tab) => tab.kind === "chat")?.chat;
  useEffect(() => {
    if (!sideChat || sideChat !== viewKey) return;
    setSide((now) => {
      const next = closeTab(now, "chat");
      return next.tabs.length ? next : { ...next, open: false };
    });
  }, [sideChat, viewKey]);

  const goCode = useCallback(
    (toCode: boolean) => {
      if (toCode ? view.page === "code" : !code) return;
      const last = lastView.current;
      if (toCode) navigate({ page: "code" });
      else if (last && (last.page !== "chat" || chats.get(last.key)))
        navigate(last);
      else newChat();
    },
    [chats, code, navigate, newChat, view.page],
  );
  const newTask = useCallback(
    () => navigate({ page: "code", task: chats.create(null, "code-") }),
    [chats, navigate],
  );

  const current = viewKey ? chats.get(viewKey) : undefined;
  const listed =
    conversations?.filter(
      (item) => (codeTaskOf(item.id) !== null) === code,
    ) ?? [];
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
  ) {
    const ask = (working: boolean) => {
      const unsaved = chats.unsaved(kept);
      if (!unsaved && !working) return run();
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
    if (terminals)
      codeApi.terminalBusy(null).then(ask, () => ask(false));
    else ask(false);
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

  function restart(run: () => void) {
    leave(
      t("Restart", "Перезапустить"),
      () => {
        handOver("main");
        run();
      },
      true,
      viewKey ?? undefined,
    );
  }

  function move() {
    const draft = handOver(isMainWindow ? "code-window" : "main");
    api.window(isMainWindow ? "new-code-window" : "main-window").then(() => {
      if (draft) signal("fill", "");
      if (code) newTask();
      else newChat();
    }, (error: unknown) => {
      dropHandoff();
      failed(error);
    });
  }

  useEffect(() => {
    const receive = () => {
      const value = takeHandoff(windowLabel);
      if (!value) return;
      if (value.view) navigate(value.view);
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
  }, [chats, navigate, newChat, openConversation]);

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

  function addSide(kind: SideKind) {
    if (kind === "chat") {
      if (!shows(side, "chat")) openSide(false);
      return;
    }
    if (!openedProject()) goCode(true);
    setSide((now) =>
      showTab(now, kind === "terminal" ? newTerminal(now) : { id: kind, kind }),
    );
  }

  function toggleTab(kind: "files" | "changes" | "terminal") {
    if (shows(side, kind)) return changeSide({ open: false });
    const known = side.tabs.find((tab) => tab.kind === kind);
    if (known) setSide((now) => showTab(now, known));
    else addSide(kind);
  }

  function closeSideTab(id: string) {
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
    goCode(true);
    addSideFiles();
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
        goCode(true);
        signal("folder");
        return;
      case "settings":
        openSettings("general");
        return;
      case "close-window":
        leave(t("Close", "Закрыть"), () => window_("close-window"), false);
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
      case "changes":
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

  const toggleSide = () => changeSide({ open: !side.open });
  const act = (id: AppCommand, target?: EditTarget) => {
    switch (id) {
      case "side-panel":
        return toggleSide();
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
      default:
        return run(id, target);
    }
  };
  const latest = useRef(act);
  useEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const id = commandOf(event);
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
    side,
    selectSide: (id: string) => {
      const tab = side.tabs.find((item) => item.id === id);
      if (tab) setSide((now) => showTab(now, tab));
    },
    closeSideTab,
    endSideTab,
    addSide,
    toggleWide: () => changeSide({ wide: !side.wide }),
    toggleSide,
    dialog,
    closeDialog: () => setDialog(null),
    search,
    openFile,
    openSearch: () => setSearch("all"),
    closeSearch: () => setSearch(null),
    find,
    closeFind: () => setFind(null),
    restart,
  };
}
