import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import type { AgentMode } from "./code-agent.ts";
import { identity, isRow, maybe, rows, strings, text } from "./values.ts";

export const codeErrors = [
  "denied",
  "missing",
  "binary",
  "large",
  "changed",
  "untrusted",
  "refused",
  "filters",
  "elevated",
  "invalid",
  "limit",
  "dirty",
  "busy",
  "exists",
  "remote",
  "unreachable",
  "host-key",
  "auth",
  "config",
  "tasks",
  "secret",
  "many",
  "commit",
  "no-site",
  "no-base",
  "base",
  "empty",
  "push",
  "push-auth",
  "push-behind",
  "failed",
] as const;
export type CodeError = (typeof codeErrors)[number];
export class CodeFailure extends Error {
  readonly code: CodeError;
  constructor(code: CodeError) {
    super(code);
    this.code = code;
  }
}

export type CodeProject = Readonly<{
  id: string;
  name: string;
  path: string;
  trusted: boolean;
  mode: AgentMode;
  host: string | null;
}>;
export type CodeHost = Readonly<{ name: string; address: string | null }>;
export type CodeHosts = Readonly<{
  file: string | null;
  hosts: readonly CodeHost[];
}>;
export type CodeBranch = Readonly<{
  name: string;
  current: boolean;
  worktree: string | null;
}>;
export type CodeStatus = Readonly<{
  git: boolean;
  branch: string | null;
  changes: readonly Readonly<{ path: string; status: string }>[];
}>;
export type CodeEntry = Readonly<{
  name: string;
  path: string;
  directory: boolean;
}>;
export type FoundDocument = Readonly<{
  path: string;
  size: number;
  changed: number;
}>;
export type CodeDocument = Readonly<{ content: string; digest: string }>;
export type CodeRun = Readonly<{
  exitCode: number | null;
  output: string;
  truncated: boolean;
  timedOut: boolean;
}>;

export type CodeTask = Readonly<{
  id: number;
  project: string;
  title: string;
  command: string;
  startedAt: number;
  finishedAt: number | null;
  exitCode: number | null;
  stopped: boolean;
}>;
export type ReviewFile = Readonly<{
  path: string;
  status: string;
  added: number | null;
  removed: number | null;
}>;
export type CodeReview = Readonly<{
  git: boolean;
  branch: string | null;
  base: string | null;
  site: string | null;
  added: number;
  removed: number;
  files: readonly ReviewFile[];
  commits: readonly string[];
}>;
export type CodePull = Readonly<{
  number: number;
  title: string;
  url: string;
  state: "draft" | "open" | "closed" | "merged";
}>;
export type PullWay = "open" | "draft" | "manual";
export type PullRequest = Readonly<{
  branch: string;
  title: string;
  body: string;
  commit: boolean;
  way: PullWay;
}>;

async function command(name: string, input: Record<string, unknown> = {}) {
  if (!isTauri()) throw new CodeFailure("failed");
  try {
    return await invoke<unknown>(`desktop_code_${name}`, input);
  } catch (error) {
    throw new CodeFailure(
      codeErrors.find((code) => code === error) ?? "failed",
    );
  }
}

const project = (row: Record<string, unknown>): CodeProject | null => {
  const id = maybe(row.id);
  return id
    ? {
        id,
        name: text(row.name),
        path: text(row.path),
        trusted: row.trusted === true,
        mode: row.mode === "edits" || row.mode === "full" ? row.mode : "ask",
        host: maybe(row.host),
      }
    : null;
};

const amount = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;

const task = (row: Record<string, unknown>): CodeTask | null => {
  const id = identity(row.id);
  return id
    ? {
        id,
        project: text(row.project),
        title: text(row.title) || text(row.command),
        command: text(row.command),
        startedAt: amount(row.startedAt) ?? 0,
        finishedAt: amount(row.finishedAt),
        exitCode: typeof row.exitCode === "number" ? row.exitCode : null,
        stopped: row.stopped === true,
      }
    : null;
};

const copy = (row: Record<string, unknown>) => {
  const name = maybe(row.name);
  return name
    ? {
        name,
        path: text(row.path),
        source: text(row.source),
        branch: maybe(row.branch),
        bytes: amount(row.bytes) ?? 0,
        changed: amount(row.changed) ?? 0,
        edits: amount(row.edits),
      }
    : null;
};
export type CodeCopy = NonNullable<ReturnType<typeof copy>>;

const one = (value: unknown): CodeProject => {
  const found = isRow(value) ? project(value) : null;
  if (!found) throw new CodeFailure("failed");
  return found;
};

const hosts = (value: unknown): CodeHosts => {
  const row = isRow(value) ? value : {};
  return {
    file: maybe(row.file),
    hosts: rows(row.hosts, (item) => {
      const name = maybe(item.name);
      return name ? { name, address: maybe(item.address) } : null;
    }),
  };
};

const russian = () =>
  typeof document !== "undefined" && document.documentElement.lang === "ru";

export const codeApi = {
  projects: async () => rows(await command("projects"), project),
  open: async () => {
    const value = await command("open");
    return isRow(value) ? project(value) : null;
  },
  forget: (id: string) => command("forget", { project: id }),
  reveal: (id: string, path?: string) =>
    command("reveal", { project: id, path }),
  trust: async (id: string, russian: boolean) =>
    (await command("trust", { project: id, russian })) === true,
  permit: (id: string) =>
    command("permit", { project: id, russian: russian() }),
  mode: async (id: string, mode: AgentMode, russian: boolean) =>
    (await command("mode", { project: id, mode, russian })) === true,
  branches: async (id: string) =>
    rows(
      await command("branches", { project: id }),
      (row): CodeBranch | null => {
        const name = maybe(row.name);
        return name
          ? {
              name,
              current: row.current === true,
              worktree: maybe(row.worktree),
            }
          : null;
      },
    ),
  switchBranch: (id: string, branch: string, create: boolean) =>
    command("switch", { project: id, branch, create }),
  worktrees: async () => rows(await command("worktrees"), copy),
  removeWorktree: (name: string) => command("worktree_remove", { name }),
  move: (order: readonly string[]) => command("move", { order }),
  worktree: async (id: string, branch: string) =>
    one(await command("worktree", { project: id, branch })),
  files: async (id: string) => strings(await command("files", { project: id })),
  hosts: async () => hosts(await command("hosts")),
  sshConfig: async (usual: boolean) =>
    hosts(await command("ssh_config", { usual })),
  site: async (id: string, open: boolean) =>
    maybe(await command("site", { project: id, open })),
  folders: async (host: string, path: string) => {
    const value = await command("folders", { host, path });
    const row = isRow(value) ? value : {};
    return { path: text(row.path), folders: strings(row.folders) };
  },
  connect: async (host: string, path: string) =>
    one(await command("connect", { host, path })),
  status: async (id: string): Promise<CodeStatus> => {
    const value = await command("status", { project: id });
    const row = isRow(value) ? value : {};
    return {
      git: row.git === true,
      branch: maybe(row.branch),
      changes: rows(row.changes, (change) => ({
        path: text(change.path),
        status: text(change.status),
      })),
    };
  },
  diff: async (id: string, path: string) =>
    text(await command("diff", { project: id, path })),
  list: async (id: string, path: string) =>
    rows(await command("list", { project: id, path }), (row) => ({
      name: text(row.name),
      path: text(row.path),
      directory: row.directory === true,
    })),
  read: async (id: string, path: string): Promise<CodeDocument> => {
    const value = await command("read", { project: id, path });
    if (!isRow(value)) throw new CodeFailure("failed");
    return { content: text(value.content), digest: text(value.digest) };
  },
  documents: async (
    id: string,
    since: number,
  ): Promise<readonly FoundDocument[]> =>
    rows(
      await command("documents", { project: id, since: Math.floor(since) }),
      (row) => ({
        path: text(row.path),
        size: amount(row.size) ?? 0,
        changed: amount(row.changed) ?? 0,
      }),
    ),
  document: async (id: string, path: string) =>
    text(await command("document", { project: id, path })),
  search: async (id: string, query: string) =>
    rows(await command("search", { project: id, query }), (row) => ({
      path: text(row.path),
      line: identity(row.line) ?? 0,
      text: text(row.text),
    })),
  write: async (
    id: string,
    path: string,
    content: string,
    expected: string | null,
  ) => text(await command("write", { project: id, path, content, expected })),
  remove: (id: string, path: string, expected: string) =>
    command("remove", { project: id, path, expected }),
  run: async (id: string, run: string, line: string): Promise<CodeRun> => {
    const value = await command("run", {
      project: id,
      run,
      command: line,
      russian: russian(),
    });
    const row = isRow(value) ? value : {};
    return {
      exitCode: typeof row.exitCode === "number" ? row.exitCode : null,
      output: text(row.output),
      truncated: row.truncated === true,
      timedOut: row.timedOut === true,
    };
  },
  cancel: (run: string) => command("cancel", { run }),
  taskStart: async (id: string, line: string, title: string) => {
    const value = await command("task_start", {
      project: id,
      command: line,
      title,
      russian: russian(),
    });
    const found = isRow(value) ? task(value) : null;
    if (!found) throw new CodeFailure("failed");
    return found;
  },
  tasks: async () => rows(await command("tasks"), task),
  taskOutput: async (id: string, number: number) =>
    text(await command("task_output", { project: id, task: number })),
  taskStop: (id: string, number: number) =>
    command("task_stop", { project: id, task: number }),
  tasksClear: () => command("tasks_clear"),
  review: async (id: string): Promise<CodeReview> => {
    const value = await command("review", { project: id });
    const row = isRow(value) ? value : {};
    return {
      git: row.git === true,
      branch: maybe(row.branch),
      base: maybe(row.base),
      site: maybe(row.site),
      added: amount(row.added) ?? 0,
      removed: amount(row.removed) ?? 0,
      files: rows(row.files, (file) => ({
        path: text(file.path),
        status: text(file.status),
        added: amount(file.added),
        removed: amount(file.removed),
      })),
      commits: strings(row.commits),
    };
  },
  pull: async (id: string): Promise<CodePull | null> => {
    const row = await command("pull", { project: id });
    const number = isRow(row) ? identity(row.number) : null;
    if (!isRow(row) || !number) return null;
    const state = text(row.state);
    return {
      number,
      title: text(row.title),
      url: text(row.url),
      state:
        state === "MERGED"
          ? "merged"
          : state === "CLOSED"
            ? "closed"
            : row.isDraft === true
              ? "draft"
              : "open",
    };
  },
  createPull: async (id: string, request: PullRequest) => {
    const value = await command("pull_create", { project: id, request });
    const row = isRow(value) ? value : {};
    return { url: text(row.url), created: row.created === true };
  },
  terminalOpen: async (
    input: Readonly<{
      project: string;
      columns: number;
      rows: number;
      russian: boolean;
    }>,
    receive: (message: Uint8Array | number) => void,
  ) =>
    text(
      await command("terminal_open", {
        ...input,
        output: new Channel<unknown>((message) => {
          if (typeof message === "number") receive(message);
          else if (message instanceof ArrayBuffer)
            receive(new Uint8Array(message));
        }),
      }),
    ),
  terminalWrite: (id: string, data: string) =>
    command("terminal_write", { terminal: id, data }),
  terminalResize: (id: string, columns: number, rows: number) =>
    command("terminal_resize", { terminal: id, columns, rows }),
  terminalAck: (id: string, size: number) =>
    command("terminal_ack", { terminal: id, size }),
  terminalBusy: async (id: string | null) =>
    (await command("terminal_busy", { terminal: id })) === true,
  terminalClose: (id: string | null) =>
    command("terminal_close", { terminal: id }),
};
export type CodeApi = typeof codeApi;
