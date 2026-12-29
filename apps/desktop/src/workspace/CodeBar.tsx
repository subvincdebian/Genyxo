import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useWorkspace } from "./app-context";
import { includesText } from "./catalog-filters";
import type { AgentMode } from "./code-agent";
import { codeApi, type CodeProject, type CodeStatus } from "./code-api";
import { setWork } from "./code-project";
import type { Project } from "./contracts";
import { linkedFolder, pinFolder, usePinnedFolders } from "./local-marks";
import { NewProject } from "./NewProject";
import { PopoverView } from "./PopoverViews";
import { ServerFolder } from "./ServerFolder";
import { signal } from "./signals";
import { useOwn } from "./own-settings";
import { usePreferences } from "./preferences-context";
import {
  Icon,
  IconButton,
  Loading,
  Popover,
  ProjectGlyph,
  useFeedback,
  type IconName,
} from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";

export function Row({
  icon,
  label,
  hint,
  note,
  checked,
  disabled,
  deeper,
  onSelect,
}: {
  icon: IconName | ReactNode;
  label: string;
  hint?: string;
  note?: string;
  checked?: boolean;
  disabled?: boolean;
  deeper?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      data-item
      role={checked === undefined || deeper ? "menuitem" : "menuitemradio"}
      aria-checked={deeper ? undefined : checked}
      className="gx-item"
      disabled={disabled}
      title={hint}
      aria-haspopup={deeper ? "menu" : undefined}
      onClick={onSelect}
      onKeyDown={(event) => deeper && event.key === "ArrowRight" && onSelect()}
    >
      {typeof icon === "string" ? <Icon name={icon as IconName} /> : icon}
      <span className="gx-item-label">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {note && <small className="gx-tag">{note}</small>}
      {deeper ? <Icon name="right" /> : checked && <Icon name="check" />}
    </button>
  );
}

function Pill({ icon, text }: { icon: IconName; text: string }) {
  return (
    <>
      <Icon name={icon} />
      <span key={text}>{text}</span>
      <Icon name="down" />
    </>
  );
}

function Finder({
  value,
  label,
  onChange,
  onEnter,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
  onEnter: () => void;
}) {
  return (
    <input
      className="gx-popover-search"
      data-autofocus
      value={value}
      placeholder={label}
      aria-label={label}
      maxLength={200}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) onEnter();
      }}
    />
  );
}

function Places({
  host,
  close,
  onLocal,
  onServer,
}: {
  host: string | null;
  close: () => void;
  onLocal: () => void;
  onServer: (host: string | null) => void;
}) {
  const { t } = usePreferences();
  const { data } = useRemote(codeApi.hosts);
  const [query, setQuery] = useState("");
  const [servers, setServers] = useState(false);
  const known = data?.hosts ?? [];
  const hosts =
    host && !known.some((item) => item.name === host)
      ? [{ name: host, address: null }, ...known]
      : known;
  const found = hosts.filter((item) =>
    includesText(query, item.name, item.address ?? ""),
  );
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  if (servers)
    return (
      <PopoverView
        key="servers"
        title={t("SSH server", "SSH-сервер")}
        back={t("Back to places", "Назад к местам")}
        onBack={() => setServers(false)}
      >
        <Finder
          value={query}
          label={t("Find a server", "Найти сервер")}
          onChange={setQuery}
          onEnter={() =>
            found[0]
              ? pick(() => onServer(found[0].name))()
              : pick(() => onServer(null))()
          }
        />
        <div className="gx-popover-list">
          {!data && <Loading rows={2} shape="nav" />}
          {found.map((item) => (
            <Row
              key={item.name}
              icon="server"
              label={item.name}
              hint={item.address ?? undefined}
              checked={item.name === host}
              onSelect={pick(() => onServer(item.name))}
            />
          ))}
          {data && !found.length && (
            <p className="gx-popover-empty">
              {query
                ? t("Nothing found", "Ничего не найдено")
                : t(
                    "No servers in the SSH config yet",
                    "В настройках SSH пока нет серверов",
                  )}
            </p>
          )}
          <hr />
          <Row
            icon="plus"
            label={t("Connect a server…", "Подключить сервер…")}
            onSelect={pick(() => onServer(null))}
          />
        </div>
      </PopoverView>
    );
  return (
    <PopoverView key="places">
      <div className="gx-popover-list">
        <Row
          icon="computer"
          label={t("This computer", "Этот компьютер")}
          hint={t("Runs on this machine", "Работает на этой машине")}
          checked={host === null}
          onSelect={pick(onLocal)}
        />
        <Row
          icon="cloud"
          label={t("Cloud", "Облако")}
          hint={t("Runs in a cloud environment", "Работает в облачной среде")}
          note={t("In development", "В разработке")}
          disabled
          onSelect={() => {}}
        />
        <hr />
        <Row
          icon="server"
          label={t("SSH server", "SSH-сервер")}
          hint={
            host ??
            t("Over SSH, with your own keys", "По SSH, с вашими ключами")
          }
          deeper
          checked={host === null ? undefined : true}
          onSelect={() => setServers(true)}
        />
      </div>
    </PopoverView>
  );
}

const siteNames: Readonly<Record<string, string>> = {
  "github.com": "GitHub",
  "gitlab.com": "GitLab",
  "bitbucket.org": "Bitbucket",
};

export function FolderActions({
  project,
  parts,
  close,
  onBack,
  onOpen,
  onAdd,
  onParts,
  onForget,
}: {
  project: CodeProject;
  parts: readonly CodeProject[];
  close: () => void;
  onBack?: () => void;
  onOpen: () => void;
  onAdd: () => void;
  onParts: (parts: readonly CodeProject[]) => void;
  onForget: (project: CodeProject) => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const { id, trusted } = project;
  const look = useCallback(
    () => (trusted ? codeApi.site(id, false) : Promise.resolve(null)),
    [id, trusted],
  );
  const { data: site } = useRemote(look);
  const fail = (error: unknown) => notify(explain(error), { tone: "error" });
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  const siteName = site ? (siteNames[new URL(site).host] ?? "Git") : null;
  return (
    <PopoverView
      key="folder"
      title={project.name}
      hint={project.path}
      back={t("Back to folders", "Назад к папкам")}
      onBack={onBack}
    >
      <div className="gx-popover-list">
        {!project.host && (
          <Row
            icon="folder"
            label={t("Show in Explorer", "Показать в Проводнике")}
            onSelect={pick(() => void codeApi.reveal(id).catch(fail))}
          />
        )}
        {siteName && (
          <Row
            icon="external"
            label={t(
              `Open the repository on ${siteName}`,
              `Открыть репозиторий на ${siteName}`,
            )}
            onSelect={pick(() => void codeApi.site(id, true).catch(fail))}
          />
        )}
        {!project.host && (
          <Row
            icon="terminal"
            label={t("Open in terminal", "Открыть в терминале")}
            onSelect={pick(() => signal("terminal"))}
          />
        )}
        <Row
          icon="copy"
          label={t("Copy path", "Скопировать путь")}
          onSelect={pick(
            () =>
              void navigator.clipboard
                .writeText(project.path)
                .then(() => notify(t("Path copied", "Путь скопирован")))
                .catch(fail),
          )}
        />
        <hr />
        {parts.map((part) => (
          <div key={part.id} className="gx-item-pair is-part">
            <span className="gx-item" title={part.path}>
              <Icon name="folder" />
              <span className="gx-item-label">
                {part.name}
                <small>{part.path}</small>
              </span>
            </span>
            <IconButton
              icon="close"
              label={t(
                `Remove ${part.name} from the project`,
                `Убрать ${part.name} из проекта`,
              )}
              onClick={() => onParts(parts.filter((item) => item !== part))}
            />
          </div>
        ))}
        <Row
          icon="plus"
          label={t("Add a folder…", "Добавить папку…")}
          hint={t(
            "The agent will work in both",
            "Агент будет работать сразу в обеих",
          )}
          disabled={parts.length >= 5}
          onSelect={pick(onAdd)}
        />
        <Row
          icon="retry"
          label={t("Change folder…", "Сменить папку…")}
          onSelect={pick(onOpen)}
        />
        <hr />
        <Row
          icon="close"
          label={t("Remove from the list", "Убрать из списка")}
          hint={t("Files stay in place", "Файлы останутся на месте")}
          onSelect={pick(() => onForget(project))}
        />
      </div>
    </PopoverView>
  );
}

function Folders({
  projects,
  project,
  parts,
  close,
  onSelect,
  onOpen,
  onAdd,
  onCreate,
  onParts,
  onForget,
}: {
  projects: readonly CodeProject[];
  project: CodeProject | null;
  parts: readonly CodeProject[];
  close: () => void;
  onSelect: (id: string | null) => void;
  onOpen: () => void;
  onAdd: () => void;
  onCreate: () => void;
  onParts: (parts: readonly CodeProject[]) => void;
  onForget: (project: CodeProject) => void;
}) {
  const { t } = usePreferences();
  const pinned = usePinnedFolders();
  const [query, setQuery] = useState("");
  const [deeper, setDeeper] = useState(false);
  const host = project?.host ?? null;
  const here = projects.filter((item) => item.host === host);
  const found = here.filter((item) =>
    includesText(query, item.name, item.path),
  );
  const shown = [
    ...found.filter((item) => pinned.includes(item.id)),
    ...found.filter((item) => !pinned.includes(item.id)),
  ];
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  if (project && deeper)
    return (
      <FolderActions
        project={project}
        parts={parts}
        close={close}
        onBack={() => setDeeper(false)}
        onOpen={onOpen}
        onAdd={onAdd}
        onParts={onParts}
        onForget={onForget}
      />
    );
  return (
    <PopoverView key="folders">
      {here.length > 5 && (
        <Finder
          value={query}
          label={t("Find a folder", "Найти папку")}
          onChange={setQuery}
          onEnter={() => shown[0] && pick(() => onSelect(shown[0].id))()}
        />
      )}
      <div className="gx-popover-list">
        {project && (
          <>
            <Row
              icon="folder"
              label={project.name}
              hint={
                parts.length
                  ? t(
                      `And ${parts.map((part) => part.name).join(", ")}`,
                      `И ещё ${parts.map((part) => part.name).join(", ")}`,
                    )
                  : t("Actions with the folder", "Действия с папкой")
              }
              deeper
              onSelect={() => setDeeper(true)}
            />
            <hr />
          </>
        )}
        {shown.map((item) => {
          const fixed = pinned.includes(item.id);
          return (
            <div key={item.id} className="gx-item-pair">
              <Row
                icon="folder"
                label={item.name}
                hint={item.path}
                checked={item.id === project?.id}
                onSelect={pick(() => onSelect(item.id))}
              />
              <IconButton
                icon="pin"
                className={fixed ? "is-on" : ""}
                aria-pressed={fixed}
                label={
                  fixed
                    ? t(`Unpin ${item.name}`, `Открепить ${item.name}`)
                    : t(`Pin ${item.name}`, `Закрепить ${item.name}`)
                }
                onClick={() => pinFolder(item.id, !fixed)}
              />
            </div>
          );
        })}
        {!shown.length && query && (
          <p className="gx-popover-empty">
            {t("Nothing found", "Ничего не найдено")}
          </p>
        )}
        {shown.length > 0 && <hr />}
        <Row
          icon="folder"
          label={
            host
              ? t("Another folder on the server…", "Другая папка на сервере…")
              : t("Open or create a folder…", "Открыть или создать папку…")
          }
          onSelect={pick(onOpen)}
        />
        <Row
          icon="plus"
          label={t("New project…", "Новый проект…")}
          hint={t(
            "From one or several folders",
            "Из одной или нескольких папок",
          )}
          onSelect={pick(onCreate)}
        />
        <Row
          icon="noFolder"
          label={t("Work without a folder", "Работать без папки")}
          checked={project === null}
          onSelect={pick(() => onSelect(null))}
        />
      </div>
    </PopoverView>
  );
}

export type ChatWork = Readonly<{
  busy: boolean;
  space: Project | null;
  onSpace: (id: number | null) => void;
}>;

function ChatPlaces({
  work,
  projects,
  project,
  parts,
  close,
  onSelect,
  onOpen,
  onServer,
  onAdd,
  onParts,
  onForget,
}: {
  work: ChatWork;
  projects: readonly CodeProject[];
  project: CodeProject | null;
  parts: readonly CodeProject[];
  close: () => void;
  onSelect: (id: string | null) => void;
  onOpen: () => void;
  onServer: () => void;
  onAdd: () => void;
  onParts: (parts: readonly CodeProject[]) => void;
  onForget: (project: CodeProject) => void;
}) {
  const { t } = usePreferences();
  const { projects: known, navigate } = useWorkspace();
  const pinned = usePinnedFolders();
  const [query, setQuery] = useState("");
  const [deeper, setDeeper] = useState(false);
  const { busy, space, onSpace } = work;
  const spaces = (known ?? [])
    .filter((item) => !item.archived && includesText(query, item.name))
    .sort((left, right) => Number(right.pinned) - Number(left.pinned));
  const folders = projects
    .filter((item) => includesText(query, item.name, item.path))
    .sort(
      (left, right) =>
        Number(pinned.includes(right.id)) - Number(pinned.includes(left.id)),
    );
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  const chooseSpace = (item: Project) => {
    const next = item.id === space?.id ? null : item.id;
    onSpace(next);
    const linked = next && !project && !busy ? linkedFolder(next) : null;
    if (linked && projects.some((folder) => folder.id === linked))
      onSelect(linked);
  };
  if (project && deeper)
    return (
      <FolderActions
        project={project}
        parts={parts}
        close={close}
        onBack={() => setDeeper(false)}
        onOpen={onOpen}
        onAdd={onAdd}
        onParts={onParts}
        onForget={onForget}
      />
    );
  return (
    <PopoverView key="places">
      {(known?.length ?? 0) + projects.length > 5 && (
        <Finder
          value={query}
          label={t("Find a project or folder", "Найти проект или папку")}
          onChange={setQuery}
          onEnter={() => {
            if (spaces[0]) pick(() => chooseSpace(spaces[0]))();
            else if (folders[0] && !busy) pick(() => onSelect(folders[0].id))();
          }}
        />
      )}
      <div className="gx-popover-list">
        {project && !query && (
          <>
            <Row
              icon="folder"
              label={project.name}
              hint={t("Actions with the folder", "Действия с папкой")}
              deeper
              disabled={busy}
              onSelect={() => setDeeper(true)}
            />
            <hr />
          </>
        )}
        {spaces.length > 0 && (
          <div role="group" aria-label={t("Projects", "Проекты")}>
            <p className="gx-filter-label" aria-hidden="true">
              {t("Projects", "Проекты")}
            </p>
            {spaces.map((item) => (
              <Row
                key={item.id}
                icon={<ProjectGlyph icon={item.icon} color={item.color} />}
                label={item.name}
                checked={item.id === space?.id}
                onSelect={pick(() => chooseSpace(item))}
              />
            ))}
          </div>
        )}
        {folders.length > 0 && (
          <div role="group" aria-label={t("Folders", "Папки")}>
            <p className="gx-filter-label" aria-hidden="true">
              {t("Folders", "Папки")}
            </p>
            {folders.map((item) => (
              <Row
                key={item.id}
                icon={item.host ? "server" : "folder"}
                label={item.name}
                hint={item.host ? `${item.host} · ${item.path}` : item.path}
                checked={item.id === project?.id}
                disabled={busy}
                onSelect={pick(() =>
                  onSelect(item.id === project?.id ? null : item.id),
                )}
              />
            ))}
          </div>
        )}
        {query && !spaces.length && !folders.length && (
          <p className="gx-popover-empty">
            {t("Nothing found", "Ничего не найдено")}
          </p>
        )}
        {(spaces.length > 0 || folders.length > 0) && <hr />}
        <Row
          icon="folder"
          label={t("Add a folder…", "Добавить папку…")}
          disabled={busy}
          onSelect={pick(onOpen)}
        />
        <Row
          icon="server"
          label={t("Folder on a server…", "Папка на сервере…")}
          disabled={busy}
          onSelect={pick(onServer)}
        />
        <Row
          icon="plus"
          label={t("New project…", "Новый проект…")}
          onSelect={pick(() => {
            navigate({ page: "projects" });
            signal("project");
          })}
        />
        {(project || space) && (
          <Row
            icon="noFolder"
            label={t("No project or folder", "Без проекта и папки")}
            disabled={busy}
            onSelect={pick(() => {
              if (space) onSpace(null);
              if (project) onSelect(null);
            })}
          />
        )}
      </div>
    </PopoverView>
  );
}

const same = (left: string, right: string) =>
  left.replaceAll("\\", "/").toLowerCase() ===
  right.replaceAll("\\", "/").toLowerCase();

export function Branches({
  project,
  projects,
  changed,
  current,
  close,
  onSwitched,
  onProject,
}: {
  project: CodeProject;
  projects: readonly CodeProject[];
  changed: number;
  current: string | null;
  close: () => void;
  onSwitched: () => void;
  onProject: (project: CodeProject) => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const load = useCallback(() => codeApi.branches(project.id), [project.id]);
  const { data, error } = useRemote(load);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const { prefix } = useOwn();
  const typed = query.trim().replace(/\s+/g, "-");
  const name =
    !typed ||
    typed.startsWith(prefix) ||
    data?.some((item) => item.name === typed)
      ? typed
      : prefix + typed;
  const found = (data ?? []).filter((item) => includesText(query, item.name));
  const fresh = name !== "" && !data?.some((item) => item.name === name);
  async function act(run: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await run();
      close();
    } catch (reason) {
      notify(explain(reason), { tone: "error" });
      setBusy(false);
    }
  }
  const go = (branch: string, create: boolean) =>
    act(async () => {
      await codeApi.switchBranch(project.id, branch, create);
      onSwitched();
      notify(t(`Now on ${branch}`, `Открыта ветка ${branch}`));
    });
  const copy = () =>
    act(async () => {
      onProject(await codeApi.worktree(project.id, name));
      notify(
        t(
          `${name} is open in its own copy`,
          `${name} открыта в отдельной копии`,
        ),
      );
    });
  return (
    <div className="gx-branches" aria-busy={busy}>
      <Finder
        value={query}
        label={t("Find or create a branch", "Найти или создать ветку")}
        onChange={setQuery}
        onEnter={() => {
          if (found[0] && !found[0].current && !found[0].worktree)
            void go(found[0].name, false);
          else if (fresh && !found.length) void go(name, true);
        }}
      />
      <div className="gx-popover-list">
        {error !== null && <p className="gx-popover-empty">{explain(error)}</p>}
        {!data && error === null && <Loading rows={4} shape="nav" />}
        {found.map((item) => {
          const copyOf = item.worktree
            ? projects.find(
                (known) =>
                  known.host === project.host &&
                  same(known.path, item.worktree ?? ""),
              )
            : undefined;
          return (
            <Row
              key={item.name}
              icon={item.worktree ? "copy" : "branch"}
              label={item.name}
              hint={
                item.current && changed
                  ? t(
                      `Uncommitted files: ${changed}`,
                      `Незакоммиченных файлов: ${changed}`,
                    )
                  : item.worktree
                    ? t("Open in a separate copy", "Открыта в отдельной копии")
                    : undefined
              }
              checked={item.current}
              disabled={busy || (item.worktree !== null && !copyOf)}
              onSelect={() => {
                if (item.current) close();
                else if (copyOf) {
                  close();
                  onProject(copyOf);
                } else void go(item.name, false);
              }}
            />
          );
        })}
        {fresh && (
          <>
            {found.length > 0 && <hr />}
            <Row
              icon="plus"
              label={t(`Create ${name}`, `Создать ${name}`)}
              hint={t("In this folder", "В этой папке")}
              disabled={busy}
              onSelect={() => void go(name, true)}
            />
            <Row
              icon="copy"
              label={t(
                `Create ${name} in a separate copy`,
                `Создать ${name} в отдельной копии`,
              )}
              hint={t(
                "Your folder stays as it is",
                "Ваша папка останется как есть",
              )}
              disabled={busy}
              onSelect={() => void copy()}
            />
          </>
        )}
        {!query && current && (
          <>
            <hr />
            <Row
              icon="copy"
              label={t("Copy the branch name", "Скопировать имя ветки")}
              onSelect={() => {
                close();
                navigator.clipboard.writeText(current).then(
                  () => notify(t("Name copied", "Имя скопировано")),
                  (reason: unknown) =>
                    notify(explain(reason), { tone: "error" }),
                );
              }}
            />
            {!project.host && (
              <Row
                icon="terminal"
                label={t("Open in terminal", "Открыть в терминале")}
                onSelect={() => {
                  close();
                  signal("terminal");
                }}
              />
            )}
          </>
        )}
        {!fresh && data && (
          <p className="gx-popover-empty">
            {t(
              "Type a new name to create a branch or a separate copy.",
              "Введите новое имя, чтобы создать ветку или отдельную копию.",
            )}
          </p>
        )}
      </div>
    </div>
  );
}

export function CodeBar({
  projects,
  project,
  parts,
  status,
  chat,
  chatKey,
  onSelect,
  onOpen,
  onForget,
  onParts,
  onCreate,
  onProject,
  onTrust,
  onSwitched,
}: {
  projects: readonly CodeProject[];
  project: CodeProject | null;
  parts: readonly CodeProject[];
  status: CodeStatus | null;
  chat?: ChatWork;
  chatKey: string | null;
  onSelect: (id: string | null) => void;
  onOpen: () => void;
  onForget: (project: CodeProject) => void;
  onParts: (parts: readonly CodeProject[]) => void;
  onCreate: (folders: readonly CodeProject[]) => void;
  onProject: (project: CodeProject) => void;
  onTrust: () => void;
  onSwitched: () => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const [server, setServer] = useState<Readonly<{
    host: string | null;
    part?: boolean;
  }> | null>(null);
  const [creating, setCreating] = useState(false);
  const join = (next: CodeProject) => {
    if (project && next.id !== project.id && next.host === project.host)
      onParts([...parts.filter((part) => part.id !== next.id), next]);
  };
  async function add() {
    if (!project) return;
    if (project.host) return setServer({ host: project.host, part: true });
    try {
      const next = await codeApi.open();
      if (next) join(next);
    } catch (error) {
      notify(explain(error), { tone: "error" });
    }
  }
  const host = project?.host ?? null;
  const actions = {
    open: () => (host ? setServer({ host }) : onOpen()),
    add: () => void add(),
    parts: onParts,
    forget: onForget,
    project: onProject,
    switched: onSwitched,
  };
  const act = useRef(actions);
  useEffect(() => {
    act.current = actions;
  });
  useEffect(() => {
    if (chatKey) setWork({ chatKey, project, parts, projects, status, act });
  }, [chatKey, parts, project, projects, status]);
  useEffect(() => (chatKey ? () => setWork(null) : undefined), [chatKey]);
  const changed = status?.changes.length ?? 0;
  const chosen = [
    chat?.space?.name,
    project && `${project.name}${parts.length ? ` +${parts.length}` : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      className="gx-strip"
      role="group"
      aria-label={t("Where to work", "Где работать")}
    >
      {chat ? (
        <Popover
          className="gx-pill"
          popupClassName="gx-place-menu"
          label={t(
            `Project or folder: ${chosen || "not chosen"}`,
            `Проект или папка: ${chosen || "не выбраны"}`,
          )}
          title={project?.path}
          trigger={
            <Pill
              icon={project?.host ? "server" : "folder"}
              text={chosen || t("Project or folder", "Проект или папка")}
            />
          }
        >
          {(close) => (
            <ChatPlaces
              work={chat}
              projects={projects}
              project={project}
              parts={parts}
              close={close}
              onSelect={onSelect}
              onOpen={onOpen}
              onServer={() => setServer({ host })}
              onAdd={() => void add()}
              onParts={onParts}
              onForget={onForget}
            />
          )}
        </Popover>
      ) : (
        <>
          <Popover
            className="gx-pill"
            popupClassName="gx-place-menu"
            label={t(
              `Place: ${host ?? "this computer"}`,
              `Место: ${host ?? "этот компьютер"}`,
            )}
            trigger={
              <Pill
                icon={host ? "server" : "computer"}
                text={host ?? t("This computer", "Этот компьютер")}
              />
            }
          >
            {(close) => (
              <Places
                host={host}
                close={close}
                onLocal={() =>
                  host &&
                  onSelect(projects.find((item) => !item.host)?.id ?? null)
                }
                onServer={(next) => setServer({ host: next })}
              />
            )}
          </Popover>
          <Popover
            className="gx-pill"
            popupClassName="gx-place-menu"
            label={
              project
                ? t(`Folder: ${project.name}`, `Папка: ${project.name}`)
                : `${t("No folder", "Без папки")}. ${t("Choose a folder", "Выбрать папку")}`
            }
            title={project?.path}
            trigger={
              <Pill
                icon={project ? "folder" : "noFolder"}
                text={
                  project
                    ? `${project.name}${parts.length ? ` +${parts.length}` : ""}`
                    : t("No folder", "Без папки")
                }
              />
            }
          >
            {(close) => (
              <Folders
                projects={projects}
                project={project}
                parts={parts}
                close={close}
                onSelect={onSelect}
                onOpen={actions.open}
                onAdd={() => void add()}
                onCreate={() => setCreating(true)}
                onParts={onParts}
                onForget={onForget}
              />
            )}
          </Popover>
        </>
      )}
      {project && !project.trusted && (
        <button type="button" className="gx-pill is-ask" onClick={onTrust}>
          <Icon name="shield" />
          <span>{t("Trust this folder", "Доверять папке")}</span>
        </button>
      )}
      {project?.trusted && status?.git && (
        <Popover
          className="gx-pill"
          popupClassName="gx-place-menu"
          label={t(
            `Branch: ${status.branch ?? "detached"}`,
            `Ветка: ${status.branch ?? "вне ветки"}`,
          )}
          trigger={
            <>
              <Icon name="branch" />
              <span key={status.branch}>
                {status.branch ?? t("Detached", "Вне ветки")}
              </span>
              {changed > 0 && (
                <b
                  title={t(
                    `Uncommitted files: ${changed}`,
                    `Незакоммиченных файлов: ${changed}`,
                  )}
                >
                  {changed}
                </b>
              )}
              <Icon name="down" />
            </>
          }
        >
          {(close) => (
            <Branches
              project={project}
              projects={projects}
              changed={changed}
              current={status.branch}
              close={close}
              onSwitched={onSwitched}
              onProject={onProject}
            />
          )}
        </Popover>
      )}
      {server && (
        <ServerFolder
          initial={server.host}
          onProject={server.part ? join : onProject}
          onClose={() => setServer(null)}
        />
      )}
      {creating && (
        <NewProject onCreate={onCreate} onClose={() => setCreating(false)} />
      )}
    </div>
  );
}

export function AccessPicker({
  mode,
  folder,
  onChange,
}: {
  mode: AgentMode;
  folder: boolean;
  onChange: (mode: AgentMode) => void;
}): ReactNode {
  const { t } = usePreferences();
  const modes: readonly (readonly [AgentMode, IconName, string, string])[] = [
    [
      "ask",
      "shield",
      t("Always ask", "Спрашивать всегда"),
      t("You confirm every step", "Каждый шаг подтверждаете вы"),
    ],
    [
      "edits",
      "pencil",
      t("Edit without asking", "Правки без вопросов"),
      t(
        "Files change at once, commands wait for you",
        "Файлы меняются сразу, команды ждут вас",
      ),
    ],
    [
      "full",
      "bolt",
      t("Full access", "Полный доступ"),
      t(
        "Files and commands without confirmation",
        "Файлы и команды без подтверждений",
      ),
    ],
  ];
  const [, icon, name] = modes.find(([id]) => id === mode) ?? modes[0];
  return (
    <Popover
      className={`gx-picker gx-access is-${mode}`}
      popupClassName="gx-place-menu"
      label={t(`Agent permissions: ${name}`, `Права агента: ${name}`)}
      trigger={
        <>
          <Icon name={icon} />
          <span key={mode}>{name}</span>
          <Icon name="down" />
        </>
      }
    >
      {(close) => (
        <>
          {!folder && (
            <p className="gx-popover-note">
              {t(
                "Permissions belong to a folder. Pick a mode, then choose the folder.",
                "Права действуют на папку. Выберите режим, затем папку.",
              )}
            </p>
          )}
          {modes.map(([id, glyph, label, hint]) => (
            <Row
              key={id}
              icon={glyph}
              label={label}
              hint={hint}
              checked={id === mode}
              onSelect={() => {
                close();
                if (id !== mode) onChange(id);
              }}
            />
          ))}
        </>
      )}
    </Popover>
  );
}
