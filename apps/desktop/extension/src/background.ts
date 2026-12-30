import { DesktopLink } from "./desktop-link.ts";
import { Hands } from "./hands.ts";
import { Tabs } from "./tabs.ts";
import { COMMAND, STATE, type PanelState } from "./state.ts";

type Row = Record<string, unknown>;
type Panel = Readonly<{ port: chrome.runtime.Port; window: number }>;

const panels = new Map<string, Panel>();
const tabs = new Tabs();
const hands = new Hands(tabs);
const desktop = new DesktopLink({
  ask: (what, tab, input) => perform(what, tab, input),
  reply: (id, ok, value) => {
    const [panel] = id.split(":", 1);
    panels.get(panel)?.port.postMessage({ id, ok, value });
  },
  event: (to, name, payload) =>
    panels.get(to)?.port.postMessage({ name, payload }),
  changed: () => void tellAll(),
  welcome: () => {
    for (const event of tabs.all()) desktop.event(event);
  },
});

const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null;
const word = (value: unknown) => (typeof value === "string" ? value : "");

async function perform(
  what: string,
  tab: number | null,
  input: unknown,
): Promise<unknown> {
  const row = isRow(input) ? input : {};
  if (what === "open") return tabs.make(null);
  if (what === "hold") {
    const held = Array.isArray(row.tabs) ? row.tabs : [];
    return hands.hold(
      held.filter((item): item is number => typeof item === "number"),
    );
  }
  if (tab === null) throw "missing";
  if (what === "close") return hands.close(tab);
  const page = await tabs.check(tab);
  switch (what) {
    case "address":
      return page.url ?? "";
    case "page":
      return hands.page(tab, word(row.name), row.input);
    case "ready":
      return hands.ready(tab);
    case "strike":
      return hands.strike(tab, input);
    case "picture":
      return hands.picture(tab);
    case "load":
      return hands.load(tab, word(row.url));
    case "back":
    case "forward":
    case "reload":
      return hands.step(tab, what);
    case "focus":
      return hands.focus(tab);
    default:
      throw "denied";
  }
}

const here: Readonly<
  Record<string, (tab: number, input: Row) => Promise<unknown>>
> = {
  desktop_browser_show: (tab, input) =>
    perform("page", tab, { name: "show", input: input.state }),
  desktop_browser_hear: (tab) =>
    perform("page", tab, { name: "hear", input: null }),
  desktop_browser_go: (tab, input) => {
    const go = isRow(input.go) ? input.go : {};
    return perform(word(go.step), tab, go);
  },
  desktop_browser_picture: async (tab) => {
    await perform("page", tab, { name: "veil", input: true });
    try {
      return await perform("picture", tab, null);
    } finally {
      await perform("page", tab, { name: "veil", input: false }).catch(
        () => undefined,
      );
    }
  },
  desktop_browser_close: (tab) => perform("close", tab, null),
  panel_share: (tab) => tabs.share(tab),
  panel_leave: (tab) => tabs.release(tab),
};

async function call(panel: Panel, message: Row): Promise<unknown> {
  const input = isRow(message.input) ? message.input : {};
  const name = word(message.name);
  if (name === "panel_start") return desktop.start();
  if (name === "panel_open") return tabs.name(await tabs.make(panel.window));
  if (name === "panel_state") return stateOf(panel);
  const own = here[name];
  if (!own) throw "denied";
  const tab = tabs.number(word(input.tab));
  if (tab === null) throw "missing";
  return own(tab, input);
}

const stateOf = async ({ window }: Panel): Promise<PanelState> => ({
  link: desktop.state,
  ...(await tabs.view(window)),
});

async function tell(panel: Panel) {
  const payload = await stateOf(panel).catch(() => null);
  if (payload) panel.port.postMessage({ name: STATE, payload });
}
const tellAll = () => Promise.all([...panels.values()].map(tell));

tabs.changed = () => void tellAll();
tabs.event = (event) => {
  desktop.event(event);
  for (const { port } of panels.values())
    port.postMessage({ name: "desktop:browser", payload: event });
};

chrome.runtime.onConnect.addListener((port) => {
  const [kind, id, window] = port.name.split(":");
  if (kind !== "panel" || !id) return;
  const panel: Panel = { port, window: Number(window) };
  panels.set(id, panel);
  port.onDisconnect.addListener(() => {
    if (panels.get(id)?.port === port) panels.delete(id);
    desktop.send({ kind: "gone", panel: id });
  });
  port.onMessage.addListener((message) => {
    if (!isRow(message)) return;
    const { id: request, name, input } = message;
    if (typeof request !== "string") return;
    if (word(name).startsWith("desktop_") && !here[word(name)]) {
      if (!desktop.send({ kind: "call", id: request, panel: id, name, input }))
        port.postMessage({ id: request, ok: false, value: { code: "offline" } });
      return;
    }
    void call(panel, message).then(
      (value) => port.postMessage({ id: request, ok: true, value }),
      (error: unknown) =>
        port.postMessage({
          id: request,
          ok: false,
          value: typeof error === "string" ? error : "failed",
        }),
    );
  });
  void tabs.ready.then(() => {
    for (const event of tabs.all())
      port.postMessage({ name: "desktop:browser", payload: event });
    void tell(panel);
  });
  desktop.connect(true);
});

chrome.commands.onCommand.addListener((command) => {
  for (const { port } of panels.values())
    port.postMessage({ name: COMMAND, payload: command });
});
chrome.notifications.onClicked.addListener((id) => {
  void chrome.notifications.clear(id);
  const window = Number(id.split(":")[1]);
  if (window)
    void chrome.windows.update(window, { focused: true }).catch(() => undefined);
});
chrome.tabs.onActivated.addListener(() => desktop.connect());
chrome.runtime.onStartup.addListener(() => desktop.connect(true));
chrome.runtime.onInstalled.addListener(() => desktop.connect(true));
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
desktop.connect();
