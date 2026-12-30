import { useSyncExternalStore } from "react";
import { api } from "../../../src/workspace/api";
import { textFile } from "../../../src/workspace/attachments";
import type { TurnFile } from "../../../src/workspace/api";
import {
  describePage,
  type OpenTab,
} from "../../../src/workspace/browser-agent";
import { browserApi } from "../../../src/workspace/browser-api";
import { BrowserStore } from "../../../src/workspace/browser-store";
import { BrowserAgent } from "../../../src/workspace/browser-task";
import { ChatStore } from "../../../src/workspace/chat-store";
import { PROTOCOL_FILE } from "../../../src/workspace/code-agent";
import { ask, hear } from "../desk/wire";
import {
  inside,
  readSettings,
  settingsKey,
  usual,
  type Settings,
} from "../settings";
import { emptyState, STATE, type FrontTab, type PanelState } from "../state";
import { TemporaryChats } from "./temporary";

const quiet = () => {};

class Held<T> {
  private value: T;
  private readonly listeners = new Set<() => void>();
  constructor(value: T) {
    this.value = value;
  }
  readonly get = () => this.value;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  set(value: T) {
    this.value = value;
    for (const listener of this.listeners) listener();
  }
}

const settings = new Held<Settings>(usual);
void chrome.storage.local
  .get(settingsKey)
  .then(({ [settingsKey]: saved }) => settings.set(readSettings(saved)));
chrome.storage.onChanged.addListener((changes, area) => {
  const change = changes[settingsKey];
  if (area === "local" && change) settings.set(readSettings(change.newValue));
});
export const readNow = settings.get;
export const useSettings = () =>
  useSyncExternalStore(settings.subscribe, settings.get);
export function changeSettings(patch: Partial<Settings>) {
  const next = { ...settings.get(), ...patch };
  settings.set(next);
  void chrome.storage.local.set({ [settingsKey]: next });
}

export const chats = new ChatStore(api);
export const temporary = new TemporaryChats(
  localStorage,
  navigator.locks,
  api.deleteConversation,
);
export const tabs = new BrowserStore(
  {
    ...browserApi,
    place: (_spots, busy) => ask("desktop_browser_place", { busy }),
  },
  { visit: quiet, icon: quiet, keep: () => "tab" },
);
export const agent = new BrowserAgent({
  chats,
  api: browserApi,
  store: tabs,
  place: "panel",
  port: {
    open: async () => tabs.join(String(await ask("panel_open"))),
    show: quiet,
    close: (tab) => tabs.close(tab),
  },
  gate: {
    free: (site) => {
      const { mode, allowed } = settings.get();
      return mode === "auto" || inside(site, allowed);
    },
    always: (site) => {
      const { allowed } = settings.get();
      if (!inside(site, allowed))
        changeSettings({ allowed: [...allowed, site] });
    },
  },
});

const state = new Held<PanelState>(emptyState);
hear(STATE, (payload) => {
  const next = payload as PanelState;
  for (const id of tabs.ids())
    if (!next.known.includes(id)) {
      agent.leave(id);
      tabs.drop(id);
    }
  state.set(next);
});
export const usePanelState = () =>
  useSyncExternalStore(state.subscribe, state.get);
void browserApi.listen(tabs.receive);
void api.listen(chats.receive);
void temporary.sweep();

export const share = (tab: string) => ask("panel_share", { tab });
export const leave = (tab: string) => ask("panel_leave", { tab });
export const startDesktop = () => ask("panel_start");
export const showDesktop = () => ask("desktop_show");
export const showTab = (tab: string) =>
  void browserApi.go(tab, { step: "focus" }).catch(quiet);
export const openTab = (path: string) =>
  void chrome.tabs.create({ url: chrome.runtime.getURL(path) });

const told = new Map<string, string>();
const fileName = (title: string) =>
  `${
    title
      .replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
      .trim()
      .slice(0, 60) || "Page"
  }.txt`;

async function pageFile(key: string, page: FrontTab): Promise<TurnFile | null> {
  if (!page.shared) await share(page.id);
  await tabs.place(page.id, null);
  const view = await browserApi.look(page.id, 1);
  const list: readonly OpenTab[] = [
    { id: page.id, title: view.title, url: view.url },
  ];
  const text = describePage(view, list, page.id, false);
  if (told.get(key) === text) return null;
  told.set(key, text);
  return textFile(fileName(view.title), text);
}

export async function send(
  key: string,
  input: Readonly<{
    text: string;
    files: readonly TurnFile[];
    model: string;
    page: FrontTab | null;
  }>,
): Promise<"sent" | "blind" | "busy"> {
  const { text, files, model, page } = input;
  if (chats.get(key)?.active) return "busy";
  let blind = false;
  const extra: TurnFile[] = [];
  if (page)
    try {
      const file = await pageFile(key, page);
      if (file) extra.push(file);
    } catch {
      told.delete(key);
      blind = true;
    }
  else {
    const front = tabs.front();
    if (front) tabs.leave(front);
  }
  const guide = agent.guide(key, text, model);
  const sent = chats.send(key, {
    message: text,
    model,
    files: [
      ...(guide ? [textFile(PROTOCOL_FILE, guide)] : []),
      ...extra,
      ...files,
    ],
  });
  return sent ? (blind ? "blind" : "sent") : "busy";
}
