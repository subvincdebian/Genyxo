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
import type { SidebarLayout } from "./sidebar-layout.ts";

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
  icon: string | null;
  color: string | null;
  pinned: boolean;
  archived: boolean;
  unread: boolean;
  muted: boolean;
  repository: string | null;
  createdAt: string;
  updatedAt: string;
}>;
export type PinKind = "task" | "plugin" | "skill";
export type Pins = Readonly<Record<PinKind, readonly string[]>>;
export function readPins(value: unknown): Pins {
  const row = isRow(value) ? value : {};
  return {
    task: strings(row.task),
    plugin: strings(row.plugin),
    skill: strings(row.skill),
  };
}
export function readProject(row: Row): Project | null {
  const id = identity(row.id);
  return id === null
    ? null
    : {
        id,
        name: text(row.name),
        instructions: text(row.instructions),
        files: rows(row.files, (file) => maybe(file.name)),
        icon: maybe(row.icon),
        color: maybe(row.color),
        pinned: Boolean(row.pinnedAt),
        archived: Boolean(row.archivedAt),
        unread: row.unread === true,
        muted: row.muted === true,
        repository: maybe(row.repository),
        createdAt: text(row.createdAt, text(row.updatedAt)),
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
export const taskNotices = ["all", "errors", "none"] as const;
export type TaskNotify = (typeof taskNotices)[number];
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
  model: string;
  projectId: number | null;
  newChat: boolean;
  notify: TaskNotify;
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
    model: text(row.model),
    projectId: identity(row.projectId),
    newChat: row.newChat === true,
    notify: taskNotices.find((item) => item === row.notify) ?? "all",
  };
}

export type PluginStatus =
  | "connected"
  | "expired"
  | "available"
  | "unconfigured"
  | "unavailable";
const pluginStatuses: readonly PluginStatus[] = [
  "connected",
  "expired",
  "available",
  "unconfigured",
  "unavailable",
];
export type PluginField = Readonly<{
  key: string;
  label: string;
  placeholder: string;
  secret: boolean;
  optional: boolean;
}>;
export type PluginPolicy = "ask" | "low-risk";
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
  status: PluginStatus;
  prompts: readonly string[];
  apps: readonly Readonly<{ name: string; description: string }>[];
  website: string;
  version: string;
  developer: string;
  authorization: string;
  reason: string;
  policy: PluginPolicy;
  connectedAt: string | null;
  tools: readonly Readonly<{ name: string; readOnly: boolean }>[];
  token: Readonly<{
    fields: readonly PluginField[];
    help: string;
    docsUrl: string;
  }> | null;
}>;
export type Plugins = Readonly<{
  categories: readonly Readonly<{
    id: string;
    name: string;
    description: string;
  }>[];
  items: readonly Plugin[];
  available: boolean;
}>;
export type Skill = Readonly<{
  id: number;
  name: string;
  description: string;
  instructions: string;
  model: string;
  version: number;
  shared: boolean;
}>;
export function readSkill(row: Row): Skill | null {
  const id = row.id;
  return typeof id !== "number" || !Number.isSafeInteger(id) || id === 0
    ? null
    : {
        id,
        name: text(row.name),
        description: text(row.description),
        instructions: text(row.instructions),
        model: text(row.model),
        version: count(row.version),
        shared: row.isPublic === true,
      };
}
export type SkillView = "popular" | "trending" | "official";
export type SkillSafety = "safe" | "caution" | "danger" | "unchecked";
export type CatalogSkill = Readonly<{
  id: string;
  name: string;
  source: string;
  installs: number | null;
}>;
export type InstalledSkill = Readonly<{
  id: string;
  name: string;
  description: string;
  source: string;
  enabled: boolean;
}>;
export type SkillAudit = Readonly<{
  provider: string;
  status: "pass" | "warn" | "fail";
  summary: string;
}>;
export type SkillDetail = CatalogSkill &
  InstalledSkill &
  Readonly<{
    url: string;
    hash: string;
    partial: boolean;
    safety: SkillSafety;
    audits: readonly SkillAudit[];
    text: string;
    files: readonly string[];
    installed: boolean;
    updateAvailable: boolean;
  }>;
export type SkillChoice = Readonly<{ id: string; name: string }>;
const skillSafeties: readonly SkillSafety[] = ["safe", "caution", "danger"];
export const skillBody = (value: string) =>
  value.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim();
export function readCatalogSkill(row: Row): CatalogSkill | null {
  const id = text(row.id);
  return id
    ? {
        id,
        name: text(row.name) || id,
        source: text(row.source),
        installs: typeof row.installs === "number" ? row.installs : null,
      }
    : null;
}
export function readInstalledSkill(row: Row): InstalledSkill | null {
  const id = text(row.id);
  return id
    ? {
        id,
        name: text(row.name) || id,
        description: text(row.description),
        source: text(row.source),
        enabled: row.enabled === true,
      }
    : null;
}
export function readSkillLookup(
  row: Row,
): SkillDetail | Readonly<{ choices: readonly SkillChoice[] }> | null {
  if (Array.isArray(row.choices))
    return {
      choices: rows(row.choices, (choice) => {
        const id = text(choice.id);
        return id ? { id, name: text(choice.name) || id } : null;
      }),
    };
  const listed = readCatalogSkill(row);
  const own = readInstalledSkill(row);
  const hash = text(row.hash);
  return listed && own && hash
    ? {
        ...listed,
        ...own,
        url: text(row.url),
        hash,
        partial: row.partial === true,
        safety:
          skillSafeties.find((value) => value === row.safety) ?? "unchecked",
        audits: rows(row.audits, (audit) => ({
          provider: text(audit.provider),
          status:
            audit.status === "pass" || audit.status === "fail"
              ? audit.status
              : "warn",
          summary: text(audit.summary),
        })),
        text: text(row.text),
        files: rows(row.files, (file) => text(file.path) || null),
        installed: row.installed === true,
        updateAvailable: row.updateAvailable === true,
      }
    : null;
}
export type Connection = Readonly<{
  id: number;
  name: string;
  endpoint: string;
  hasKey: boolean;
}>;
export function readConnection(row: Row): Connection | null {
  const id = identity(row.id);
  return id === null || (row.pluginId && row.pluginId !== "personal-api")
    ? null
    : {
        id,
        name: text(row.name),
        endpoint: text(row.endpoint),
        hasKey: row.hasCredentials === true,
      };
}
export function readPlugins(value: unknown): Plugins {
  const source = isRow(value) ? value : {};
  return {
    categories: rows(source.categories, (row) => ({
      id: text(row.id),
      name: text(row.name),
      description: text(row.description),
    })),
    available: source.encryptionAvailable !== false,
    items: rows(source.plugins, (row) => {
      const id = maybe(row.id);
      const auth = isRow(row.auth) ? row.auth : {};
      const connection = isRow(row.connection) ? row.connection : null;
      const status = pluginStatuses.find((item) => item === row.status);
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
            status:
              status ??
              (connection
                ? "connected"
                : row.configured === true
                  ? "available"
                  : "unconfigured"),
            prompts: strings(row.prompts),
            apps: rows(row.apps, (app) => ({
              name: text(app.name),
              description: text(app.description),
            })),
            website: text(row.website),
            version: text(row.version),
            developer: text(row.developer),
            authorization: text(row.authorization),
            reason: text(row.unavailableReason),
            policy: row.policy === "low-risk" ? "low-risk" : "ask",
            connectedAt: connection ? maybe(connection.connectedAt) : null,
            tools: rows(connection?.tools, (tool) => ({
              name: text(tool.name),
              readOnly: tool.readOnly === true,
            })),
            token:
              auth.type === "token"
                ? {
                    fields: rows(auth.fields, (field) => {
                      const key = maybe(field.key);
                      return key === null
                        ? null
                        : {
                            key,
                            label: text(field.label, key),
                            placeholder: text(field.placeholder),
                            secret: field.secret === true,
                            optional: field.optional === true,
                          };
                    }),
                    help: text(auth.help),
                    docsUrl: text(auth.docsUrl),
                  }
                : null,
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
  sidebar: SidebarLayout;
}>;
export function readServerPreferences(value: unknown): Preferences {
  const row = isRow(value) ? value : {};
  const sidebar = isRow(row.sidebar) ? row.sidebar : {};
  return {
    customInstructions: text(row.customInstructions),
    responseLanguage: text(row.responseLanguage, "auto"),
    memory: row.memory !== false,
    timezone: text(row.timezone, "UTC"),
    sidebar: { order: strings(sidebar.order), hidden: strings(sidebar.hidden) },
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
