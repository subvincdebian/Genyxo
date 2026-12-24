import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  readNameAccess,
  readNameWrite,
  readProfile,
  readUsage,
  type AccountProfile,
  type Period,
  type Usage,
} from "../native-workspace/account-data";
import {
  Failure,
  readAccount,
  readConnection,
  readConversation,
  readFailure,
  readLibraryItem,
  readMemory,
  readMessage,
  readModels,
  readPlugins,
  readPins,
  readProject,
  readServerPreferences,
  readCatalogSkill,
  readInstalledSkill,
  readSkill,
  readSkillLookup,
  readTask,
  type PluginPolicy,
  type PinKind,
  type Preferences,
} from "./contracts";
import { readUpdate, type AppUpdate } from "./update-state";
import { isRow, rows, text, type Row } from "./values";

async function command(
  name: string,
  input: Record<string, unknown> = {},
): Promise<unknown> {
  if (!isTauri()) throw new Failure("offline");
  try {
    return await invoke<unknown>(name, input);
  } catch (error) {
    throw readFailure(error);
  }
}

const call = (operation: string, input: Row = {}) =>
  command("desktop_workspace_call", { operation, input });

async function page<T>(
  operation: string,
  input: Row,
  read: (row: Row) => T | null,
) {
  const value = await call(operation, input);
  const source = isRow(value) ? value : {};
  return {
    items: rows(source.items, read),
    hasMore: source.hasMore === true,
  };
}

async function one<T>(
  operation: string,
  input: Row,
  read: (row: Row) => T | null,
): Promise<T> {
  const value = await call(operation, input);
  const parsed = isRow(value) ? read(value) : null;
  if (parsed === null) throw new Failure("server");
  return parsed;
}

export type TurnFile = Readonly<{
  name: string;
  mime_type: string;
  data: string;
  size: number;
}>;
export type TurnRequest = Readonly<{
  message: string;
  model: string;
  clientRequestId: string;
  conversationId?: number;
  projectId?: number;
  presetId?: number;
  mode?: "search" | "research";
  files?: readonly TurnFile[];
}>;
export type TurnEvent = Readonly<{ clientRequestId: string; event: Row }>;

export const api = {
  account: async (action: "status" | "begin" | "cancel" | "logout") => {
    if (!isTauri()) return readAccount(null);
    return readAccount(await command(`desktop_account_${action}`));
  },
  profile: async (): Promise<AccountProfile | null> => {
    const result = readProfile(await command("desktop_account_profile"));
    return result?.state === "ready" ? result.data : null;
  },
  usage: async (period: Period): Promise<Usage | null> => {
    const result = readUsage(
      await command("desktop_account_usage", { period }),
      period,
    );
    return result?.state === "ready" ? result.data : null;
  },
  nameState: async () =>
    readNameAccess(await command("desktop_account_name_state")),
  saveName: async (name: string, expectedName: string | null) =>
    readNameWrite(
      await command("desktop_account_save_name", {
        request: { name, expectedName },
      }),
      name,
    ),
  models: async () => readModels(await call("models-list")),
  conversations: (input: Row) =>
    page("conversations-list", input, readConversation),
  messages: (id: number, before?: number) =>
    page(
      "conversations-messages",
      before === undefined ? { id } : { id, before },
      readMessage,
    ),
  updateConversation: (id: number, patch: Row) =>
    one("conversations-update", { id, ...patch }, readConversation),
  deleteConversation: (id: number) => call("conversations-delete", { id }),
  projects: () => page("projects-list", {}, readProject),
  saveProject: (input: Row) => one("projects-save", input, readProject),
  deleteProject: (id: number) => call("projects-delete", { id }),
  library: (input: Row) => page("library-list", input, readLibraryItem),
  libraryItem: (id: number) => one("library-get", { id }, readLibraryItem),
  createLibrary: (input: Row) => one("library-create", input, readLibraryItem),
  pins: async () => readPins(await call("pins-list")),
  savePin: (kind: PinKind, id: string, pinned: boolean) =>
    call("pins-save", { kind, id, pinned }),
  notify: (title: string, body: string) =>
    command("desktop_notify", { title, body }),
  updateLibrary: (id: number, patch: Row) =>
    one("library-update", { id, ...patch }, readLibraryItem),
  deleteLibrary: (id: number) => call("library-delete", { id }),
  tasks: () => page("scheduled-list", {}, readTask),
  saveTask: (input: Row) => one("scheduled-save", input, readTask),
  runTask: (id: number) => call("scheduled-run", { id }),
  deleteTask: (id: number) => call("scheduled-delete", { id }),
  plugins: async () => readPlugins(await call("plugins-list")),
  enablePlugin: (id: string) => call("plugins-enable", { id }),
  disconnectPlugin: (id: string) => call("plugins-disconnect", { id }),
  connectPlugin: (id: string, fields: Readonly<Record<string, string>>) =>
    call("plugins-token", { id, fields }),
  setPluginPolicy: (id: string, policy: PluginPolicy) =>
    call("plugins-settings", { id, policy }),
  connections: () => page("connections-list", {}, readConnection),
  saveConnection: (input: Row) => call("connections-save", input),
  deleteConnection: (id: number) => call("connections-delete", { id }),
  skills: () => page("skills-list", {}, readSkill),
  saveSkill: (input: Row) => call("skills-save", input),
  deleteSkill: (id: number) => call("skills-delete", { id }),
  installedSkills: () => page("skills-installed", {}, readInstalledSkill),
  skillCatalog: (input: Row) => page("skills-catalog", input, readCatalogSkill),
  skillDetail: async (id: string) => {
    const found = await one("skills-detail", { id }, readSkillLookup);
    if ("choices" in found) throw new Failure("server");
    return found;
  },
  findSkill: (link: string) => one("skills-detail", { link }, readSkillLookup),
  installSkill: (id: string, hash: string, accepted: boolean) =>
    call("skills-install", { id, hash, accepted }),
  enableSkill: (id: string, enabled: boolean) =>
    call("skills-enable", { id, enabled }),
  removeSkill: (id: string) => call("skills-remove", { id }),
  preferences: async () => readServerPreferences(await call("preferences-get")),
  savePreferences: async (patch: Partial<Preferences>) =>
    readServerPreferences(await call("preferences-save", patch)),
  memories: () => page("memory-list", {}, readMemory),
  saveMemory: (content: string) => one("memory-save", { content }, readMemory),
  deleteMemory: (id: number) => call("memory-delete", { id }),
  transcribe: async (audio: string, mimeType: string) => {
    const value = await call("voice-transcribe", {
      audio,
      mimeType,
      locales: navigator.languages.slice(0, 6),
    });
    return isRow(value) ? text(value.text).trim() : "";
  },
  speak: async (words: string, voice: string) => {
    const value = await call("voice-speak", { text: words, voice });
    const audio = isRow(value) ? text(value.audio) : "";
    if (!isRow(value) || !audio) throw new Failure("server");
    return { audio, mimeType: text(value.mimeType) };
  },
  stream: (turn: TurnRequest) => command("desktop_workspace_stream", { turn }),
  stop: (clientRequestId: string) =>
    command("desktop_workspace_stop", { clientRequestId }),
  image: async (url: string) =>
    text(await command("desktop_workspace_image", { url })),
  openLink: (url: string) => command("desktop_open_link", { url }),
  window: (
    action:
      | "new-code-window"
      | "main-window"
      | "full-screen"
      | "close-window"
      | "exit",
  ) => command("desktop_menu_window", { action }),
  version: async () => {
    const value = await command("desktop_version");
    return isRow(value) ? text(value.version) : "";
  },
  update: async (action: "status" | "check" | "download" | "restart") => {
    if (!isTauri()) return readUpdate(null);
    return readUpdate(await command(`desktop_update_${action}`));
  },
  listenUpdate: async (handle: (update: AppUpdate) => void) => {
    if (!isTauri()) return () => {};
    return listen<unknown>("desktop:update", ({ payload }) =>
      handle(readUpdate(payload)),
    );
  },
  listen: async (handle: (event: TurnEvent) => void) => {
    if (!isTauri()) return () => {};
    return listen<unknown>("desktop:workspace-chat", ({ payload }) => {
      if (isRow(payload) && isRow(payload.event))
        handle({
          clientRequestId: text(payload.clientRequestId),
          event: payload.event,
        });
    });
  },
};
