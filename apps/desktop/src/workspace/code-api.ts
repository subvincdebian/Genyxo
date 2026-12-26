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
export type CodeDocument = Readonly<{ content: string; digest: string }>;
export type CodeRun = Readonly<{
  exitCode: number | null;
  output: string;
  truncated: boolean;
  timedOut: boolean;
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

const one = (value: unknown): CodeProject => {
  const found = isRow(value) ? project(value) : null;
  if (!found) throw new CodeFailure("failed");
  return found;
};

export const codeApi = {
  projects: async () => rows(await command("projects"), project),
  open: async () => {
    const value = await command("open");
    return isRow(value) ? project(value) : null;
  },
  forget: (id: string) => command("forget", { project: id }),
  reveal: (id: string) => command("reveal", { project: id }),
  trust: async (id: string, russian: boolean) =>
    (await command("trust", { project: id, russian })) === true,
  mode: async (id: string, mode: AgentMode, russian: boolean) =>
    (await command("mode", { project: id, mode, russian })) === true,
  branches: async (id: string) =>
    rows(await command("branches", { project: id }), (row): CodeBranch | null => {
      const name = maybe(row.name);
      return name
        ? {
            name,
            current: row.current === true,
            worktree: maybe(row.worktree),
          }
        : null;
    }),
  switchBranch: (id: string, branch: string, create: boolean) =>
    command("switch", { project: id, branch, create }),
  worktree: async (id: string, branch: string) =>
    one(await command("worktree", { project: id, branch })),
  files: async (id: string) => strings(await command("files", { project: id })),
  hosts: async () => strings(await command("hosts")),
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
    const value = await command("run", { project: id, run, command: line });
    const row = isRow(value) ? value : {};
    return {
      exitCode: typeof row.exitCode === "number" ? row.exitCode : null,
      output: text(row.output),
      truncated: row.truncated === true,
      timedOut: row.timedOut === true,
    };
  },
  cancel: (run: string) => command("cancel", { run }),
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
