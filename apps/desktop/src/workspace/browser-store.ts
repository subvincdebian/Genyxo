import type {
  Area,
  BrowserApi,
  BrowserEvent,
  BrowserKey,
  DownloadFile,
  Go,
  PageState,
  Spot,
} from "./browser-api.ts";
import type { Keep } from "./browser-settings.ts";
import { hostOf } from "./browser-address.ts";

const AWAKE = 8;
const SHORT = 2 * 60_000;
const LONG = 45 * 60_000;
export const isWeb = (url: string) => /^https?:\/\//i.test(url);

export type BrowserTabState = PageState &
  Readonly<{ icon: string | null; live: boolean; broken: boolean }>;
export type Ask = Readonly<{
  tab: string;
  what: "address" | "find";
  turn: number;
}>;
type Notes = Readonly<{
  visit: (url: string, title: string) => void;
  icon: (url: string, image: string) => void;
  keep: () => Keep;
}>;

export const emptyTab: BrowserTabState = {
  url: "",
  title: "",
  loading: false,
  failed: false,
  back: false,
  forward: false,
  zoom: 1,
  muted: false,
  away: false,
  icon: null,
  live: false,
  broken: false,
};
export const zoomSteps = [
  0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3,
] as const;
export const nextZoom = (now: number, way: 1 | -1) =>
  way === 1
    ? (zoomSteps.find((step) => step > now + 0.01) ?? now)
    : ([...zoomSteps].reverse().find((step) => step < now - 0.01) ?? now);

export class BrowserStore {
  onOpened: (tab: string, from: string) => void = () => {};
  onKey: (tab: string, key: BrowserKey) => void = () => {};
  onDownload: (file: DownloadFile) => void = () => {};
  onRefused: (name: string) => void = () => {};
  private readonly api: BrowserApi;
  private readonly notes: Notes;
  private readonly tabs = new Map<string, BrowserTabState>();
  private readonly making = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  private readonly watchers = new Set<(event: BrowserEvent) => void>();
  private serial = 0;
  private asked: Ask | null = null;
  private readonly spots = new Map<string, Spot>();
  private last: string | null = null;
  private small: string | null = null;
  private busy: readonly string[] = [];
  private readonly seen = new Map<string, number>();
  private readonly loads = new Map<string, Set<number>>();
  private placing: Promise<void> | null = null;
  private stale = false;

  constructor(api: BrowserApi, notes: Notes) {
    this.api = api;
    this.notes = notes;
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly watch = (watcher: (event: BrowserEvent) => void) => {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  };
  readonly get = (tab: string): BrowserTabState =>
    this.tabs.get(tab) ?? emptyTab;
  readonly ids = () => [...this.tabs.keys()];
  readonly front = () => this.last;
  readonly mini = () => this.small;
  readonly ask = () => this.asked;
  readonly working = (tab: string) => this.busy.includes(tab);

  newId(page: Partial<Pick<BrowserTabState, "url" | "title" | "icon">> = {}) {
    this.serial += 1;
    const id = `browser:${this.serial}`;
    this.tabs.set(id, { ...emptyTab, ...page });
    return id;
  }

  wake(tab: string): Promise<void> {
    const { url, live, loading, broken, failed } = this.get(tab);
    return !url || live || loading || broken || failed
      ? Promise.resolve()
      : this.ensure(tab);
  }

  async rest(now = Date.now(), most = AWAKE): Promise<void> {
    const awake = [...this.tabs].filter(([, { live }]) => live).length;
    const idle = [...this.tabs]
      .filter(
        ([id, { live, url, away, loading }]) =>
          live &&
          !away &&
          !loading &&
          isWeb(url) &&
          !this.spots.has(id) &&
          !this.busy.includes(id) &&
          this.small !== id &&
          !this.loads.get(id)?.size,
      )
      .map(([id]) => ({ id, age: now - (this.seen.get(id) ?? now) }))
      .sort((left, right) => right.age - left.age);
    for (const [at, { id, age }] of idle.entries())
      if (age >= LONG || (at < awake - most && age >= SHORT)) {
        const closed = await this.api.rest(id).catch(() => false);
        if (closed && this.tabs.has(id)) this.patch(id, { live: false });
      }
  }

  join(tab: string, page: Partial<PageState> = {}) {
    this.patch(tab, { ...page, live: true });
    return tab;
  }

  drop(tab: string) {
    this.patch(tab, { live: false });
    this.close(tab);
  }

  want(tab: string, what: Ask["what"]) {
    this.asked = { tab, what, turn: (this.asked?.turn ?? 0) + 1 };
    this.emit();
  }

  ensure(
    tab: string,
    url: string | null = this.get(tab).url || null,
  ): Promise<void> {
    if (this.get(tab).live) return Promise.resolve();
    const known = this.making.get(tab);
    if (known) return known;
    this.patch(tab, { loading: url !== null, broken: false });
    const made = this.api
      .open(tab, url, this.notes.keep())
      .then(
        () => {
          if (!this.tabs.has(tab)) {
            void this.api.close(tab).catch(() => {});
            return;
          }
          this.seen.set(tab, Date.now());
          this.patch(tab, { live: true });
          void this.arrange();
        },
        (error: unknown) => {
          if (this.tabs.has(tab))
            this.patch(tab, { loading: false, broken: true });
          throw error;
        },
      )
      .finally(() => this.making.delete(tab));
    this.making.set(tab, made);
    return made;
  }

  async load(tab: string, url: string) {
    if (!this.get(tab).live && !this.making.has(tab)) {
      this.patch(tab, { url });
      return this.ensure(tab, url);
    }
    await this.ensure(tab);
    await this.go(tab, { step: "load", url });
  }

  go(tab: string, go: Go) {
    return this.api.go(tab, go);
  }

  close(tab: string) {
    const { live } = this.get(tab);
    this.tabs.delete(tab);
    this.busy = this.busy.filter((item) => item !== tab);
    this.spots.delete(tab);
    this.seen.delete(tab);
    this.loads.delete(tab);
    if (this.last === tab) this.last = null;
    if (this.small === tab) this.small = null;
    if (live) void this.api.close(tab).catch(() => {});
    this.emit();
  }

  place(tab: string, area: Area | null, scale = 1) {
    this.last = tab;
    this.spots.set(tab, { area, scale });
    return this.arrange();
  }

  shrink(tab: string | null) {
    this.small = tab;
    this.emit();
  }

  picture(tab: string) {
    return this.api.picture(tab, false);
  }

  leave(tab: string) {
    this.seen.set(tab, Date.now());
    this.spots.delete(tab);
    if (this.last === tab) this.last = [...this.spots.keys()].at(-1) ?? null;
    void this.arrange();
  }

  hold(tabs: readonly string[]) {
    for (const tab of this.busy) this.seen.set(tab, Date.now());
    this.busy = tabs;
    this.emit();
    return this.arrange();
  }

  private arrange(): Promise<void> {
    this.stale = true;
    this.placing ??= this.settle().finally(() => {
      this.placing = null;
    });
    return this.placing;
  }

  private async settle() {
    while (this.stale) {
      this.stale = false;
      await this.api
        .place(Object.fromEntries(this.spots), this.busy)
        .catch(() => undefined);
    }
  }

  readonly receive = (event: BrowserEvent) => {
    switch (event.kind) {
      case "page": {
        const before = this.get(event.tab);
        const { page } = event;
        if (!this.tabs.has(event.tab)) return;
        const url = page.url === "about:blank" ? "" : page.url;
        const moved = url !== before.url;
        this.patch(event.tab, {
          ...page,
          url,
          ...(moved && hostOf(url) !== hostOf(before.url)
            ? { icon: null }
            : {}),
        });
        if (
          url &&
          !page.loading &&
          !page.failed &&
          (moved || before.loading || page.title !== before.title)
        )
          this.notes.visit(url, page.title);
        break;
      }
      case "icon":
        if (!this.tabs.has(event.tab)) return;
        this.patch(event.tab, { icon: event.image });
        if (event.image) this.notes.icon(this.get(event.tab).url, event.image);
        break;
      case "joined":
        this.join(event.tab, event.page);
        break;
      case "left":
        if (!this.tabs.has(event.tab)) return;
        this.drop(event.tab);
        break;
      case "opened":
        this.tabs.set(event.opened, {
          ...emptyTab,
          url: event.url === "about:blank" ? "" : event.url,
          live: true,
          loading: true,
        });
        this.emit();
        this.onOpened(event.opened, event.tab);
        break;
      case "key":
        this.onKey(event.tab, event.key);
        break;
      case "download": {
        const { id, state } = event.file;
        const loads = this.loads.get(event.tab) ?? new Set<number>();
        if (state === "running") loads.add(id);
        else loads.delete(id);
        this.loads.set(event.tab, loads);
        this.onDownload(event.file);
        break;
      }
      case "refused":
        this.onRefused(event.name);
        break;
      default:
        event satisfies never;
    }
    for (const watcher of this.watchers) watcher(event);
  };

  private patch(tab: string, patch: Partial<BrowserTabState>) {
    this.tabs.set(tab, { ...this.get(tab), ...patch });
    this.emit();
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}
