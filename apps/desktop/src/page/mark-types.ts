export const drawings = [
  "pen",
  "line",
  "arrow",
  "rect",
  "oval",
  "text",
] as const;
export type Drawing = (typeof drawings)[number];
export type Tool = "pick" | "step" | Drawing;
export type Point = Readonly<{ x: number; y: number }>;
export type Box = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;
export type Styles = Readonly<Record<string, string>>;
export type Mark = Readonly<{
  id: number;
  kind: "spot" | "area" | "step" | Drawing;
  points: readonly Point[];
  colour: string;
  width: number;
  size: number;
  text: string;
  note: string;
  element: Element | null;
  from: Styles;
  styles: Styles;
}>;
export type MarkWish = "send" | "close" | "dictate";
export type MarkState = Readonly<{
  on: boolean;
  turn: number;
  tool: Tool;
  count: number;
  undo: boolean;
  redo: boolean;
  wish: MarkWish | null;
}>;

export const markWords = [
  "hint",
  "comment",
  "what",
  "done",
  "remove",
  "dictate",
  "styles",
  "area",
  "step",
  "element",
  "text",
  "colour",
  "fontSize",
  "weight",
  "font",
  "align",
  "fill",
  "background",
  "opacity",
  "border",
  "thickness",
  "radius",
  "size",
  "width",
  "height",
  "linked",
  "padding",
  "margin",
  "top",
  "right",
  "bottom",
  "left",
  "layout",
  "direction",
  "distribution",
  "alignment",
  "gap",
  "none",
  "row",
  "column",
  "start",
  "center",
  "end",
  "between",
  "stretch",
  "justify",
  "resize",
  "type",
] as const;
export type MarkWords = Readonly<Record<(typeof markWords)[number], string>>;

export type MarkCall =
  | Readonly<{ do: "on"; words: MarkWords; calm: boolean }>
  | Readonly<{ do: "tool"; tool: Tool }>
  | Readonly<{ do: "ink"; colour: string; width: number }>
  | Readonly<{ do: "hide" | "before"; on: boolean }>
  | Readonly<{ do: "say"; text: string }>
  | Readonly<{ do: "wait"; since: number }>
  | Readonly<{ do: "off" | "undo" | "redo" | "clear" | "pack" | "packed" }>;

export type MarkFact = Readonly<{
  number: number | null;
  kind: Mark["kind"];
  note: string;
  text: string;
  box: Box;
  element: Readonly<{
    kind: string;
    name: string;
    selector: string;
    html: string;
    styles: Styles;
  }> | null;
  changes: readonly Readonly<{ name: string; from: string; to: string }>[];
}>;
export type MarkPack = Readonly<{
  url: string;
  title: string;
  view: Readonly<{ width: number; height: number }>;
  marks: readonly MarkFact[];
  probe: string;
}>;
