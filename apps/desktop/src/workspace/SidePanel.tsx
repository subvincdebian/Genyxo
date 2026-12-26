import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { allCommands, type Command } from "../native-workspace/menu-items";
import type { AppCommands } from "./AppMenu";
import { ChatView } from "./ChatView";
import { useExplain } from "./use-code-explain";
import { codeApi, type CodeProject, type CodeStatus } from "./code-api";
import { onOpenedProject, openedProject } from "./code-project";
import { FilesTab, FileView, useFinishedSteps } from "./Files";
import { usePreferences } from "./preferences-context";
import type { Side, SideKind, SideTab } from "./side-tabs";
import { Tabs } from "./Tabs";
import { TerminalTab } from "./TerminalTab";
import { Button, Icon, IconButton, type IconName, Menu, Problem } from "./ui";
import { useRemote } from "./use-remote";

function ChangesTab({ project }: { project: CodeProject }) {
  const { t } = usePreferences();
  const explain = useExplain();
  const [opened, setOpened] = useState<string | null>(null);
  const loadStatus = useCallback(
    () =>
      project.trusted
        ? codeApi.status(project.id)
        : Promise.resolve<CodeStatus | null>(null),
    [project.id, project.trusted],
  );
  const { data: status, error, reload } = useRemote(loadStatus);
  const finished = useFinishedSteps();
  useEffect(() => {
    void reload();
  }, [finished, reload]);
  useEffect(() => {
    const focus = () => void reload();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [reload]);
  const changes = status?.changes ?? [];
  if (opened)
    return (
      <div className="gx-panel">
        <FileView
          key={opened}
          project={project.id}
          path={opened}
          mode="diff"
          version={finished}
          onBack={() => setOpened(null)}
        />
      </div>
    );
  return (
    <div className="gx-panel">
      <header>
        <span>
          {changes.length
            ? t(
                `Changed files: ${changes.length}`,
                `Изменено файлов: ${changes.length}`,
              )
            : project.name}
        </span>
        <span className="gx-grow" />
        <IconButton
          icon="retry"
          label={t("Refresh", "Обновить")}
          onClick={() => void reload()}
        />
      </header>
      <div className="gx-panel-body">
        {error !== null ? (
          <Problem text={explain(error)} onRetry={() => void reload()} />
        ) : !project.trusted ? (
          <p className="gx-block-text">
            {t(
              "Changes appear after you trust the folder.",
              "Изменения появятся, когда вы подтвердите доверие к папке.",
            )}
          </p>
        ) : status && !status.git ? (
          <p className="gx-block-text">
            {t("There is no Git repository here.", "Здесь нет репозитория Git.")}
          </p>
        ) : changes.length ? (
          <ul className="gx-tree">
            {changes.map((change) => (
              <li key={change.path}>
                <button type="button" onClick={() => setOpened(change.path)}>
                  <b>{change.status.trim().slice(0, 1) || "M"}</b>
                  {change.path}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          status && (
            <p className="gx-block-text">
              {t("The working tree is clean.", "Рабочая копия без изменений.")}
            </p>
          )
        )}
      </div>
    </div>
  );
}

const launchers: readonly (readonly [Command, IconName])[] = [
  ["changes", "changes"],
  ["browser", "globe"],
  ["files", "folder"],
  ["terminal", "terminal"],
  ["side-chat", "chat"],
];

function Home({ run }: { run: AppCommands["run"] }) {
  const { t } = usePreferences();
  const commands = allCommands();
  return (
    <div className="gx-side-home">
      {launchers.map(([id, icon]) => {
        const command = commands.find((item) => item.id === id);
        return (
          command && (
            <button
              key={id}
              type="button"
              className="gx-item"
              onClick={() => run(id)}
            >
              <Icon name={icon} />
              <span className="gx-item-label">
                {t(command.en, command.ru)}
              </span>
              <kbd>{command.key}</kbd>
            </button>
          )
        );
      })}
    </div>
  );
}

const icons: Readonly<Record<SideKind, IconName>> = {
  files: "folder",
  changes: "changes",
  terminal: "terminal",
  chat: "chat",
};

export function SidePanel({
  side,
  onSelect,
  onClose,
  onEnd,
  onAdd,
  onWide,
  run,
}: {
  side: Side;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onEnd: (id: string) => void;
  onAdd: (kind: SideKind) => void;
  onWide: () => void;
  run: AppCommands["run"];
}) {
  const { t } = usePreferences();
  const project = useSyncExternalStore(onOpenedProject, openedProject);
  const names: Readonly<Record<SideKind, string>> = {
    files: t("Files", "Файлы"),
    changes: t("Changes", "Изменения"),
    terminal: t("Terminal", "Терминал"),
    chat: t("Side chat", "Боковой чат"),
  };
  const label = (tab: SideTab) => {
    const number = tab.id.split(":")[1];
    return number && number !== "1"
      ? `${names[tab.kind]} ${number}`
      : names[tab.kind];
  };
  const body = (tab: SideTab, shown: boolean) => {
    if (tab.kind === "terminal")
      return (
        <TerminalTab
          tab={tab.id}
          shown={shown}
          onFolder={() => run("open-folder")}
          onEnd={() => onEnd(tab.id)}
        />
      );
    if (tab.kind === "chat")
      return (
        shown &&
        tab.chat && (
          <ChatView chatKey={tab.chat} onMissing={() => onEnd(tab.id)} />
        )
      );
    if (!project)
      return (
        <div className="gx-side-empty">
          <Icon name="folder" />
          <p>
            {t(
              "Files and changes appear after you open a folder.",
              "Файлы и изменения появятся, когда вы откроете папку.",
            )}
          </p>
          <Button icon="folder" onClick={() => run("open-folder")}>
            {t("Open folder", "Открыть папку")}
          </Button>
        </div>
      );
    return tab.kind === "files" ? (
      <FilesTab key={project.id} project={project} />
    ) : (
      <ChangesTab key={project.id} project={project} />
    );
  };
  return (
    <aside
      className="gx-side"
      hidden={!side.open}
      aria-label={t("Side panel", "Боковая панель")}
    >
      <header className="gx-side-head">
        {side.tabs.length > 0 && (
          <>
            <Tabs
              label={t("Side panel tabs", "Вкладки боковой панели")}
              items={side.tabs.map((tab) => ({
                id: tab.id,
                label: label(tab),
                icon: icons[tab.kind],
              }))}
              active={side.active}
              onSelect={onSelect}
              onClose={onClose}
            />
            <Menu
              trigger={<Icon name="plus" />}
              className="gx-icon-button"
              label={t("Open another", "Открыть другое")}
              items={[
                ...(["files", "changes", "terminal", "chat"] as const).map(
                  (kind) => ({
                    label:
                      kind === "terminal"
                        ? t("New terminal", "Новый терминал")
                        : names[kind],
                    icon: icons[kind],
                    onSelect: () => onAdd(kind),
                  }),
                ),
                "-",
                {
                  label: t("Browser", "Браузер"),
                  icon: "globe",
                  onSelect: () => run("browser"),
                },
              ]}
            />
          </>
        )}
        <span className="gx-grow" />
        <IconButton
          icon={side.wide ? "shrink" : "expand"}
          className="gx-side-wide"
          label={
            side.wide
              ? t("Restore panel size", "Вернуть размер панели")
              : t("Expand panel", "Развернуть панель")
          }
          aria-pressed={side.wide}
          onClick={onWide}
        />
      </header>
      <div className="gx-side-body">
        {side.tabs.length === 0 && <Home run={run} />}
        {side.tabs.map((tab) => {
          const shown = side.open && tab.id === side.active;
          return (
            <section key={tab.id} hidden={!shown} aria-label={label(tab)}>
              {body(tab, shown)}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
