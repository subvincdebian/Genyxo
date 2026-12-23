import {
  chatTitle,
  count,
  identity,
  isRow,
  maybe,
  rows,
  strings,
  text,
  type Row,
} from "./values.ts";

export type AccountState =
  | "loading"
  | "unavailable"
  | "offline"
  | "signed-out"
  | "awaiting-browser"
  | "signed-in";
export type AccountNotice = "declined" | "expired" | "failed";
const accountNotices: readonly AccountNotice[] = [
  "declined",
  "expired",
  "failed",
];
export type Account = Readonly<{
  state: AccountState;
  canSignIn: boolean;
  workspace: boolean;
  verificationCode: string | null;
  notice: AccountNotice | null;
}>;
const accountStates: readonly string[] = [
  "unavailable",
  "offline",
  "signed-out",
  "awaiting-browser",
  "signed-in",
];
export const loadingAccount: Account = {
  state: "loading",
  canSignIn: false,
  workspace: false,
  verificationCode: null,
  notice: null,
};
export function readAccount(value: unknown): Account {
  if (!isRow(value) || !accountStates.includes(text(value.state)))
    return { ...loadingAccount, state: "unavailable" };
  const code = text(value.verificationCode);
  return {
    state: value.state as AccountState,
    canSignIn: value.canSignIn === true,
    workspace: value.workspace === true,
    verificationCode: /^\d{8}$/.test(code) ? code : null,
    notice: accountNotices.find((notice) => notice === value.notice) ?? null,
  };
}

export type Model = Readonly<{ id: string; label: string; creditCost: number }>;
export type Models = Readonly<{ auto: string; items: readonly Model[] }>;
export function readModels(value: unknown): Models {
  const source = isRow(value) ? value : {};
  return {
    auto: text(source.auto, "auto"),
    items: rows(source.items, (row) => {
      const id = text(row.id);
      return id
        ? { id, label: text(row.label, id), creditCost: count(row.creditCost) }
        : null;
    }),
  };
}

export type Conversation = Readonly<{
  id: number;
  title: string;
  projectId: number | null;
  pinned: boolean;
  archived: boolean;
  lastActivityAt: string;
  snippet: string | null;
}>;
export function readConversation(row: Row): Conversation | null {
  const id = identity(row.id);
  return id === null
    ? null
    : {
        id,
        title: chatTitle(row.title),
        projectId: identity(row.projectId),
        pinned: maybe(row.pinnedAt) !== null,
        archived: maybe(row.archivedAt) !== null,
        lastActivityAt: text(row.lastActivityAt),
        snippet: maybe(row.snippet),
      };
}

export type StoredFile = Readonly<{ name: string; mimeType: string }>;
export type StoredMessage = Readonly<{
  id: number;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  createdAt: string;
  files: readonly StoredFile[];
}>;
export function readMessage(row: Row): StoredMessage | null {
  const id = identity(row.id);
  return id === null
    ? null
    : {
        id,
        role: row.sender === "user" ? "user" : "assistant",
        content: text(row.content),
        model: maybe(row.model),
        createdAt: text(row.createdAt),
        files: rows(row.files, (file) => ({
          name: text(file.name),
          mimeType: text(file.mimeType),
        })),
      };
}

export type Project = Readonly<{
  id: number;
  name: string;
  instructions: string;
  files: readonly string[];
  updatedAt: string;
}>;
export function readProject(row: Row): Project | null {
  const id = identity(row.id);
  return id === null
    ? null
    : {
        id,
        name: text(row.name),
        instructions: text(row.instructions),
        files: rows(row.files, (file) => maybe(file.name)),
        updatedAt: text(row.updatedAt),
      };
}

export type LibraryItem = Readonly<{
  id: number;
  name: string;
  type: string;
  url: string | null;
  favorite: boolean;
  createdAt: string;
  content: string | null;
}>;
export function readLibraryItem(row: Row): LibraryItem | null {
  const id = identity(row.id);
  return id === null
    ? null
    : {
        id,
        name: text(row.name),
        type: text(row.type),
        url: maybe(row.url),
        favorite: row.isFavorite === true,
        createdAt: text(row.createdAt),
        content: maybe(row.content),
      };
}

export const repeats = [
  "once",
  "daily",
  "weekdays",
  "weekly",
  "monthly",
] as const;
export type Repeat = (typeof repeats)[number];
export type Task = Readonly<{
  id: number;
  title: string;
  prompt: string;
  repeat: Repeat;
  time: string;
  date: string;
  timezone: string;
  status: "active" | "paused" | "completed";
  conversationId: number | null;
  nextRunAt: string | null;
  lastError: string | null;
  running: boolean;
}>;
export function readTask(row: Row): Task | null {
  const id = identity(row.id);
  const schedule = isRow(row.schedule) ? row.schedule : {};
  if (id === null) return null;
  const status = text(row.status);
  return {
    id,
    title: text(row.title),
    prompt: text(row.prompt),
    repeat: repeats.find((item) => item === schedule.repeat) ?? "once",
    time: text(schedule.time, "09:00"),
    date: text(schedule.date),
    timezone: text(row.timezone),
    status:
      status === "paused" || status === "completed" ? status : "active",
    conversationId: identity(row.conversationId),
    nextRunAt: maybe(row.nextRunAt),
    lastError: maybe(row.lastError),
    running: row.running === true,
  };
}

export type Plugin = Readonly<{
  id: string;
  name: string;
  description: string;
  about: string;
  categories: readonly string[];
  capabilities: readonly string[];
  permissions: readonly string[];
  tint: string;
  open: boolean;
  configured: boolean;
  connected: boolean;
  needsAttention: boolean;
  account: string | null;
}>;
export type Plugins = Readonly<{
  categories: readonly Readonly<{ id: string; name: string }>[];
  items: readonly Plugin[];
}>;
export function readPlugins(value: unknown): Plugins {
  const source = isRow(value) ? value : {};
  return {
    categories: rows(source.categories, (row) => ({
      id: text(row.id),
      name: text(row.name),
    })),
    items: rows(source.plugins, (row) => {
      const id = maybe(row.id);
      const auth = isRow(row.auth) ? row.auth : {};
      const connection = isRow(row.connection) ? row.connection : null;
      return id === null
        ? null
        : {
            id,
            name: text(row.name, id),
            description: text(row.description),
            about: text(row.about),
            categories: strings(row.categories),
            capabilities: strings(row.capabilities),
            permissions: strings(row.permissions),
            tint: /^#[\da-f]{6}$/i.test(text(row.tint)) ? text(row.tint) : "",
            open: auth.type === "none" || auth.open === true,
            configured: row.configured === true,
            connected: connection !== null,
            needsAttention:
              connection !== null &&
              !["connected", "active"].includes(text(row.status)),
            account: connection ? maybe(connection.account) : null,
          };
    }),
  };
}

export const answerLanguages = ["auto", "en", "uk", "es", "de", "fr"] as const;
export type Preferences = Readonly<{
  customInstructions: string;
  responseLanguage: string;
  memory: boolean;
  timezone: string;
}>;
export function readServerPreferences(value: unknown): Preferences {
  const row = isRow(value) ? value : {};
  return {
    customInstructions: text(row.customInstructions),
    responseLanguage: text(row.responseLanguage, "auto"),
    memory: row.memory !== false,
    timezone: text(row.timezone, "UTC"),
  };
}

export type Memory = Readonly<{ id: number; content: string }>;
export function readMemory(row: Row): Memory | null {
  const id = identity(row.id);
  return id === null ? null : { id, content: text(row.content) };
}

export const failureCodes = [
  "offline",
  "signed-out",
  "credits",
  "forbidden",
  "missing",
  "conflict",
  "too-large",
  "busy",
  "invalid",
  "interrupted",
  "server",
] as const;
export type FailureCode = (typeof failureCodes)[number];
export class Failure extends Error {
  readonly code: FailureCode;
  readonly detail: string | null;
  constructor(code: FailureCode, detail: string | null = null) {
    super(detail ?? code);
    this.code = code;
    this.detail = detail;
  }
}
export const canRetry = (failure: Failure): boolean =>
  failure.code === "offline" ||
  failure.code === "busy" ||
  failure.code === "server";
export function readFailure(value: unknown): Failure {
  if (value instanceof Failure) return value;
  const row = isRow(value) ? value : {};
  return new Failure(
    failureCodes.find((code) => code === row.code) ?? "server",
    maybe(row.message),
  );
}
