import { useCallback, useState, type ReactNode } from "react";
import { includesText } from "./catalog-filters";
import type { AgentMode } from "./code-agent";
import {
  codeApi,
  CodeFailure,
  type CodeProject,
  type CodeStatus,
} from "./code-api";
import { pinFolder, usePinnedFolders } from "./local-marks";
import { usePreferences } from "./preferences-context";
import {
  Button,
  CopyButton,
  Dialog,
  Icon,
  IconButton,
  Loading,
  Popover,
  useFeedback,
  type IconName,
} from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";

function Row({
  icon,
  label,
  hint,
  note,
  checked,
  disabled,
  onSelect,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  note?: string;
  checked?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      data-item
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      className="gx-item"
      disabled={disabled}
      title={hint}
      onClick={onSelect}
    >
      <Icon name={icon} />
      <span className="gx-item-label">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {note && <small className="gx-tag">{note}</small>}
      {checked && <Icon name="check" />}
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
  const hosts = [...new Set([...(host ? [host] : []), ...(data ?? [])])];
  const found = hosts.filter((item) => includesText(query, item));
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  return (
    <div className="gx-popover-list">
      <Row
        icon="computer"
        label={t("This computer", "Этот компьютер")}
        checked={host === null}
        onSelect={pick(onLocal)}
      />
      <Row
        icon="cloud"
        label={t("Cloud", "Облако")}
        note={t("In development", "В разработке")}
        disabled
        onSelect={() => {}}
      />
      <hr />
      {hosts.length > 5 && (
        <Finder
          value={query}
          label={t("Find a server", "Найти сервер")}
          onChange={setQuery}
          onEnter={() => found[0] && pick(() => onServer(found[0]))()}
        />
      )}
      {found.map((item) => (
        <Row
          key={item}
          icon="server"
          label={item}
          checked={item === host}
          onSelect={pick(() => onServer(item))}
        />
      ))}
      <Row
        icon="plus"
        label={t("Connect a server…", "Подключить сервер…")}
        hint={t(
          "Over SSH, with your own keys",
          "По SSH, с вашими ключами",
        )}
        onSelect={pick(() => onServer(null))}
      />
    </div>
  );
}

function Folders({
  projects,
  project,
  close,
  onSelect,
  onOpen,
  onForget,
}: {
  projects: readonly CodeProject[];
  project: CodeProject | null;
  close: () => void;
  onSelect: (id: string | null) => void;
  onOpen: () => void;
  onForget: (project: CodeProject) => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const pinned = usePinnedFolders();
  const [query, setQuery] = useState("");
  const host = project?.host ?? null;
  const here = projects.filter((item) => item.host === host);
  const found = here.filter((item) => includesText(query, item.name, item.path));
  const shown = [
    ...found.filter((item) => pinned.includes(item.id)),
    ...found.filter((item) => !pinned.includes(item.id)),
  ];
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  return (
    <>
      {here.length > 5 && (
        <Finder
          value={query}
          label={t("Find a folder", "Найти папку")}
          onChange={setQuery}
          onEnter={() => shown[0] && pick(() => onSelect(shown[0].id))()}
        />
      )}
      <div className="gx-popover-list">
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
          icon="plus"
          label={
            host
              ? t("Another folder on the server…", "Другая папка на сервере…")
              : t("Open or create a folder…", "Открыть или создать папку…")
          }
          onSelect={pick(onOpen)}
        />
        <Row
          icon="noFolder"
          label={t("Work without a folder", "Работать без папки")}
          checked={project === null}
          onSelect={pick(() => onSelect(null))}
        />
        {project && (
          <>
            <hr />
            {!project.host && (
              <Row
                icon="external"
                label={t("Show in Explorer", "Показать в Проводнике")}
                onSelect={pick(
                  () =>
                    void codeApi
                      .reveal(project.id)
                      .catch((error: unknown) =>
                        notify(explain(error), { tone: "error" }),
                      ),
                )}
              />
            )}
            <Row
              icon="close"
              label={t(
                `Remove ${project.name} from the list`,
                `Убрать ${project.name} из списка`,
              )}
              onSelect={pick(() => onForget(project))}
            />
          </>
        )}
      </div>
    </>
  );
}

const same = (left: string, right: string) =>
  left.replaceAll("\\", "/").toLowerCase() ===
  right.replaceAll("\\", "/").toLowerCase();

function Branches({
  project,
  projects,
  changed,
  close,
  onSwitched,
  onProject,
}: {
  project: CodeProject;
  projects: readonly CodeProject[];
  changed: number;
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
  const name = query.trim().replace(/\s+/g, "-");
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
        {error !== null && (
          <p className="gx-popover-empty">{explain(error)}</p>
        )}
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

function ServerFolder({
  initial,
  onProject,
  onClose,
}: {
  initial: string | null;
  onProject: (project: CodeProject) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const [host, setHost] = useState(initial);
  const [address, setAddress] = useState(initial ?? "");
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async () => (host ? codeApi.folders(host, path) : null),
    [host, path],
  );
  const { data, error, loading, reload } = useRemote(load);
  const at = data?.path ?? "";
  const failure = error instanceof CodeFailure ? error.code : null;
  async function connect(close: () => void) {
    if (!host || !at) return;
    setBusy(true);
    try {
      onProject(await codeApi.connect(host, at));
      close();
    } catch (reason) {
      notify(explain(reason), { tone: "error" });
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={
        host
          ? t(`Folder on ${host}`, `Папка на ${host}`)
          : t("Connect a server", "Подключить сервер")
      }
      className="is-server"
      onClose={onClose}
    >
      {(close) =>
        host === null ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (address.trim()) setHost(address.trim());
            }}
          >
            <input
              className="gx-input"
              data-autofocus
              value={address}
              placeholder="user@server.com"
              maxLength={200}
              spellCheck={false}
              aria-label={t("Server address", "Адрес сервера")}
              onChange={(event) => setAddress(event.target.value)}
            />
            <p className="gx-field-note">
              {t(
                "A Linux server you already open with ssh. Genyxo uses your keys and never asks for a password.",
                "Linux-сервер, к которому вы уже подключаетесь через ssh. Genyxo использует ваши ключи и не спрашивает пароль.",
              )}
            </p>
            <footer className="gx-dialog-actions">
              <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
              <Button tone="primary" type="submit" disabled={!address.trim()}>
                {t("Connect", "Подключить")}
              </Button>
            </footer>
          </form>
        ) : (
          <>
            {error !== null ? (
              <div className="gx-error" role="alert">
                <p>{explain(error)}</p>
                {(failure === "host-key" || failure === "auth") && (
                  <p className="gx-shell-line">
                    <code>ssh {host}</code>
                    <CopyButton value={() => `ssh ${host}`} />
                  </p>
                )}
                <Button icon="retry" onClick={() => void reload()}>
                  {t("Try again", "Повторить")}
                </Button>
              </div>
            ) : (
              <>
                <p className="gx-server-path">
                  <IconButton
                    icon="back"
                    label={t("Up one level", "На уровень выше")}
                    disabled={loading || at === "/" || !at}
                    onClick={() =>
                      setPath(at.slice(0, at.lastIndexOf("/")) || "/")
                    }
                  />
                  <code>{at || "…"}</code>
                </p>
                <div className="gx-server-list">
                  {loading ? (
                    <Loading rows={6} shape="tree" />
                  ) : (
                    data?.folders.map((name) => (
                      <button
                        key={name}
                        type="button"
                        className="gx-item"
                        onClick={() =>
                          setPath(`${at === "/" ? "" : at}/${name}`)
                        }
                      >
                        <Icon name="folder" />
                        <span className="gx-item-label">{name}</span>
                        <Icon name="right" />
                      </button>
                    ))
                  )}
                  {!loading && data?.folders.length === 0 && (
                    <p className="gx-popover-empty">
                      {t("No folders inside", "Внутри нет папок")}
                    </p>
                  )}
                </div>
              </>
            )}
            <footer className="gx-dialog-actions">
              <Button
                onClick={() => {
                  setHost(null);
                  setPath("");
                }}
              >
                {t("Another server", "Другой сервер")}
              </Button>
              <Button
                tone="primary"
                busy={busy}
                disabled={loading || !at || error !== null}
                onClick={() => void connect(close)}
              >
                {t("Work here", "Работать здесь")}
              </Button>
            </footer>
          </>
        )
      }
    </Dialog>
  );
}

export function CodeBar({
  projects,
  project,
  status,
  onSelect,
  onOpen,
  onForget,
  onProject,
  onTrust,
  onSwitched,
}: {
  projects: readonly CodeProject[];
  project: CodeProject | null;
  status: CodeStatus | null;
  onSelect: (id: string | null) => void;
  onOpen: () => void;
  onForget: (project: CodeProject) => void;
  onProject: (project: CodeProject) => void;
  onTrust: () => void;
  onSwitched: () => void;
}) {
  const { t } = usePreferences();
  const [server, setServer] = useState<Readonly<{ host: string | null }> | null>(
    null,
  );
  const host = project?.host ?? null;
  const changed = status?.changes.length ?? 0;
  return (
    <div
      className="gx-strip"
      role="group"
      aria-label={t("Where to work", "Где работать")}
    >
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
              host && onSelect(projects.find((item) => !item.host)?.id ?? null)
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
            : t("Choose a folder", "Выбрать папку")
        }
        title={project?.path}
        trigger={
          <Pill
            icon={project ? "folder" : "noFolder"}
            text={project?.name ?? t("No folder", "Без папки")}
          />
        }
      >
        {(close) => (
          <Folders
            projects={projects}
            project={project}
            close={close}
            onSelect={onSelect}
            onOpen={() => (host ? setServer({ host }) : onOpen())}
            onForget={onForget}
          />
        )}
      </Popover>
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
          onProject={onProject}
          onClose={() => setServer(null)}
        />
      )}
    </div>
  );
}

export function AccessPicker({
  mode,
  disabled,
  onChange,
}: {
  mode: AgentMode;
  disabled: boolean;
  onChange: (mode: AgentMode) => void;
}): ReactNode {
  const { t } = usePreferences();
  const modes: readonly (readonly [AgentMode, IconName, string, string])[] = [
    [
      "ask",
      "shield",
      t("Always ask", "Спрашивать всегда"),
      t(
        "You confirm every step",
        "Каждый шаг подтверждаете вы",
      ),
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
      label={
        disabled
          ? t(
              "Agent permissions: choose a folder first",
              "Права агента: сначала выберите папку",
            )
          : t(`Agent permissions: ${name}`, `Права агента: ${name}`)
      }
      disabled={disabled}
      trigger={
        <>
          <Icon name={icon} />
          <span key={mode}>{name}</span>
          <Icon name="down" />
        </>
      }
    >
      {(close) =>
        modes.map(([id, glyph, label, hint]) => (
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
        ))
      }
    </Popover>
  );
}
