import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { chats, useWorkspace, WorkspaceProvider } from "./app-context";
import { AppMenu } from "./AppMenu";
import { ChatView } from "./ChatView";
import { CodeView } from "./Code";
import { codeStore } from "./code-instance";
import { CrashGuard } from "./Crash";
import { loadingAccount, type Account } from "./contracts";
import { FindBar } from "./FindBar";
import { LibraryView } from "./Library";
import { MenuDialog } from "./MenuDialogs";
import { Palette } from "./Palette";
import { PluginsView } from "./Plugins";
import { PreferencesProvider, usePreferences } from "./preferences-context";
import { ProjectsView, ProjectView } from "./Projects";
import { ScheduledView } from "./Scheduled";
import { SettingsDialog } from "./Settings";
import { Sidebar } from "./Sidebar";
import { sidePanelKey } from "./shortcuts";
import { SidePanel } from "./SidePanel";
import { SideResizer } from "./SideResizer";
import { SignIn } from "./SignIn";
import { FeedbackProvider, IconButton, useFeedback } from "./ui";
import { useBreakReminder } from "./use-break-reminder";
import { UpdatePill } from "./UpdatePill";
import { isMainWindow, useCommands } from "./use-commands";
import "./workspace.css";
import "./composer.css";

const narrow = () => window.matchMedia("(max-width: 760px)").matches;

function Shell() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const { view, settings } = useWorkspace();
  const [open, setOpen] = useState(() => !narrow());
  const remind = useCallback(
    () => notify(t("Time for a break.", "Время сделать перерыв.")),
    [notify, t],
  );
  useBreakReminder(remind);
  const {
    commands,
    goCode,
    side,
    selectSide,
    closeSideTab,
    endSideTab,
    addSide,
    toggleWide,
    toggleSide,
    dialog,
    closeDialog,
    search,
    openSearch,
    closeSearch,
    openFile,
    find,
    closeFind,
    restart,
  } = useCommands({
    sidebar: open,
    toggleSidebar: () => setOpen((value) => !value),
  });

  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const fit = () => setOpen(!media.matches);
    media.addEventListener("change", fit);
    return () => media.removeEventListener("change", fit);
  }, []);

  const closeOnNarrow = useCallback(() => {
    if (narrow()) setOpen(false);
  }, []);
  const menu = <AppMenu {...commands} />;

  return (
    <div className="gx-shell" data-sidebar={open ? "open" : "closed"}>
      <div className="gx-sidebar-slot" inert={!open}>
        <Sidebar
          menu={menu}
          onMode={goCode}
          onSearch={openSearch}
          onHide={() => setOpen(false)}
          onNavigate={closeOnNarrow}
        />
      </div>
      <button
        type="button"
        className="gx-scrim"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => setOpen(false)}
      />
      <div
        className="gx-stage"
        data-side={
          side.open
            ? side.wide
              ? "wide"
              : side.split
                ? "split"
                : "panel"
            : undefined
        }
      >
        <div className="gx-reveal" inert={open}>
          {menu}
          <IconButton
            icon="sidebar"
            label={t("Show sidebar (Ctrl+B)", "Показать панель (Ctrl+B)")}
            onClick={() => setOpen(true)}
          />
        </div>
        <main className="gx-main">
          {view.page === "chat" && <ChatView chatKey={view.key} />}
          {view.page === "projects" && <ProjectsView />}
          {view.page === "project" && (
            <ProjectView key={view.id} id={view.id} />
          )}
          {view.page === "library" && (
            <LibraryView key={view.find} initial={view.find} />
          )}
          {view.page === "scheduled" && (
            <ScheduledView key={view.find} initial={view.find} />
          )}
          {view.page === "plugins" && <PluginsView view={view} />}
          {view.page === "code" && <CodeView initial={view.task} />}
        </main>
        {side.open && !side.wide && !side.split && <SideResizer />}
        <SidePanel
          side={side}
          onSelect={selectSide}
          onClose={closeSideTab}
          onEnd={endSideTab}
          onAdd={addSide}
          onWide={toggleWide}
          run={commands.run}
        />
        <IconButton
          icon="sidebar"
          className="gx-side-toggle is-flipped"
          label={
            side.open
              ? t(
                  `Hide side panel (${sidePanelKey})`,
                  `Скрыть боковую панель (${sidePanelKey})`,
                )
              : t(
                  `Show side panel (${sidePanelKey})`,
                  `Показать боковую панель (${sidePanelKey})`,
                )
          }
          aria-pressed={side.open}
          onClick={toggleSide}
        />
        {isMainWindow && <UpdatePill onRestart={restart} />}
        {find && <FindBar request={find} onClose={closeFind} />}
      </div>
      {settings && <SettingsDialog tab={settings} />}
      {search && (
        <Palette
          initial={search === "chats" ? "chats" : "all"}
          onClose={closeSearch}
          onFile={openFile}
          run={commands.run}
        />
      )}
      {dialog && <MenuDialog id={dialog} onClose={closeDialog} />}
    </div>
  );
}

function Gate() {
  const [account, setAccount] = useState<Account>(loadingAccount);
  const signedOut = useCallback(
    () =>
      setAccount({ ...loadingAccount, state: "signed-out", canSignIn: true }),
    [],
  );
  const { state } = account;
  useEffect(() => {
    let current = true;
    const check = () =>
      api.account("status").then(
        (next) => current && setAccount(next),
        () =>
          current &&
          setAccount((now) =>
            now.state === "loading" ? { ...now, state: "unavailable" } : now,
          ),
      );
    if (state === "loading") void check();
    const wait =
      state === "awaiting-browser"
        ? 1_000
        : state === "offline" || state === "unavailable"
          ? 5_000
          : 0;
    const timer = wait ? setInterval(() => void check(), wait) : undefined;
    const focus = () => {
      if (state !== "loading") void check();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("online", focus);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", focus);
    };
  }, [state]);
  useEffect(() => {
    if (state !== "signed-out") return;
    chats.clear();
    codeStore.clear();
  }, [state]);
  if (state === "loading") return <main className="gx-sign-in" aria-busy />;
  if (state === "signed-in" && account.workspace)
    return (
      <WorkspaceProvider onSignedOut={signedOut}>
        <Shell />
      </WorkspaceProvider>
    );
  return <SignIn account={account} onChange={setAccount} />;
}

export function WorkspaceApp() {
  return (
    <PreferencesProvider>
      <CrashGuard>
        <FeedbackProvider>
          <Gate />
        </FeedbackProvider>
      </CrashGuard>
    </PreferencesProvider>
  );
}
