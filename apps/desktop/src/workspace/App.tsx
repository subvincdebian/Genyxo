import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api } from "./api";
import {
  artifacts,
  chats,
  useWorkspace,
  WorkspaceProvider,
} from "./app-context";
import { AppMenu } from "./AppMenu";
import { clearAvatar } from "./avatar";
import { ChatView } from "./ChatView";
import { CodeView } from "./Code";
import { browserAgent } from "./browser-instance";
import { sides } from "./side-instance";
import { BrowserHost } from "./BrowserWork";
import { codeStore, sendQueue } from "./code-instance";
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
import { Sidebar } from "./Sidebar";
import { forgetDocuments } from "./chat-documents";
import { linkPet } from "./pet-link";
import { keepPetShown } from "./pet-settings";
import { stopPhones } from "./phone-link";
import { sidePanelKey, withKey } from "./shortcuts";
import { ActivityPane } from "./Activity";
import { SidePanel } from "./SidePanel";
import { BrowserMini } from "./BrowserMini";
import { SideResizer } from "./SideResizer";
import { SignIn } from "./SignIn";
import { FeedbackProvider, IconButton, useFeedback } from "./ui";
import { useTaskEnding } from "./task-board";
import { watchNotices } from "./notices";
import { keepHandoff } from "./handoff-sync";
import { loadInteractions } from "./interactions";
import { MeetingBar, MeetingDialog } from "./Meeting";
import { useSignal } from "./signals";
import { tellTask, useDesk } from "./use-desk";
import { useTray } from "./use-tray";
import { useBreakReminder } from "./use-break-reminder";
import { UpdatePill } from "./UpdatePill";
import { TooltipLayer } from "./Tooltip";
import { useMenuBar } from "./use-menu-bar";
import { WindowControls } from "./WindowControls";
import { useCommands } from "./use-commands";
import { isMainWindow } from "./windows";
import "./fonts.css";
import "./workspace.css";
import "./prose.css";
import "./composer.css";
import "./meeting.css";
import "./drawing.css";
import "./chat.css";
import "./changes.css";
import "./window.css";
import "./artifact.css";
import "./sheet.css";
import "./slides.css";
import { isMac } from "./platform";
import logo from "../../../web/public/images/logo.svg";

const SettingsDialog = lazy(() =>
  import("./settings/SettingsPage").then((module) => ({
    default: module.SettingsDialog,
  })),
);
const narrow = () => window.matchMedia("(max-width: 760px)").matches;

function Shell() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const { view, settings, settingsSpot, profile } = useWorkspace();
  const account = profile?.email;
  useEffect(() => {
    if (account) void loadInteractions(account);
  }, [account]);
  useEffect(() => (isMainWindow ? watchNotices() : undefined), []);
  useEffect(() => (account ? keepHandoff() : undefined), [account]);
  useEffect(linkPet, []);
  useEffect(keepPetShown, []);
  const [open, setOpen] = useState(() => !narrow());
  const [meeting, setMeeting] = useState(false);
  const claimMeeting = useSignal("meeting", () => setMeeting(true));
  useEffect(claimMeeting, [claimMeeting]);
  const remind = useCallback(
    () => notify(t("Time for a break.", "Время сделать перерыв.")),
    [notify, t],
  );
  useBreakReminder(remind);
  useDesk();
  useTaskEnding(
    useCallback(
      (task) => {
        tellTask(
          task.exitCode === 0
            ? t("Command finished", "Команда выполнена")
            : t("Command failed", "Команда не удалась"),
          task.title,
        );
        return task.exitCode === 0
          ? notify(t(`Finished: ${task.title}`, `Готово: ${task.title}`))
          : notify(t(`Failed: ${task.title}`, `Ошибка: ${task.title}`), {
              tone: "error",
            });
      },
      [notify, t],
    ),
  );
  const {
    commands,
    goCode,
    viewKey,
    side,
    room,
    resting,
    selectSide,
    closeSideTab,
    endSideTab,
    addSide,
    toggleWide,
    placeSide,
    toggleSide,
    togglePane,
    dialog,
    closeDialog,
    search,
    openSearch,
    closeSearch,
    openFile,
    find,
    closeFind,
    restart,
    newTask,
    quit,
  } = useCommands({
    sidebar: open,
    toggleSidebar: () => setOpen((value) => !value),
  });
  useTray({ newTask, quit });

  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const fit = () => setOpen(!media.matches);
    media.addEventListener("change", fit);
    return () => media.removeEventListener("change", fit);
  }, []);

  const closeOnNarrow = useCallback(() => {
    if (narrow()) setOpen(false);
  }, []);
  const menu = isMac ? null : <AppMenu {...commands} />;
  useMenuBar(commands);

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
        data-at={side.open && !side.wide ? side.at : undefined}
        data-bare={(side.open && !side.tabs.length) || undefined}
      >
        <div className="gx-reveal" inert={open}>
          {menu}
          <IconButton
            icon="sidebar"
            label={withKey(t("Show sidebar", "Показать панель"), "sidebar")}
            onClick={() => setOpen(true)}
          />
        </div>
        <main
          className="gx-main"
          data-pane={
            viewKey && side.pane ? (side.open ? "card" : "column") : undefined
          }
        >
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
          {viewKey && side.pane && (
            <ActivityPane chatKey={viewKey} onClose={togglePane} />
          )}
        </main>
        {side.open && side.tabs.length > 0 && !side.wide && !side.split && (
          <SideResizer key={side.at} at={side.at} />
        )}
        <SidePanel
          side={side}
          chatKey={viewKey}
          room={room}
          resting={resting}
          onSelect={selectSide}
          onClose={closeSideTab}
          onEnd={endSideTab}
          onAdd={addSide}
          onWide={toggleWide}
          onPlace={placeSide}
          onFile={openFile}
          {...commands}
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
        {isMainWindow && <MeetingBar />}
        {isMainWindow && <BrowserHost />}
        {isMainWindow && <BrowserMini />}
        {find && <FindBar request={find} onClose={closeFind} />}
      </div>
      {settings && (
        <Suspense fallback={null}>
          <SettingsDialog key={settingsSpot?.id ?? "settings"} tab={settings} />
        </Suspense>
      )}
      {search && (
        <Palette
          initial={search === "chats" ? "chats" : "all"}
          onClose={closeSearch}
          onFile={openFile}
          run={commands.run}
        />
      )}
      {dialog && <MenuDialog id={dialog} onClose={closeDialog} />}
      {meeting && <MeetingDialog onClose={() => setMeeting(false)} />}
    </div>
  );
}

function Opening() {
  const { t } = usePreferences();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!isMac) return;
    const timer = setTimeout(() => setSlow(true), 1_500);
    return () => clearTimeout(timer);
  }, []);
  return (
    <main className="gx-sign-in" aria-busy>
      {slow && (
        <>
          <img src={logo} alt="Genyxo" />
          <div role="status">
            <h1>
              {t("Opening your saved sign-in", "Открываем сохранённый вход")}
            </h1>
            <p>
              {t(
                "If macOS asks about the keychain, enter your Mac password and choose Always Allow. This can happen after an update.",
                "Если macOS спросит про связку ключей, введите пароль от Mac и нажмите «Разрешать всегда». Так бывает после обновления.",
              )}
            </p>
          </div>
        </>
      )}
    </main>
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
    void stopPhones();
    void api.showPet(false).catch(() => {});
    clearAvatar();
    sides.clear();
    chats.clear();
    sendQueue.clear();
    artifacts.clear();
    codeStore.clear();
    browserAgent.clear();
    forgetDocuments();
  }, [state]);
  if (state === "loading") return <Opening />;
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
      <WindowControls />
      <TooltipLayer />
    </PreferencesProvider>
  );
}
