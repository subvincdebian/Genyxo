export type LinkState = "waiting" | "missing" | "away" | "ready";
export type FrontTab = Readonly<{
  id: string;
  title: string;
  url: string;
  shared: boolean;
  usable: boolean;
}>;
export type PanelState = Readonly<{
  link: LinkState;
  front: FrontTab | null;
  tabs: readonly FrontTab[];
  known: readonly string[];
}>;
export const emptyState: PanelState = {
  link: "waiting",
  front: null,
  tabs: [],
  known: [],
};
export const STATE = "panel:state";
export const COMMAND = "panel:command";
