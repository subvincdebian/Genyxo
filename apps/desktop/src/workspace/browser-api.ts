import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { count, isRow, rows, strings, text, type Row } from "./values.ts";
import type {
  MarkCall,
  MarkPack,
  MarkState,
  MarkWish,
  Tool,
} from "../page/mark-types.ts";
import type { Shown } from "../page/overlay.ts";
import type { Keep } from "./browser-settings.ts";

export type Area = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;
export type Spot = Readonly<{ area: Area | null; scale: number }>;
export type Permit = Readonly<{
  origin: string;
  kind: PermitKind;
  allow: boolean;
}>;
export const permitKinds = [
  "camera",
  "microphone",
  "location",
  "notifications",
  "clipboard",
  "downloads",
  "autoplay",
] as const;
export type PermitKind = (typeof permitKinds)[number];
export type PageState = Readonly<{
  url: string;
  title: string;
  loading: boolean;
  failed: boolean;
  back: boolean;
  forward: boolean;
  zoom: number;
  muted: boolean;
  away: boolean;
}>;
export type DownloadFile = Readonly<{
  id: number;
  name: string;
  state: "running" | "done" | "failed";
}>;
export type BrowserKey =
  "new" | "close" | "address" | "find" | "panel" | "palette";
export type BrowserEvent = Readonly<{ tab: string }> &
  (
    | Readonly<{ kind: "page"; page: PageState }>
    | Readonly<{ kind: "icon"; image: string | null }>
    | Readonly<{ kind: "opened"; opened: string; url: string }>
    | Readonly<{ kind: "key"; key: BrowserKey }>
    | Readonly<{ kind: "download"; file: DownloadFile }>
    | Readonly<{ kind: "refused"; name: string }>
    | Readonly<{ kind: "joined"; page: PageState }>
    | Readonly<{ kind: "left" }>
  );
export type Go =
  | Readonly<{ step: "load"; url: string }>
  | Readonly<{ step: "zoom"; factor: number }>
  | Readonly<{ step: "mute"; on: boolean }>
  | Readonly<{
      step: "back" | "forward" | "reload" | "stop" | "print" | "focus";
    }>;
export type PageView = Readonly<{
  empty: boolean;
  url: string;
  title: string;
  text: string;
  page: number;
  pages: number;
  dialog: boolean;
  drawn: boolean;
  top: number;
  height: number;
  view: number;
}>;
export type Outcome = Readonly<{
  state: "done" | "failed" | "ask" | "person";
  note: string;
}>;
export type ChromeLink = Readonly<{
  on: boolean;
  browsers: readonly string[];
  folder: string;
}>;
export type Wish = "stop" | "take" | "go";

const keys: readonly BrowserKey[] = [
  "new",
  "close",
  "address",
  "find",
  "panel",
  "palette",
];
const call = (name: string, input: Row = {}): Promise<unknown> =>
  invoke(`desktop_browser_${name}`, input);

const readChrome = (value: unknown): ChromeLink => {
  const row = isRow(value) ? value : {};
  return {
    on: row.on === true,
    browsers: strings(row.browsers),
    folder: text(row.folder),
  };
};

const readFile = (row: Row): DownloadFile => ({
  id: count(row.id),
  name: text(row.name),
  state: row.state === "done" || row.state === "failed" ? row.state : "running",
});

export function readBrowserEvent(value: unknown): BrowserEvent | null {
  if (!isRow(value)) return null;
  const tab = text(value.tab);
  if (!tab) return null;
  switch (value.kind) {
    case "left":
      return { tab, kind: "left" };
    case "joined":
    case "page":
      return {
        tab,
        kind: value.kind,
        page: {
          url: text(value.url),
          title: text(value.title),
          loading: value.loading === true,
          failed: value.failed === true,
          back: value.back === true,
          forward: value.forward === true,
          zoom: Number(value.zoom) || 1,
          muted: value.muted === true,
          away: value.away === true,
        },
      };
    case "icon": {
      const image = text(value.image);
      return {
        tab,
        kind: "icon",
        image: image.startsWith("data:image/") ? image : null,
      };
    }
    case "opened":
      return {
        tab,
        kind: "opened",
        opened: text(value.opened),
        url: text(value.url),
      };
    case "key": {
      const key = keys.find((item) => item === value.key);
      return key ? { tab, kind: "key", key } : null;
    }
    case "download":
      return isRow(value.file)
        ? { tab, kind: "download", file: readFile(value.file) }
        : null;
    case "refused":
      return { tab, kind: "refused", name: text(value.name) };
    default:
      return null;
  }
}

const wishes: readonly MarkWish[] = ["send", "close", "dictate"];
const tools: readonly Tool[] = [
  "pick",
  "step",
  "pen",
  "line",
  "arrow",
  "rect",
  "oval",
  "text",
];
function readMarks(value: unknown): MarkState {
  const row = isRow(value) ? value : {};
  return {
    on: row.on === true,
    turn: count(row.turn),
    tool: tools.find((tool) => tool === row.tool) ?? "pick",
    count: count(row.count),
    undo: row.undo === true,
    redo: row.redo === true,
    wish: wishes.find((wish) => wish === row.wish) ?? null,
  };
}

const readPermit = (row: Row): Permit | null => {
  const kind = permitKinds.find((name) => name === row.kind);
  return kind
    ? { origin: text(row.origin), kind, allow: row.allow === true }
    : null;
};

function readView(value: unknown): PageView {
  const row = isRow(value) ? value : {};
  return {
    empty: row.empty === true,
    url: text(row.url),
    title: text(row.title),
    text: text(row.text),
    page: count(row.page) || 1,
    pages: count(row.pages) || 1,
    dialog: row.dialog === true,
    drawn: row.drawn === true,
    top: count(row.top),
    height: count(row.height),
    view: count(row.view),
  };
}

export const browserApi = {
  open: (tab: string, url: string | null, keep: Keep) =>
    call("open", { tab, url, keep }),
  close: (tab: string | null) => call("close", { tab }),
  rest: async (tab: string) =>
    (await call("close", { tab, rest: true })) === true,
  place: (spots: Readonly<Record<string, Spot>>, busy: readonly string[]) =>
    call("place", { spots, busy }),
  go: (tab: string, go: Go) => call("go", { tab, go }),
  picture: async (tab: string, agent: boolean): Promise<Uint8Array> => {
    const value = await call("picture", { tab, agent });
    if (!(value instanceof ArrayBuffer)) throw new Error("picture");
    return new Uint8Array(value);
  },
  find: async (tab: string, words: string, back: boolean) =>
    (await call("find", { tab, text: words, back })) === true,
  look: async (tab: string, from: number) =>
    readView(await call("look", { tab, from })),
  show: (tab: string, state: Shown) => call("show", { tab, state }),
  hear: async (tab: string): Promise<Wish | null> => {
    const wish = await call("hear", { tab });
    return wish === "stop" || wish === "take" || wish === "go" ? wish : null;
  },
  act: async (
    tab: string,
    act: Row,
    input: Readonly<{ note: string; risk: boolean; approved: boolean }>,
  ): Promise<Outcome> => {
    const row = await call("act", { tab, act, terms: input });
    const state = isRow(row) ? row.state : "";
    return {
      state:
        state === "done" || state === "ask" || state === "person"
          ? state
          : "failed",
      note: isRow(row) ? text(row.note) : "",
    };
  },
  site: async (tab: string) => {
    const row = await call("site", { tab });
    return {
      cookies: isRow(row) ? count(row.cookies) : 0,
      permits: rows(isRow(row) ? row.permits : [], readPermit),
    };
  },
  permit: (
    tab: string,
    origin: string,
    kind: PermitKind,
    allow: boolean | null,
  ) => call("permit", { tab, origin, kind, allow }),
  trust: (hosts: readonly string[]) => call("trust", { hosts }),
  file: async (tab: string) => (await call("file", { tab })) === true,
  window: (tab: string, away: boolean) => call("window", { tab, away }),
  mark: (tab: string, input: MarkCall) => call("mark", { tab, input }),
  marks: async (tab: string, since: number) =>
    readMarks(await call("mark", { tab, input: { do: "wait", since } })),
  pack: async (tab: string) => {
    const pack = await call("mark", { tab, input: { do: "pack" } });
    if (!isRow(pack)) throw new Error("pack");
    return { pack: pack as unknown as MarkPack, parts: pack.parts };
  },
  forget: (tab: string, everything: boolean) =>
    call("forget", { tab, everything }),
  downloads: async () => rows(await call("downloads"), readFile),
  chrome: async (step: "state" | "on" | "off" | "folder") =>
    readChrome(await call("chrome", { step })),
  onChrome: async (handle: (browsers: readonly string[]) => void) => {
    if (!isTauri()) return () => {};
    return listen<unknown>("desktop:browser-chrome", ({ payload }) =>
      handle(strings(payload)),
    );
  },
  reach: async () => {
    const tab = text(await call("reach"));
    if (!tab) throw new Error("reach");
    return tab;
  },
  hold: (tabs: readonly string[]) => call("hold", { tabs }),
  folder: (file: number | null) => call("folder", { file }),
  listen: async (handle: (event: BrowserEvent) => void) => {
    if (!isTauri()) return () => {};
    return listen<unknown>("desktop:browser", ({ payload }) => {
      const event = readBrowserEvent(payload);
      if (event) handle(event);
    });
  },
};
export type BrowserApi = typeof browserApi;
