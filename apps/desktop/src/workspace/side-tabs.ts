export type SideKind =
  "files" | "changes" | "terminal" | "chat" | "tasks" | "artifact" | "browser";
export const sidePlaces = ["left", "right", "top", "bottom"] as const;
export type SidePlace = (typeof sidePlaces)[number];
const placeKey = "genyxo.desktop.side-place.v1";
export const readPlace = (): SidePlace =>
  sidePlaces.find((at) => at === localStorage.getItem(placeKey)) ?? "right";
export const keepPlace = (at: SidePlace) => localStorage.setItem(placeKey, at);
export type SideTab = Readonly<{
  id: string;
  kind: SideKind;
  chat?: string;
  file?: string;
  folder?: string;
  paths?: readonly string[];
  path?: string;
}>;
export type Side = Readonly<{
  open: boolean;
  pane: boolean;
  tabs: readonly SideTab[];
  active: string | null;
  split: boolean;
  wide: boolean;
  at: SidePlace;
}>;

export const activeTab = (side: Side) =>
  side.tabs.find((tab) => tab.id === side.active);

export const shows = (side: Side, kind: SideKind) =>
  side.open && activeTab(side)?.kind === kind;

export function showTab(side: Side, tab: SideTab): Side {
  return {
    ...side,
    open: true,
    split: tab.kind === "chat" && side.split,
    tabs: side.tabs.some((item) => item.id === tab.id)
      ? side.tabs
      : [...side.tabs, tab],
    active: tab.id,
  };
}

export function newTerminal(side: Side, room = ""): SideTab {
  const used = side.tabs.flatMap((tab) =>
    tab.kind === "terminal" ? [Number(tab.id.split(":")[1])] : [],
  );
  let next = 1;
  while (used.includes(next)) next += 1;
  return {
    id: ["terminal", next, room].filter(Boolean).join(":"),
    kind: "terminal",
  };
}

export function afterClose(
  ids: readonly string[],
  active: string | null,
  id: string,
): string | null {
  if (active !== id) return active;
  const at = ids.indexOf(id);
  return ids[at + 1] ?? ids[at - 1] ?? null;
}

export function closeTab(side: Side, id: string): Side {
  const tab = side.tabs.find((item) => item.id === id);
  if (!tab) return side;
  return {
    ...side,
    tabs: side.tabs.filter((item) => item !== tab),
    wide: side.tabs.length > 1 && side.wide,
    active: afterClose(
      side.tabs.map((item) => item.id),
      side.active,
      id,
    ),
    split: tab.kind !== "chat" && side.split,
  };
}
