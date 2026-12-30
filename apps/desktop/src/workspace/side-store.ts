import { closeTab, showTab, type Side, type SideKind, type SidePlace, type SideTab } from "./side-tabs.ts";
import { identity, isRow, rows, strings, text, type Row } from "./values.ts";

export type SavedTab = Readonly<{
  kind: SideKind;
  url?: string;
  title?: string;
  ref?: string;
  form?: string;
  chat?: number;
  folder?: string;
  paths?: readonly string[];
  path?: string;
}>;
type Saved = Readonly<{
  used: number;
  open: boolean;
  pane: boolean;
  split: boolean;
  active: number;
  tabs: readonly SavedTab[];
}>;
type Room = {
  readonly id: string;
  readonly key: string;
  conversation: number | null;
  used: number;
  changed: boolean;
  lost: readonly SavedTab[];
  side: Side;
};
export type Keeper = Readonly<{
  pack: (tab: SideTab) => SavedTab | null;
  unpack: (tab: SavedTab, room: string) => SideTab | null;
  end?: (tab: SideTab) => void;
}>;
export type SideChange = (side: Side, room: string) => Side;
type SideWork = Readonly<{
  load: () => string | null;
  save: (raw: string) => void;
  roomy: () => boolean;
}>;

export const PAGES = "pages";
const KEPT = 200;
const PAUSE = 400;
const TABS = 30;
const kinds: readonly SideKind[] = [
  "files",
  "changes",
  "terminal",
  "chat",
  "tasks",
  "artifact",
  "browser",
];

function readTab(row: Row): SavedTab | null {
  const kind = kinds.find((name) => name === row.kind);
  if (!kind) return null;
  const chat = identity(row.chat);
  return {
    kind,
    ...(text(row.url) ? { url: text(row.url) } : {}),
    ...(text(row.title) ? { title: text(row.title) } : {}),
    ...(text(row.ref) ? { ref: text(row.ref) } : {}),
    ...(text(row.form) ? { form: text(row.form) } : {}),
    ...(chat ? { chat } : {}),
    ...(text(row.folder) ? { folder: text(row.folder) } : {}),
    ...(strings(row.paths).length ? { paths: strings(row.paths) } : {}),
    ...(text(row.path) ? { path: text(row.path) } : {}),
  };
}

export function readSides(raw: string | null): Map<number, Saved> {
  let value: unknown;
  try {
    value = JSON.parse(raw ?? "null");
  } catch {
    value = null;
  }
  const found = new Map<number, Saved>();
  for (const [name, row] of Object.entries(isRow(value) ? value : {})) {
    const id = identity(Number(name));
    if (!id || !isRow(row)) continue;
    const listed = rows(row.tabs, (tab) => tab).slice(0, TABS);
    const read = listed.map(readTab);
    const tabs = read.flatMap((tab) => (tab ? [tab] : []));
    const chosen = Number(row.active);
    const front = read[chosen];
    const pane =
      row.pane === true ||
      (row.open === true && text(listed[chosen]?.kind) === "activity");
    if (!tabs.length && !pane) continue;
    found.set(id, {
      used: Number(row.used) || 0,
      open: row.open === true && tabs.length > 0,
      pane,
      split: row.split === true,
      active: front ? tabs.indexOf(front) : 0,
      tabs,
    });
  }
  return found;
}

const plain: Keeper = {
  pack: ({ kind }) => ({ kind }),
  unpack: ({ kind }) => ({ id: kind, kind }),
};

export class SideStore {
  idOf: (chat: string) => number | null = () => null;
  private readonly work: SideWork;
  private readonly keepers = new Map<SideKind, Keeper>();
  private readonly rooms = new Map<string, Room>();
  private readonly listeners = new Set<() => void>();
  private place: SidePlace;
  private closed: Side;
  private now = PAGES;
  private serial = 0;
  private changes = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(work: SideWork, place: SidePlace) {
    this.work = work;
    this.place = place;
    this.closed = this.empty();
  }

  handle(kind: SideKind, keeper: Keeper) {
    this.keepers.set(kind, keeper);
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly at = (key: string | null): Side =>
    this.find(key ?? PAGES)?.side ?? this.closed;
  readonly roomOf = (key: string | null): string =>
    this.find(key ?? PAGES)?.id ?? "";
  readonly turn = () => this.changes;
  readonly home = (tab: string): string | null =>
    this.holder(tab)?.key ?? null;
  readonly near = (chat: string): Side =>
    (this.host(chat) ?? this.find(chat))?.side ?? this.closed;
  readonly resting = (
    key: string | null,
  ): readonly Readonly<{ room: string; tab: SideTab }>[] => {
    const here = this.find(key ?? PAGES);
    return [...this.rooms.values()].flatMap(({ id, side }) =>
      id === here?.id
        ? []
        : side.tabs
            .filter(({ kind }) => kind === "terminal" || kind === "browser")
            .map((tab) => ({ room: id, tab })),
    );
  };

  enter(key: string | null) {
    this.now = key ?? PAGES;
    const room = this.find(this.now) ?? this.restore(this.now);
    if (!room) return;
    room.used = Date.now();
    if (!room.side.open || room.side.tabs.length) return;
    room.side = { ...room.side, open: false };
    this.emit();
  }

  change(key: string | null, change: SideChange) {
    const room = this.make(key ?? PAGES);
    this.set(room, change(room.side, room.id));
  }

  reveal(chat: string, tab: SideTab) {
    const room = this.host(chat) ?? this.make(chat);
    this.set(room, showTab(room.side, tab));
  }

  beside(tab: string, next: SideTab): boolean {
    const room = this.holder(tab);
    if (room) this.set(room, showTab(room.side, next));
    return Boolean(room);
  }

  drop(tab: string) {
    const room = this.holder(tab);
    if (room) this.set(room, closeTab(room.side, tab));
  }

  patch(tab: string, patch: Partial<SideTab>) {
    const room = this.holder(tab);
    if (!room) return;
    this.set(room, {
      ...room.side,
      tabs: room.side.tabs.map((item) =>
        item.id === tab ? { ...item, ...patch } : item,
      ),
    });
  }

  show(tab: string) {
    const room = this.holder(tab);
    const found = room?.side.tabs.find((item) => item.id === tab);
    if (room && found) this.set(room, showTab(room.side, found));
  }

  touch(tab: string) {
    const room = this.holder(tab);
    if (!room) return;
    room.changed = true;
    this.later();
  }

  move(place: SidePlace) {
    this.place = place;
    this.closed = this.empty();
    for (const room of this.rooms.values())
      room.side = { ...room.side, at: place, wide: false };
    this.emit();
  }

  settle() {
    let bound = false;
    for (const room of this.rooms.values()) {
      if (room.conversation !== null || room.key === PAGES) continue;
      room.conversation = this.idOf(room.key);
      if (room.conversation === null) continue;
      room.changed = true;
      bound = true;
    }
    if (bound) this.later();
  }

  forget(conversation: number) {
    const gone = [...this.rooms.values()].filter(
      (room) => room.conversation === conversation,
    );
    this.leave(gone);
    const saved = readSides(this.work.load());
    if (saved.delete(conversation)) this.save(saved);
  }

  clear() {
    this.write();
    this.leave([...this.rooms.values()]);
  }

  readonly write = () => {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const rooms = [...this.rooms.values()].filter(
      (room) => room.changed && room.conversation !== null,
    );
    if (!rooms.length) return;
    const saved = readSides(this.work.load());
    for (const room of rooms) {
      room.changed = false;
      if (room.conversation === null) continue;
      const { side } = room;
      const kept = side.tabs.flatMap((tab) => {
        const packed = this.keeper(tab.kind).pack(tab);
        return packed ? [{ id: tab.id, packed }] : [];
      });
      const tabs = [...kept.map(({ packed }) => packed), ...room.lost];
      if (!tabs.length && !side.pane) saved.delete(room.conversation);
      else
        saved.set(room.conversation, {
          used: room.used,
          open: side.open,
          pane: side.pane,
          split: side.split,
          active: Math.max(
            0,
            kept.findIndex(({ id }) => id === side.active),
          ),
          tabs: tabs.slice(0, TABS),
        });
    }
    this.save(saved);
  };

  private later() {
    this.timer ??= setTimeout(this.write, PAUSE);
  }

  private save(saved: ReadonlyMap<number, Saved>) {
    const newest = [...saved].sort(([, a], [, b]) => b.used - a.used);
    this.work.save(JSON.stringify(Object.fromEntries(newest.slice(0, KEPT))));
  }

  private leave(rooms: readonly Room[]) {
    for (const room of rooms) this.rooms.delete(room.id);
    for (const { side } of rooms)
      for (const tab of side.tabs) this.keeper(tab.kind).end?.(tab);
    this.emit();
  }

  private keeper(kind: SideKind): Keeper {
    return this.keepers.get(kind) ?? plain;
  }

  private empty(): Side {
    return {
      open: false,
      pane: false,
      tabs: [],
      active: null,
      split: false,
      wide: false,
      at: this.place,
    };
  }

  private find(key: string): Room | undefined {
    const id = key === PAGES ? null : this.idOf(key);
    const rooms = [...this.rooms.values()];
    return (
      (id === null
        ? undefined
        : rooms.find((room) => room.conversation === id)) ??
      rooms.find((room) => room.key === key)
    );
  }

  private holder(tab: string): Room | undefined {
    const holds = (room: Room | undefined) =>
      room?.side.tabs.some((item) => item.id === tab);
    const here = this.find(this.now);
    return holds(here) ? here : [...this.rooms.values()].find(holds);
  }

  private host(chat: string): Room | undefined {
    const here = this.find(this.now);
    const holds = (room: Room | undefined) =>
      room?.side.tabs.some((tab) => tab.chat === chat);
    if (here && (here === this.find(chat) || holds(here))) return here;
    return [...this.rooms.values()].find(holds);
  }

  private make(key: string): Room {
    const known = this.find(key) ?? this.restore(key);
    if (known) return known;
    return this.add(key, this.empty());
  }

  private add(
    key: string,
    side: Side,
    id = this.nextId(),
    lost: readonly SavedTab[] = [],
  ): Room {
    const room: Room = {
      id,
      key,
      conversation: key === PAGES ? null : this.idOf(key),
      used: Date.now(),
      changed: false,
      lost,
      side,
    };
    this.rooms.set(id, room);
    return room;
  }

  private nextId() {
    this.serial += 1;
    return `r${this.serial}`;
  }

  private restore(key: string): Room | null {
    const conversation = key === PAGES ? null : this.idOf(key);
    const saved =
      conversation && readSides(this.work.load()).get(conversation);
    if (!saved) return null;
    const id = this.nextId();
    const lost: SavedTab[] = [];
    const tabs = saved.tabs.map((tab) => {
      const found = this.keeper(tab.kind).unpack(tab, id);
      if (!found) lost.push(tab);
      return found;
    });
    const left = tabs.flatMap((tab) => (tab ? [tab] : []));
    const active = tabs[saved.active] ?? left[0];
    const room = this.add(
      key,
      {
        ...this.empty(),
        open: saved.open && left.length > 0 && this.work.roomy(),
        pane: saved.pane,
        split: saved.split && active?.kind === "chat",
        tabs: left,
        active: active?.id ?? null,
      },
      id,
      lost,
    );
    this.emit();
    return room;
  }

  private set(room: Room, side: Side) {
    if (side === room.side) return;
    room.side = side;
    room.used = Date.now();
    room.changed = true;
    this.emit();
    this.later();
  }

  private emit() {
    this.changes += 1;
    for (const listener of this.listeners) listener();
  }
}
