import { chats } from "./app-context";
import { addVisit, iconOf, keepIcon } from "./browser-address";
import { browserApi } from "./browser-api";
import { SettingsStore } from "./browser-settings";
import { BrowserStore, isWeb } from "./browser-store";
import { BrowserAgent, inChrome } from "./browser-task";
import { sides } from "./side-instance";
import { activeTab, showTab } from "./side-tabs";
import { isTauri } from "@tauri-apps/api/core";
import { isMainWindow } from "./windows";

export const hasBrowser = isMainWindow && isTauri();

export const browserSettings = new SettingsStore(
  localStorage,
  ({ trusted }) => void browserApi.trust(trusted).catch(() => {}),
);

export const browserStore = new BrowserStore(browserApi, {
  visit: (url, title) => addVisit({ url, title, at: Date.now() }),
  icon: keepIcon,
  keep: () => browserSettings.get().keep,
});

const pagesOf = (chat: string) =>
  sides
    .near(chat)
    .tabs.flatMap(({ id, kind }) => (kind === "browser" ? [id] : []));

export const chromeStore = new BrowserStore(
  { ...browserApi, place: (_spots, busy) => browserApi.hold(busy) },
  { visit: () => {}, icon: () => {}, keep: () => "tab" },
);
let browsers: readonly string[] = [];
const followers = new Set<() => void>();
const link = (next: readonly string[]) => {
  browsers = next;
  if (!next.length) for (const tab of chromeStore.ids()) chromeStore.drop(tab);
  for (const follower of followers) follower();
};
export const chromeBrowsers = () => browsers;
export const onChromeBrowsers = (listener: () => void) => {
  followers.add(listener);
  return () => {
    followers.delete(listener);
  };
};

export const browserAgent = new BrowserAgent({
  chats,
  api: browserApi,
  store: browserStore,
  port: {
    open: () => browserStore.newId(),
    show: (tab, chat) => sides.reveal(chat, { id: tab, kind: "browser" }),
    close: (tab) => {
      browserStore.close(tab);
      sides.drop(tab);
    },
    ids: pagesOf,
    front: (chat) => {
      const active = activeTab(sides.near(chat));
      return active?.kind === "browser"
        ? active.id
        : (pagesOf(chat).at(-1) ?? null);
    },
  },
  chrome: {
    store: chromeStore,
    ready: () => browsers.length > 0,
    port: {
      open: async () => chromeStore.join(await browserApi.reach()),
      show: () => {},
      close: (tab) => chromeStore.close(tab),
    },
  },
});

sides.handle("browser", {
  pack: ({ id }) => {
    const { url, title } = browserStore.get(id);
    return isWeb(url) ? { kind: "browser", url, title } : null;
  },
  unpack: ({ url, title }) =>
    hasBrowser && url && isWeb(url)
      ? {
          id: browserStore.newId({ url, title: title ?? "", icon: iconOf(url) }),
          kind: "browser",
        }
      : null,
  end: ({ id }) => {
    browserAgent.leave(id);
    browserStore.close(id);
  },
});

if (hasBrowser) {
  browserStore.onOpened = (tab, from) => {
    const opened = { id: tab, kind: "browser" } as const;
    if (!sides.beside(from, opened)) sides.change(null, (now) => showTab(now, opened));
  };
  browserStore.watch(({ kind, tab }) => {
    if (kind === "page") sides.touch(tab);
  });
  setInterval(() => void browserStore.rest(), 60_000);
  void browserApi.close(null).catch(() => {});
  void browserApi.trust(browserSettings.get().trusted).catch(() => {});
  void browserApi
    .listen((event) =>
      (inChrome(event.tab) ? chromeStore : browserStore).receive(event),
    )
    .catch(() => {});
  void browserApi.onChrome(link).catch(() => {});
  void browserApi
    .chrome("state")
    .then(({ browsers }) => link(browsers))
    .catch(() => {});
}
