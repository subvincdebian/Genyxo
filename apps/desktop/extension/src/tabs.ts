import { open, readSettings, settingsKey, usual } from "./settings.ts";
import type { FrontTab, PanelState } from "./state.ts";

type Tab = chrome.tabs.Tab;
type Event = Record<string, unknown>;

const NONE = -1;
const TITLE = "Genyxo";

let asked: Promise<string> | null = null;
export function browserId(): Promise<string> {
  asked ??= chrome.storage.session.get("browser").then(async ({ browser }) => {
    if (typeof browser === "string") return browser;
    const fresh = crypto.randomUUID().slice(0, 8);
    await chrome.storage.session.set({ browser: fresh });
    return fresh;
  });
  return asked;
}

const addressOf = (tab: Tab) => tab.url || tab.pendingUrl || "";
const blank = (tab: Tab) => /^(?:about:blank)?$/.test(addressOf(tab));

export class Tabs {
  changed: () => void = () => {};
  event: (event: Event) => void = () => {};
  held: (tab: number) => boolean = () => false;
  settings = usual;
  readonly ready: Promise<void>;
  private browser = "";
  private readonly known = new Map<number, Tab>();
  private readonly made = new Set<number>();
  private readonly groups = new Set<number>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.ready = this.begin();
    const after =
      <T extends readonly unknown[]>(work: (...values: T) => void) =>
      (...values: T) =>
        void this.ready.then(() => work(...values));
    chrome.tabs.onUpdated.addListener(
      after((id, change, tab) => {
        if (change.groupId === NONE && this.made.delete(id)) this.save();
        this.see(tab);
      }),
    );
    chrome.tabs.onActivated.addListener(after(() => this.soon()));
    chrome.tabs.onRemoved.addListener(after((id) => this.lose(id)));
    chrome.tabs.onReplaced.addListener(
      after((added, removed) => {
        this.lose(removed);
        void chrome.tabs.get(added).then((tab) => this.see(tab));
      }),
    );
    chrome.tabs.onCreated.addListener(after((tab) => void this.born(tab)));
    chrome.tabGroups.onRemoved.addListener(
      after(({ id }) => {
        this.groups.delete(id);
        this.save();
      }),
    );
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[settingsKey]) return;
      this.settings = readSettings(changes[settingsKey].newValue);
      void this.ready.then(() => this.sweep());
    });
  }

  readonly name = (tab: number) => `chrome:${this.browser}-${tab}`;
  number(name: string): number | null {
    const found = /^chrome:([\da-f]{8})-(\d+)$/.exec(name);
    return found && found[1] === this.browser ? Number(found[2]) : null;
  }
  readonly all = () =>
    [...this.known.values()].map((tab) => this.pageEvent("joined", tab));
  readonly own = (tab: number) => this.made.has(tab);

  async check(id: number): Promise<Tab> {
    await this.ready;
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (!tab) throw "missing";
    if (blank(tab) && this.made.has(id)) return tab;
    if (!open(addressOf(tab), this.settings.closed)) throw "closed";
    if (!this.reach(tab)) throw "denied";
    return tab;
  }

  async view(window: number): Promise<Omit<PanelState, "link">> {
    await this.ready;
    const list = await chrome.tabs.query({ windowId: window });
    const show = (tab: Tab): FrontTab => ({
      id: this.name(tab.id ?? NONE),
      title: tab.title ?? "",
      url: addressOf(tab),
      shared: this.known.has(tab.id ?? NONE),
      usable: open(addressOf(tab), this.settings.closed),
    });
    const front = list.find((tab) => tab.active);
    return {
      front: front ? show(front) : null,
      tabs: list.map(show).filter((tab) => tab.usable || tab.shared),
      known: [...this.known.keys()].map(this.name),
    };
  }

  async make(window: number | null): Promise<number> {
    await this.ready;
    const target =
      window ??
      (await chrome.windows.getLastFocused({ windowTypes: ["normal"] })).id;
    const tab = await chrome.tabs.create({
      url: "about:blank",
      active: !this.settings.keepFocus,
      ...(target === undefined ? {} : { windowId: target }),
    });
    if (tab.id === undefined) throw "failed";
    this.made.add(tab.id);
    this.save();
    await this.join(tab);
    await this.refresh(tab.id);
    return tab.id;
  }

  async share(id: number) {
    await this.ready;
    const tab = await chrome.tabs.get(id);
    if (!open(addressOf(tab), this.settings.closed)) throw "closed";
    if (!this.reach(tab)) await this.join(tab);
    await this.refresh(id);
  }

  async release(id: number) {
    await this.ready;
    this.made.delete(id);
    this.save();
    await chrome.tabs.ungroup(id).catch(() => undefined);
    await this.refresh(id);
  }

  private async begin() {
    this.browser = await browserId();
    const [{ [settingsKey]: saved }, { groups, made }] = await Promise.all([
      chrome.storage.local.get(settingsKey),
      chrome.storage.session.get(["groups", "made"]),
    ]);
    this.settings = readSettings(saved);
    if (Array.isArray(groups)) for (const id of groups) this.groups.add(id);
    if (Array.isArray(made)) for (const id of made) this.made.add(id);
    for (const tab of await chrome.tabs.query({}))
      if (tab.id !== undefined && this.fits(tab)) this.known.set(tab.id, tab);
  }

  private save() {
    void chrome.storage.session.set({
      groups: [...this.groups],
      made: [...this.made],
    });
  }

  private reach(tab: Tab) {
    return (
      this.settings.everyTab ||
      this.made.has(tab.id ?? NONE) ||
      (tab.groupId !== NONE && this.groups.has(tab.groupId))
    );
  }

  private fits(tab: Tab) {
    return blank(tab)
      ? this.made.has(tab.id ?? NONE)
      : this.reach(tab) && open(addressOf(tab), this.settings.closed);
  }

  private async join(tab: Tab) {
    if (tab.id === undefined) return;
    let group = NONE;
    for (const id of this.groups) {
      const found = await chrome.tabGroups.get(id).catch(() => null);
      if (!found) this.groups.delete(id);
      else if (found.windowId === tab.windowId) group = id;
    }
    const target = await chrome.tabs.group({
      tabIds: [tab.id],
      ...(group === NONE ? {} : { groupId: group }),
    });
    this.groups.add(target);
    this.save();
    if (group === NONE)
      await chrome.tabGroups.update(target, {
        title: TITLE,
        color: "cyan",
        collapsed: false,
      });
  }

  private async refresh(id: number) {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (tab) this.see(tab);
    else this.lose(id);
  }

  private async sweep() {
    for (const tab of await chrome.tabs.query({})) this.see(tab);
  }

  private async born(tab: Tab) {
    const { id, openerTabId: opener } = tab;
    if (id === undefined || opener === undefined || !this.held(opener)) return;
    this.made.add(id);
    this.save();
    await this.join(tab).catch(() => undefined);
    this.known.set(id, await chrome.tabs.get(id).catch(() => tab));
    this.event({
      kind: "opened",
      tab: this.name(opener),
      opened: this.name(id),
      url: addressOf(tab),
    });
    this.soon();
  }

  private see(tab: Tab) {
    const { id } = tab;
    if (id === undefined) return;
    const before = this.known.has(id);
    if (this.fits(tab)) {
      this.known.set(id, tab);
      this.event(this.pageEvent(before ? "page" : "joined", tab));
    } else if (before) {
      this.known.delete(id);
      this.event({ kind: "left", tab: this.name(id) });
    }
    this.soon();
  }

  private lose(id: number) {
    if (this.made.delete(id)) this.save();
    if (this.known.delete(id)) this.event({ kind: "left", tab: this.name(id) });
    this.soon();
  }

  private soon() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.changed();
    }, 60);
  }

  private pageEvent(kind: "joined" | "page", tab: Tab): Event {
    return {
      kind,
      tab: this.name(tab.id ?? NONE),
      url: addressOf(tab),
      title: tab.title ?? "",
      loading: tab.status === "loading",
      failed: false,
      back: true,
      forward: true,
      zoom: 1,
      muted: false,
      away: false,
    };
  }
}
