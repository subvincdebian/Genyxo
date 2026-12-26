import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { allCommands, type Command } from "../native-workspace/menu-items";
import { Activity } from "./Activity";
import { artifacts, useWorkspace } from "./app-context";
import { useArtifactKinds } from "./artifact-kinds";
import { ArtifactPane } from "./ArtifactPane";
import { artifactKinds } from "./artifact-types";
import type { AppCommands } from "./AppMenu";
import { BackgroundTasks } from "./BackgroundTasks";
import { ChatView } from "./ChatView";
import { useExplain } from "./use-code-explain";
import { codeApi, type CodeProject, type CodeStatus } from "./code-api";
import { onOpenedProject, openedProject } from "./code-project";
import { FilesTab, FileView, useFinishedSteps } from "./Files";
import { usePreferences } from "./preferences-context";
import { wideKey } from "./shortcuts";
import {
  sidePlaces,
  type Side,
  type SideKind,
  type SidePlace,
  type SideTab,
} from "./side-tabs";
import { Tabs } from "./Tabs";
import { TerminalTab } from "./TerminalTab";
import {
  Button,
  Icon,
  IconButton,
  type IconName,
  Menu,
  Popover,
  Problem,
} from "./ui";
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
            {t(
              "There is no Git repository here.",
              "Здесь нет репозитория Git.",
            )}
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
  ["activity", "activity"],
  ["changes", "changes"],
  ["tasks", "tasks"],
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
              <span className="gx-item-label">{t(command.en, command.ru)}</span>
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
  activity: "activity",
  tasks: "tasks",
  artifact: "doc",
};
const placeIcons: Readonly<Record<SidePlace, IconName>> = {
  left: "atLeft",
  right: "atRight",
  top: "atTop",
  bottom: "atBottom",
};

function PanelPlace({
  side,
  onWide,
  onPlace,
  run,
  state,
}: {
  side: Side;
  onWide: () => void;
  onPlace: (at: SidePlace) => void;
} & AppCommands) {
  const { t } = usePreferences();
  const names: Readonly<Record<SidePlace, string>> = {
    left: t("Left", "Слева"),
    right: t("Right", "Справа"),
    top: t("Top", "Сверху"),
    bottom: t("Bottom", "Снизу"),
  };
  const wide = side.wide
    ? t("Show chat", "Показать чат")
    : t("Expand", "Развернуть");
  return (
    <span className="gx-side-place" data-wide={side.wide || undefined}>
      <button
        type="button"
        className="gx-side-wide"
        aria-pressed={side.wide}
        aria-label={side.wide ? wide : t("Expand panel", "Развернуть панель")}
        title={`${wide} (${wideKey})`}
        onClick={onWide}
      >
        <Icon name={side.wide ? "shrink" : "expand"} />
        {side.wide && <span>{wide}</span>}
      </button>
      <Popover
        className="gx-side-chevron"
        popupClassName="gx-place-popup"
        label={t("Move the panel", "Переместить панель")}
        trigger={<Icon name="down" />}
      >
        {(close) => (
          <>
            <p className="gx-filter-label">{t("Move", "Переместить")}</p>
            <div
              className="gx-places"
              role="radiogroup"
              aria-label={t("Panel position", "Положение панели")}
            >
              {sidePlaces.map((at) => (
                <button
                  key={at}
                  type="button"
                  role="radio"
                  data-item
                  aria-checked={at === side.at}
                  aria-label={names[at]}
                  title={names[at]}
                  onClick={() => {
                    close();
                    onPlace(at);
                  }}
                >
                  <Icon name={placeIcons[at]} />
                </button>
              ))}
            </div>
            <hr />
            <button
              type="button"
              className="gx-item"
              data-item
              role="menuitem"
              onClick={() => {
                close();
                onWide();
              }}
            >
              <Icon name={side.wide ? "shrink" : "expand"} />
              <span className="gx-item-label">{wide}</span>
              <kbd>{wideKey}</kbd>
            </button>
            <button
              type="button"
              className="gx-item"
              data-item
              role="menuitem"
              disabled={
                state("move", { field: null, range: null, selected: false })
                  .disabled
              }
              onClick={() => {
                close();
                run("move");
              }}
            >
              <Icon name="external" />
              <span className="gx-item-label">
                {t("Chat in another window", "Чат в другом окне")}
              </span>
            </button>
          </>
        )}
      </Popover>
    </span>
  );
}

export function SidePanel({
  side,
  chatKey,
  onSelect,
  onClose,
  onEnd,
  onAdd,
  onWide,
  onPlace,
  run,
  state,
}: {
  side: Side;
  chatKey: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onEnd: (id: string) => void;
  onAdd: (kind: SideKind) => void;
  onWide: () => void;
  onPlace: (at: SidePlace) => void;
} & AppCommands) {
  const { t } = usePreferences();
  const { createFile } = useWorkspace();
  const project = useSyncExternalStore(onOpenedProject, openedProject);
  const names: Readonly<Record<SideKind, string>> = {
    files: t("Files", "Файлы"),
    changes: t("Changes", "Изменения"),
    terminal: t("Terminal", "Терминал"),
    chat: t("Side chat", "Боковой чат"),
    activity: t("Activity", "Активность"),
    tasks: t("Tasks", "Задачи"),
    artifact: t("File", "Файл"),
  };
  const kinds = useArtifactKinds();
  useSyncExternalStore(artifacts.subscribe, () =>
    side.tabs
      .map((tab) => (tab.file ? artifacts.get(tab.file)?.title : ""))
      .join("\n"),
  );
  const label = (tab: SideTab) => {
    if (tab.kind === "artifact")
      return (
        artifacts.get(tab.file ?? "")?.title || t("Untitled", "Без названия")
      );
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
          <ChatView side chatKey={tab.chat} onMissing={() => onEnd(tab.id)} />
        )
      );
    if (tab.kind === "activity") return shown && <Activity chatKey={chatKey} />;
    if (tab.kind === "artifact")
      return (
        tab.file && (
          <ArtifactPane
            fileKey={tab.file}
            chatKey={chatKey}
            shown={shown}
            onEnd={() => onEnd(tab.id)}
          />
        )
      );
    if (tab.kind === "tasks") return shown && <BackgroundTasks />;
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
                icon:
                  tab.kind === "artifact"
                    ? kinds[artifacts.get(tab.file ?? "")?.kind ?? "doc"].icon
                    : icons[tab.kind],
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
                ...artifactKinds.map((kind) => ({
                  label: kinds[kind].name,
                  icon: kinds[kind].icon,
                  tint: kinds[kind].tint,
                  onSelect: () => createFile(kind),
                })),
                "-",
                ...(
                  [
                    "activity",
                    "changes",
                    "tasks",
                    "files",
                    "terminal",
                    "chat",
                  ] as const
                ).map((kind) => ({
                  label:
                    kind === "terminal"
                      ? t("New terminal", "Новый терминал")
                      : names[kind],
                  icon: icons[kind],
                  onSelect: () => onAdd(kind),
                })),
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
        <PanelPlace
          side={side}
          onWide={onWide}
          onPlace={onPlace}
          run={run}
          state={state}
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
