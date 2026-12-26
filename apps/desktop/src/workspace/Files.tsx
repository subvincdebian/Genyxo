import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { GitDiff } from "./AgentSteps";
import { useExplain } from "./use-code-explain";
import { codeApi, type CodeEntry, type CodeProject } from "./code-api";
import { codeStore } from "./code-instance";
import { shownTask } from "./code-project";
import {
  places,
  readFilesOptions,
  tabSizes,
  type FilesOptions,
} from "./files-options";
import { languageOf } from "./highlight";
import { CodeText } from "./CodeView";
import { usePreferences } from "./preferences-context";
import { fileTreeKey, goFileKey } from "./shortcuts";
import { afterClose } from "./side-tabs";
import { useSignal } from "./signals";
import { Tabs } from "./Tabs";
import {
  CopyButton,
  Icon,
  IconButton,
  Loading,
  Popover,
  Problem,
  SearchField,
} from "./ui";
import { useRemote } from "./use-remote";

const optionsKey = "genyxo.desktop.files-view.v1";

const finishedSteps = (): number => {
  const task = shownTask();
  return Object.values((task && codeStore.get(task)?.steps) || {}).filter(
    (step) => step.state === "done" || step.state === "failed",
  ).length;
};

export function useFinishedSteps(): number {
  return useSyncExternalStore(codeStore.subscribe, finishedSteps);
}

function Folder({
  project,
  path,
  depth,
  current,
  onOpen,
}: {
  project: string;
  path: string;
  depth: number;
  current: string | null;
  onOpen: (path: string) => void;
}) {
  const explain = useExplain();
  const { t } = usePreferences();
  const load = useCallback(() => codeApi.list(project, path), [path, project]);
  const { data, error, reload } = useRemote(load);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  if (error !== null)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!data) return depth ? null : <Loading rows={9} shape="tree" />;
  if (!data.length)
    return <p className="gx-tree-empty">{t("Empty", "Пусто")}</p>;
  const toggle = (entry: CodeEntry) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(entry.path)) next.add(entry.path);
      return next;
    });
  return (
    <ul className="gx-tree" data-nested={depth > 0 || undefined}>
      {data.map((entry) => (
        <li key={entry.path}>
          <button
            type="button"
            aria-current={entry.path === current || undefined}
            aria-expanded={entry.directory ? open.has(entry.path) : undefined}
            onClick={() =>
              entry.directory ? toggle(entry) : onOpen(entry.path)
            }
          >
            <Icon name={entry.directory ? "right" : "file"} />
            {entry.name}
          </button>
          {entry.directory && open.has(entry.path) && (
            <Folder
              project={project}
              path={entry.path}
              depth={depth + 1}
              current={current}
              onOpen={onOpen}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

export function FileView({
  project,
  path,
  mode,
  version,
  onBack,
}: {
  project: string;
  path: string;
  mode: "file" | "diff";
  version?: number;
  onBack?: () => void;
}) {
  const { t } = usePreferences();
  const explain = useExplain();
  const load = useCallback(
    async () =>
      mode === "diff"
        ? codeApi.diff(project, path)
        : (await codeApi.read(project, path)).content,
    [mode, path, project],
  );
  const { data, error, reload } = useRemote(load);
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    void reload();
  }, [reload, version]);
  return (
    <div className="gx-file">
      <header>
        {onBack && (
          <IconButton icon="back" label={t("Back", "Назад")} onClick={onBack} />
        )}
        <span title={path}>{path}</span>
        {data !== null && <CopyButton value={() => data} />}
      </header>
      {error !== null && (
        <Problem text={explain(error)} onRetry={() => void reload()} />
      )}
      {error === null && data === null && <Loading rows={14} shape="source" />}
      {data !== null &&
        (mode === "diff" ? (
          data.trim() ? (
            <GitDiff source={data} />
          ) : (
            <p className="gx-block-text">
              {t("No text changes.", "Текстовых изменений нет.")}
            </p>
          )
        ) : (
          <pre className="gx-source" tabIndex={0}>
            <code>
              <CodeText source={data} language={languageOf(path)} />
            </code>
          </pre>
        ))}
    </div>
  );
}

function FileSearch({
  project,
  query,
  onQuery,
  onOpen,
}: {
  project: string;
  query: string;
  onQuery: (query: string) => void;
  onOpen: (path: string) => void;
}) {
  const { t } = usePreferences();
  const explain = useExplain();
  const needle = query.trim();
  const [found, setFound] = useState<{
    query: string;
    items: Awaited<ReturnType<typeof codeApi.search>>;
    error: unknown;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!needle) return;
    let current = true;
    const timer = setTimeout(() => {
      codeApi.search(project, needle).then(
        (items) => current && setFound({ query: needle, items, error: null }),
        (error: unknown) =>
          current && setFound({ query: needle, items: [], error }),
      );
    }, 220);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [attempt, needle, project]);
  const ready = needle !== "" && found?.query === needle;
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    field.current?.querySelector("input")?.focus();
  }, []);
  return (
    <div ref={field} className="gx-file-search">
      <SearchField
        value={query}
        label={t("Find in files", "Найти в файлах")}
        onChange={onQuery}
      />
      {needle && !ready && <Loading rows={4} shape="results" />}
      {ready && found.error !== null && (
        <Problem
          text={explain(found.error)}
          onRetry={() => {
            setFound(null);
            setAttempt((value) => value + 1);
          }}
        />
      )}
      {ready && found.error === null && !found.items.length && (
        <p className="gx-block-text">
          {t("Nothing found", "Ничего не найдено")}
        </p>
      )}
      {ready && (
        <ul>
          {found.items.map((item, index) => (
            <li key={`${item.path}:${item.line}:${index}`}>
              <button type="button" onClick={() => onOpen(item.path)}>
                <small>
                  {item.line ? `${item.path}:${item.line}` : item.path}
                </small>
                {item.text && <code>{item.text.trim()}</code>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({
  label,
  value,
  shortcut,
  checked,
  more,
  onSelect,
}: {
  label: string;
  value?: string;
  shortcut?: string;
  checked?: boolean;
  more?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      data-item
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked}
      aria-haspopup={more ? "menu" : undefined}
      className="gx-item"
      onClick={onSelect}
    >
      <span className="gx-item-label">{label}</span>
      {checked && <Icon name="check" />}
      {(value ?? shortcut) && <kbd>{value ?? shortcut}</kbd>}
      {more && <Icon name="right" />}
    </button>
  );
}

function FilesMenu({
  options,
  onChange,
  onSearch,
  onCollapse,
  onRefresh,
  close,
}: {
  options: FilesOptions;
  onChange: (patch: Partial<FilesOptions>) => void;
  onSearch: () => void;
  onCollapse: () => void;
  onRefresh: () => void;
  close: () => void;
}) {
  const { t } = usePreferences();
  const [page, setPage] = useState<"place" | "tab" | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const turned = useRef(false);
  useEffect(() => {
    if (turned.current)
      body.current?.querySelector<HTMLElement>("[data-item]")?.focus();
    turned.current = true;
  }, [page]);
  const names = {
    auto: t("Automatic", "Автоматически"),
    right: t("Right", "Справа"),
    top: t("Top", "Сверху"),
  } as const;
  const then = (act: () => void) => () => {
    close();
    act();
  };
  if (page)
    return (
      <div ref={body} key={page}>
        <button
          type="button"
          data-item
          role="menuitem"
          className="gx-item gx-item-back"
          onClick={() => setPage(null)}
        >
          <Icon name="back" />
          <span className="gx-item-label">
            {page === "place"
              ? t("File tree position", "Положение дерева")
              : t("Tab size", "Размер табуляции")}
          </span>
        </button>
        <hr />
        {page === "place"
          ? places.map((place) => (
              <Row
                key={place}
                label={names[place]}
                checked={options.place === place}
                onSelect={then(() => onChange({ place, tree: true }))}
              />
            ))
          : tabSizes.map((tab) => (
              <Row
                key={tab}
                label={String(tab)}
                checked={options.tab === tab}
                onSelect={then(() => onChange({ tab }))}
              />
            ))}
      </div>
    );
  return (
    <div ref={body} key="main">
      <Row
        label={t("Go to file or search", "Перейти к файлу или найти")}
        shortcut={goFileKey}
        onSelect={then(onSearch)}
      />
      <hr />
      <Row
        label={t("Show file tree", "Показывать дерево")}
        checked={options.tree}
        shortcut={fileTreeKey}
        onSelect={then(() => onChange({ tree: !options.tree }))}
      />
      <Row
        label={t("File tree position", "Положение дерева")}
        value={names[options.place]}
        more
        onSelect={() => setPage("place")}
      />
      <Row
        label={t("Collapse all folders", "Свернуть все папки")}
        onSelect={then(onCollapse)}
      />
      <Row label={t("Refresh", "Обновить")} onSelect={then(onRefresh)} />
      <hr />
      <Row
        label={t("Word wrap", "Перенос строк")}
        checked={options.wrap}
        onSelect={then(() => onChange({ wrap: !options.wrap }))}
      />
      <Row
        label={t("Tab size", "Размер табуляции")}
        value={String(options.tab)}
        more
        onSelect={() => setPage("tab")}
      />
    </div>
  );
}

export function FilesTab({ project }: { project: CodeProject }) {
  const { t } = usePreferences();
  const [options, setOptions] = useState(() =>
    readFilesOptions(localStorage.getItem(optionsKey)),
  );
  const [opened, setOpened] = useState<readonly string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [tree, setTree] = useState(0);
  const [refreshed, setRefreshed] = useState(0);
  const finished = useFinishedSteps();
  const change = (patch: Partial<FilesOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    localStorage.setItem(optionsKey, JSON.stringify(next));
  };
  const search = () => {
    change({ tree: true });
    setSearching(true);
  };
  useSignal("file-search", search);
  useSignal("file-tree", () => change({ tree: !options.tree }));
  const open = (path: string) => {
    setOpened((paths) => (paths.includes(path) ? paths : [...paths, path]));
    setCurrent(path);
  };
  useSignal("file-open", open);
  const close = (path: string) => {
    setCurrent(afterClose(opened, current, path));
    setOpened(opened.filter((item) => item !== path));
  };
  return (
    <div
      className="gx-files-view"
      data-place={options.place}
      data-wrap={options.wrap || undefined}
      data-tab={options.tab}
    >
      <header>
        <Tabs
          label={t("Open files", "Открытые файлы")}
          items={opened.map((path) => ({
            id: path,
            label: path.slice(path.lastIndexOf("/") + 1),
            title: path,
          }))}
          active={current}
          onSelect={setCurrent}
          onClose={close}
        />
        <span className="gx-grow" />
        <IconButton
          icon="tree"
          label={t(
            `File tree (${fileTreeKey})`,
            `Дерево файлов (${fileTreeKey})`,
          )}
          aria-pressed={options.tree}
          onClick={() => change({ tree: !options.tree })}
        />
        <Popover
          trigger={<Icon name="more" />}
          className="gx-icon-button"
          label={t("File options", "Параметры файлов")}
          popupClassName="gx-files-menu"
        >
          {(hide) => (
            <FilesMenu
              options={options}
              onChange={change}
              onSearch={search}
              onCollapse={() => setTree((value) => value + 1)}
              onRefresh={() => {
                setTree((value) => value + 1);
                setRefreshed((value) => value + 1);
              }}
              close={hide}
            />
          )}
        </Popover>
      </header>
      <div className="gx-files-body" data-tree={options.tree || undefined}>
        <div className="gx-files-open">
          {opened.map((path) => (
            <div key={path} hidden={path !== current}>
              <FileView
                project={project.id}
                path={path}
                mode="file"
                version={finished + refreshed}
              />
            </div>
          ))}
          {current === null && (
            <div className="gx-side-empty">
              <Icon name="folder" />
              <strong>
                {t("Open files appear here", "Здесь появятся открытые файлы")}
              </strong>
              <p>{t("Pick a file in the tree.", "Выберите файл в дереве.")}</p>
            </div>
          )}
        </div>
        {options.tree && (
          <div
            className="gx-files-tree"
            onKeyDown={(event) => {
              if (event.key === "Escape" && searching) setSearching(false);
            }}
          >
            {searching && (
              <div className="gx-files-search">
                <IconButton
                  icon="back"
                  label={t("Back to the tree", "Вернуться к дереву")}
                  onClick={() => setSearching(false)}
                />
                <FileSearch
                  project={project.id}
                  query={query}
                  onQuery={setQuery}
                  onOpen={open}
                />
              </div>
            )}
            <div hidden={searching}>
              <Folder
                key={tree}
                project={project.id}
                path=""
                depth={0}
                current={current}
                onOpen={open}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
