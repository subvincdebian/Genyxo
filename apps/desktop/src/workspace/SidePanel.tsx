import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { allCommands, type Command } from "../native-workspace/menu-items";
import { artifacts, useWorkspace } from "./app-context";
import { useArtifactKinds } from "./artifact-kinds";
import { ArtifactPane } from "./ArtifactPane";
import { artifactKinds } from "./artifact-types";
import type { AppCommands } from "./AppMenu";
import { BackgroundTasks } from "./BackgroundTasks";
import { hostOf } from "./browser-address";
import { hasBrowser } from "./browser-instance";
import { BrowserTab } from "./BrowserTab";
import { ChatView } from "./ChatView";
import { useBrowserTabs } from "./use-browser";
import { ChangesTab } from "./Changes";
import { onOpenedProject, openedProject } from "./code-project";
import { FilesTab } from "./Files";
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
import { calm } from "./theme";
import { Button, Icon, type IconName, Menu, Popover } from "./ui";

const launchers: readonly (readonly [Command, IconName])[] = [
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
  tasks: "tasks",
  artifact: "doc",
  browser: "globe",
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

function useWidening({ open, tabs, at, wide, split }: Side) {
  const panel = useRef<HTMLElement>(null);
  const bare = useRef<number | null>(null);
  const upright = (at === "left" || at === "right") && !wide && !split;
  const empty = open && upright && !tabs.length;
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const before = bare.current;
    bare.current = empty ? element.clientWidth : null;
    if (before === null || empty || !open || !upright || calm()) return;
    const grown = element.clientWidth - before;
    if (grown <= 0) return;
    const edge = at === "left" ? `0 ${grown}px 0 0` : `0 0 0 ${grown}px`;
    element.animate(
      [{ clipPath: `inset(${edge})` }, { clipPath: "inset(0)" }],
      { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  }, [at, empty, open, upright]);
  return panel;
}

export function SidePanel({
  side,
  chatKey,
  room,
  resting,
  onSelect,
  onClose,
  onEnd,
  onAdd,
  onWide,
  onPlace,
  onFile,
  run,
  state,
}: {
  side: Side;
  chatKey: string | null;
  room: string;
  resting: readonly Readonly<{ room: string; tab: SideTab }>[];
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onEnd: (id: string) => void;
  onAdd: (kind: SideKind) => void;
  onWide: () => void;
  onPlace: (at: SidePlace) => void;
  onFile: (path: string) => void;
} & AppCommands) {
  const { t } = usePreferences();
  const { createFile } = useWorkspace();
  const project = useSyncExternalStore(onOpenedProject, openedProject);
  const names: Readonly<Record<SideKind, string>> = {
    files: t("Files", "Файлы"),
    changes: t("Changes", "Изменения"),
    terminal: t("Terminal", "Терминал"),
    chat: t("Side chat", "Боковой чат"),
    tasks: t("Tasks", "Задачи"),
    artifact: t("File", "Файл"),
    browser: t("Browser", "Браузер"),
  };
  const kinds = useArtifactKinds();
  useSyncExternalStore(artifacts.subscribe, () =>
    side.tabs
      .map((tab) => (tab.file ? artifacts.get(tab.file)?.title : ""))
      .join("\n"),
  );
  const panel = useWidening(side);
  const pages = useBrowserTabs(side.tabs);
  const label = (tab: SideTab) => {
    if (tab.kind === "browser") {
      const page = pages.get(tab.id);
      return (
        page?.title || hostOf(page?.url ?? "") || t("New tab", "Новая вкладка")
      );
    }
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
          folder={tab.folder}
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
    if (tab.kind === "browser") return <BrowserTab id={tab.id} shown={shown} />;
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
      <FilesTab key={project.id} project={project} tab={tab} />
    ) : (
      <ChangesTab key={project.id} project={project} onOpenFile={onFile} />
    );
  };
  return (
    <aside
      ref={panel}
      className="gx-side"
      hidden={!side.open}
      aria-label={t("Side panel", "Боковая панель")}
    >
      <header className="gx-side-head">
        {side.tabs.length > 0 && (
          <Tabs
            label={t("Side panel tabs", "Вкладки боковой панели")}
            items={side.tabs.map((tab) => ({
              id: tab.id,
              label: label(tab),
              image: pages.get(tab.id)?.icon,
              busy: pages.get(tab.id)?.loading,
              icon:
                tab.kind === "artifact"
                  ? kinds[artifacts.get(tab.file ?? "")?.kind ?? "doc"].icon
                  : icons[tab.kind],
            }))}
            active={side.active}
            onSelect={onSelect}
            onClose={onClose}
          />
        )}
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
            ...(["changes", "tasks", "files", "terminal", "chat"] as const).map(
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
              onSelect: () => (hasBrowser ? onAdd("browser") : run("browser")),
            },
          ]}
        />
        <span className="gx-grow" />
        {side.tabs.length > 0 && (
          <PanelPlace
            side={side}
            onWide={onWide}
            onPlace={onPlace}
            run={run}
            state={state}
          />
        )}
      </header>
      <div className="gx-side-body">
        {side.tabs.length === 0 && <Home run={run} />}
        {[...side.tabs.map((tab) => ({ room, tab })), ...resting].map(
          (item) => {
            const { tab } = item;
            const shown =
              side.open && item.room === room && tab.id === side.active;
            return (
              <section
                key={`${item.room}/${tab.id}`}
                hidden={!shown}
                aria-label={label(tab)}
              >
                {body(tab, shown)}
              </section>
            );
          },
        )}
      </div>
    </aside>
  );
}
