import { readNotes, readRecorded } from "./pet/recording";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { readSelection } from "./quick/selection";
import { listen } from "@tauri-apps/api/event";
import type { Route } from "./model-choice";
import {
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
  readOwnKeys,
  readPlugins,
  readPins,
  readProject,
  readServerPreferences,
  readCatalogSkill,
  readInstalledSkill,
  readSkill,
  readSkillLookup,
  readTask,
  readTaskRun,
  readTrashed,
  type TrashKind,
  readMarks,
  readShare,
  type PluginPolicy,
  type Rating,
  type PinKind,
  type Preferences,
} from "./contracts";
import { readPluginAction } from "./plugin-action";
import {
  readNotice,
  readOverview,
  readPurchase,
  readReferrals,
  readSession,
  readSource,
  readTransaction,
  readAccountFile,
  readDeletion,
  readRated,
  readSharedChat,
  readUsageReport,
  type TransactionKind,
} from "./account-records";
import {
  readArtifact,
  readVersions,
  type ArtifactFormat,
  type ArtifactKind,
} from "./artifact-types.ts";
import {
  readDesktop,
  readStorage,
  type DesktopPrefs,
} from "./desktop-state.ts";
import type { TrayFace } from "./tray-face.ts";
import { helperChats } from "./helper-chats.ts";
import type { PhoneView } from "./phone-view.ts";
import { readContext } from "./context-usage";
import { readUpdate, type AppUpdate } from "./update-state";
import { readDiskHits, readDiskState } from "./disk-files";
import { readSummary } from "./meeting-notes";
import { readSeen, type HandAction } from "./pet/control.ts";
import { count, isRow, rows, strings, text, type Row } from "./values";
import type { OwnProviderId } from "./own-keys";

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

export type BarRow = Readonly<{ id: string; title: string; keys: string }>;
export type MenuBar = Readonly<{
  app: readonly BarRow[];
  words: readonly string[];
  groups: readonly Readonly<{
    id: string;
    title: string;
    rows: readonly (BarRow | null)[];
  }>[];
}>;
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
  routePreference?: Route;
  artifactId?: string;
  artifactKind?: ArtifactKind;
  files?: readonly TurnFile[];
}>;
export type TurnEvent = Readonly<{ clientRequestId: string; event: Row }>;

function readPicture(value: unknown): ImageData {
  if (!(value instanceof ArrayBuffer) || value.byteLength < 12)
    throw new Failure("server");
  const size = new DataView(value);
  const width = size.getUint32(0, true);
  const height = size.getUint32(4, true);
  if (value.byteLength !== 8 + width * height * 4) throw new Failure("server");
  return new ImageData(new Uint8ClampedArray(value, 8), width, height);
}

const hands = (name: string, input: Row = {}): Promise<unknown> =>
  invoke(`desktop_hands_${name}`, input);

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
  models: async () => readModels(await call("models-list")),
  ownKeys: async () => readOwnKeys(await call("keys-list")),
  saveOwnKey: async (
    provider: OwnProviderId,
    input: Readonly<{ apiKey: string; address?: string; models?: string[] }>,
  ) => readOwnKeys(await call("keys-save", { provider, ...input })),
  refreshOwnKey: async (provider: OwnProviderId) =>
    readOwnKeys(await call("keys-refresh", { provider })),
  deleteOwnKey: async (provider: OwnProviderId) =>
    readOwnKeys(await call("keys-delete", { provider })),
  conversations: async (input: Row) => {
    const found = await page("conversations-list", input, readConversation);
    const helpers = helperChats();
    return {
      ...found,
      items: found.items.filter((item) => !helpers.has(item.id)),
    };
  },
  messages: async (id: number, before?: number) => {
    const value = await call(
      "conversations-messages",
      before === undefined ? { id } : { id, before },
    );
    const source = isRow(value) ? value : {};
    return {
      items: rows(source.items, readMessage),
      hasMore: source.hasMore === true,
      marks: readMarks(source.state),
    };
  },
  markMessage: async (
    id: number,
    messageId: number,
    patch: Readonly<{ chapter?: string | null; rating?: Rating | null }>,
  ) => readMarks(await call("conversations-mark", { id, messageId, ...patch })),
  forkConversation: (id: number, title: string, messageId?: number) =>
    one(
      "conversations-fork",
      { id, title, ...(messageId ? { messageId } : {}) },
      readConversation,
    ),
  shareConversation: async (
    id: number,
    action: "status" | "create" | "delete" | "link",
  ) => readShare(await call("conversations-share", { id, action })),
  updateConversation: (id: number, patch: Row) =>
    one("conversations-update", { id, ...patch }, readConversation),
  compact: async (id: number) =>
    readContext(await call("conversations-compact", { id })),
  openPhone: (id: string, title: string) =>
    call("remote-open", { id, title: title.slice(0, 120) }),
  syncPhone: async (id: string, view?: PhoneView) => {
    const value = await call("remote-sync", view ? { id, view } : { id });
    const row = isRow(value) ? value : {};
    return {
      paired: row.paired === true,
      commands: Array.isArray(row.commands) ? row.commands : [],
    };
  },
  closePhone: (id: string) => call("remote-close", { id }),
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
  artifact: (id: string) => one("artifacts-get", { id }, readArtifact),
  saveArtifact: (input: Row) => one("artifacts-save", input, readArtifact),
  artifactVersions: async (id: string) =>
    readVersions(await call("artifacts-versions", { id })),
  artifactVersion: async (id: string, revision: number) => {
    const value = await call("artifacts-version", { id, revision });
    if (!isRow(value) || typeof value.content !== "string")
      throw new Failure("server");
    return { title: text(value.title), content: value.content };
  },
  exportArtifact: async (id: string, format: ArtifactFormat) => {
    const value = await call("artifacts-export", { id, format });
    const data = isRow(value) ? text(value.data) : "";
    if (!isRow(value) || !data) throw new Failure("server");
    return { name: text(value.name), mime: text(value.mime), data };
  },
  addArtifactImage: async (data: string) => {
    const value = await call("artifacts-image", { data });
    const url = isRow(value) ? text(value.url) : "";
    if (!url) throw new Failure("server");
    return url;
  },
  deleteArtifact: (id: string) => call("artifacts-delete", { id }),
  trash: () => page("trash-list", {}, readTrashed),
  restore: (kind: TrashKind, id: number) => call("trash-restore", { kind, id }),
  tasks: () => page("scheduled-list", {}, readTask),
  taskRuns: (id: number) => page("scheduled-runs", { id }, readTaskRun),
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
  savePreferences: async (patch: Partial<Omit<Preferences, "full">>) =>
    readServerPreferences(await call("preferences-save", patch)),
  memories: () => page("memory-list", {}, readMemory),
  saveMemory: (input: Row) => one("memory-save", input, readMemory),
  deleteMemory: (id: number) => call("memory-delete", { id }),
  transcribe: async (audio: string, mimeType: string, language = "auto") => {
    const value = await call("voice-transcribe", {
      audio,
      mimeType,
      locales:
        language === "auto" ? navigator.languages.slice(0, 6) : [language],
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
  interactions: async (): Promise<Row> => {
    const value = await call("interactions-get");
    return isRow(value) ? value : {};
  },
  saveInteractions: (patch: Row) => call("interactions-save", patch),
  notices: () => page("notifications-list", {}, readNotice),
  overview: () => one("account-overview", {}, readOverview),
  avatar: async () => {
    const value = await call("account-avatar");
    const data = isRow(value) ? text(value.data) : "";
    return isRow(value) && data
      ? `data:${text(value.mimeType)};base64,${data}`
      : null;
  },
  saveName: (name: string) => call("name-save", { name }),
  saveAvatar: (avatar: string) => call("avatar-save", { avatar }),
  sessions: () => page("account-sessions", {}, readSession),
  renameSession: (id: string, name: string) =>
    call("session-rename", { id, name }),
  sharedChats: () => page("account-shares", {}, readSharedChat),
  accountFiles: () => page("account-files", {}, readAccountFile),
  ratings: () => page("account-ratings", {}, readRated),
  usageReport: (from: string, to: string, model?: string) =>
    one(
      "account-usage",
      { from, to, ...(model ? { model } : {}) },
      readUsageReport,
    ),
  exportPart: async (
    part: string,
    range: Readonly<{ from?: string; to?: string }>,
    after: number,
  ) => {
    const value = await call("account-export", { part, after, ...range });
    if (!isRow(value) || !Array.isArray(value.items))
      throw new Failure("server");
    return {
      items: value.items.filter(isRow),
      next: typeof value.next === "number" ? value.next : null,
    };
  },
  proveOwner: async (code?: string) => {
    const value = await call("account-proof", code ? { code } : {});
    if (!isRow(value) || typeof value.confirmed !== "boolean")
      throw new Failure("server");
    return value.confirmed;
  },
  deletion: (action: "status" | "request" | "cancel", email?: string) =>
    one(
      "account-deletion",
      { action, ...(email ? { email } : {}) },
      readDeletion,
    ),
  pluginAction: (id: string, action: "status" | "confirm" | "cancel") =>
    one("plugin-action", { id, action }, readPluginAction),
  desktop: async () => readDesktop(await command("desktop_prefs")),
  saveDesktop: async (prefs: DesktopPrefs, autostart: boolean) =>
    readDesktop(await command("desktop_prefs_save", { prefs, autostart })),
  desktopFolder: async (usual: boolean) =>
    readDesktop(await command("desktop_prefs_folder", { usual })),
  busy: (busy: boolean) => command("desktop_busy", { busy }),
  face: (face: TrayFace) => command("desktop_face", { face }),
  leave: (step: "heard" | "show" | "quit" | "restart") =>
    command("desktop_leave", { step }),
  flash: () => command("desktop_flash"),
  saveBytes: async (name: string, data: string) => {
    const saved = await command("desktop_save_file", { name, data });
    return typeof saved === "string" ? saved : null;
  },
  storage: async () => readStorage(await command("desktop_storage")),
  clearStorage: (part: "cache" | "fonts", undo = false) =>
    command("desktop_storage_clear", { part, undo }),
  openStorage: (downloads: boolean) =>
    command("desktop_storage_open", { downloads }),
  restart: () => command("desktop_restart"),
  onTray: async (handle: (id: string) => void) => {
    if (!isTauri()) return () => {};
    return listen<unknown>("desktop:tray", ({ payload }) =>
      handle(text(payload)),
    );
  },
  menuBar: (bar: MenuBar) => command("desktop_menu_bar", { bar }),
  onMenu: async (handle: (id: string) => void) => {
    if (!isTauri()) return () => {};
    return listen<unknown>("desktop:menu", ({ payload }) =>
      handle(text(payload)),
    );
  },
  onAsked: async (handle: () => void) => {
    if (!isTauri()) return () => {};
    return listen("desktop:asked", handle);
  },
  quickTake: async () => {
    const asked = await command("desktop_quick_take");
    return typeof asked === "string" ? asked : null;
  },
  quickState: async () => text(await command("desktop_quick_state")),
  quickHide: () => command("desktop_quick_hide"),
  quickEdit: () => command("desktop_quick_edit"),
  quickType: async (words: string) =>
    text(await command("desktop_quick_type", { text: words })),
  quickSelection: async () =>
    readSelection(await command("desktop_quick_selection")),
  quickReplace: async (words: string) =>
    text(await command("desktop_quick_replace", { text: words })),
  handoff: {
    get: () => call("handoff-get"),
    open: (body: object) => call("handoff-open", { ...body }),
    save: (body: object) => call("handoff-save", { ...body }),
    files: (place: string) => call("handoff-files", { place }),
    clear: () => call("handoff-clear"),
  },
  textHelp: async (input: Row) => {
    const value = await call("text-help", input);
    const answer = isRow(value) ? text(value.text).trim() : "";
    if (!answer) throw new Failure("server");
    return answer;
  },
  quickSend: (words: string) => command("desktop_quick_send", { text: words }),
  onQuick: async (handle: (mode: string) => void) => {
    if (!isTauri()) return () => {};
    return listen<unknown>("desktop:quick", ({ payload }) =>
      handle(text(payload)),
    );
  },
  endSession: (id: string) => call("session-revoke", { id }),
  endAllSessions: () => call("sessions-revoke"),
  signIns: async (cursor?: string) => {
    const value = await call("account-history", cursor ? { cursor } : {});
    const source = isRow(value) ? value : {};
    return {
      items: rows(source.items, readSession),
      next: text(source.nextCursor) || null,
    };
  },
  transactions: (number: number, type?: TransactionKind) =>
    page(
      "account-transactions",
      { page: number, ...(type ? { type } : {}) },
      readTransaction,
    ),
  purchases: () => page("account-purchases", {}, readPurchase),
  receipt: async (id: number) => {
    const value = await call("account-receipt", { id });
    const data = isRow(value) ? text(value.data) : "";
    if (!isRow(value) || !data) throw new Failure("server");
    return { number: text(value.number, "receipt"), data };
  },
  referrals: () => one("account-referrals", {}, readReferrals),
  font: async (id: string) =>
    rows(await command("desktop_font", { id }), (row) => ({
      weight: text(row.weight),
      range: text(row.range),
      data: text(row.data),
    })),
  screenSources: async () =>
    rows(await command("desktop_screen_sources"), readSource),
  screenPicture: async (id: string, preview: boolean) =>
    readPicture(await command("desktop_screen_picture", { id, preview })),
  showPet: (shown: boolean) => command("desktop_pet_show", { shown }),
  petZones: (
    list: readonly (readonly [number, number, number, number])[],
    holding: boolean,
  ) => command("desktop_pet_zones", { list, holding }),
  petTyping: (typing: boolean) => command("desktop_pet_typing", { typing }),
  petHome: () => command("desktop_pet_home"),
  handsAllowed: async () => (await command("desktop_hands_allowed")) === true,
  allowHands: async (on: boolean, russian: boolean) =>
    (await hands("allow", { on, russian })) === true,
  hands: {
    begin: (guide: boolean) => hands("begin", { guide }),
    hold: (on: boolean) => hands("hold", { on }),
    end: () => hands("end"),
    look: async () => readSeen(await hands("look")),
    picture: async () => readPicture(await hands("picture")),
    act: async (action: HandAction, approved: boolean) => {
      const result = await hands("act", { action, approved });
      return isRow(result)
        ? { state: text(result.state), note: text(result.note) }
        : { state: "failed", note: "" };
    },
    clicked: async (area: readonly [number, number, number, number]) =>
      (await hands("clicked", { area })) === true,
  },
  record: {
    begin: () => invoke("desktop_record_begin"),
    notes: async () => readRecorded(await invoke("desktop_record_notes")),
    end: async () => readNotes(await invoke("desktop_record_end")),
  },
  sound: {
    start: () => invoke("desktop_sound_start"),
    read: async () => {
      const raw = await invoke("desktop_sound_read");
      return raw instanceof ArrayBuffer ? new Int16Array(raw) : null;
    },
    stop: () => invoke("desktop_sound_stop"),
  },
  meetingPart: async (input: Row) => {
    const value = await call("meeting-part", input);
    return isRow(value)
      ? {
          text: text(value.text).trim(),
          language: text(value.language),
          spent: count(value.spent),
        }
      : { text: "", language: "", spent: 0 };
  },
  meetingSummary: async (words: string, language: string) =>
    readSummary(await call("meeting-summary", { text: words, language })),
  disk: {
    state: async () => readDiskState(await invoke("desktop_files_state")),
    add: async () => {
      const state = await invoke("desktop_files_add");
      return state === null ? null : readDiskState(state);
    },
    remove: async (folder: string) =>
      readDiskState(await invoke("desktop_files_remove", { folder })),
    refresh: (now: boolean) => invoke("desktop_files_refresh", { now }),
    find: async (query: string, limit: number) =>
      readDiskHits(await invoke("desktop_files_find", { query, limit })),
    open: (id: number) => invoke("desktop_files_open", { id }),
  },
  handsPlaces: async () => {
    const row = await hands("places");
    return isRow(row)
      ? {
          only: Array.isArray(row.only) ? strings(row.only) : null,
          running: strings(row.running),
        }
      : { only: null, running: [] };
  },
  handsCalm: async () => {
    const calm = await hands("calm");
    return typeof calm === "number" ? calm : null;
  },
  keepHandsTo: (only: readonly string[] | null) => hands("only", { only }),
  onPetTalk: async (handle: (mode: "start" | "finish" | "short") => void) => {
    if (!isTauri()) return () => {};
    return listen<unknown>("desktop:pet-talk", ({ payload }) => {
      if (payload === "start" || payload === "finish" || payload === "short")
        handle(payload);
    });
  },
  onHandsTaken: async (handle: () => void) => {
    if (!isTauri()) return () => {};
    return listen("desktop:hands-taken", handle);
  },
  onPetAway: async (handle: () => void) => {
    if (!isTauri()) return () => {};
    return listen("desktop:pet-away", handle);
  },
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
