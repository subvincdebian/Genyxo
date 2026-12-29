import {
  boxAround,
  freeId,
  itemBox,
  pageOffset,
  type Box,
  type Canvas,
  type CanvasItem,
  type CanvasPage,
} from "@genyxo/contracts/canvas-core";

export type View = Readonly<{ x: number; y: number; zoom: number }>;
export type Spot = Readonly<{ x: number; y: number }>;
export type Corner = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export type Guide = Readonly<{
  way: "x" | "y";
  at: number;
  from: number;
  to: number;
}>;
export type Side = "left" | "center" | "right" | "top" | "middle" | "bottom";
export const corners: readonly Corner[] = [
  "n",
  "e",
  "s",
  "w",
  "nw",
  "ne",
  "se",
  "sw",
];
export const LEAST = 16;
export const zoomOf = (value: number) => Math.max(0.08, Math.min(6, value));

export function zoomAt(view: View, at: Spot, zoom: number): View {
  const next = zoomOf(zoom);
  const rate = next / view.zoom;
  return {
    zoom: next,
    x: at.x - (at.x - view.x) * rate,
    y: at.y - (at.y - view.y) * rate,
  };
}
export function fitView(
  around: Box,
  width: number,
  height: number,
  most = 1,
): View {
  const [left, top, right, bottom] = [32, 40, 32, 76];
  const zoom = zoomOf(
    Math.min(
      most,
      (width - left - right) / Math.max(1, around.w),
      (height - top - bottom) / Math.max(1, around.h),
    ),
  );
  return {
    zoom,
    x: left + (width - left - right - around.w * zoom) / 2 - around.x * zoom,
    y: top + (height - top - bottom - around.h * zoom) / 2 - around.y * zoom,
  };
}

const offset = (canvas: Canvas, page: number) =>
  canvas.kind === "design" ? pageOffset(canvas.pages, page) : 0;
export const toWorld = (canvas: Canvas): readonly CanvasItem[] =>
  canvas.kind === "board"
    ? canvas.items
    : canvas.items.map((item) => {
        const x = offset(canvas, item.page);
        return x ? { ...item, x: item.x + x } : item;
      });

export function pageUnder(pages: readonly CanvasPage[], x: number): number {
  let best = 0;
  let least = Infinity;
  pages.forEach(({ width }, at) => {
    const left = pageOffset(pages, at);
    const far = x < left ? left - x : x > left + width ? x - left - width : 0;
    if (far < least) {
      least = far;
      best = at;
    }
  });
  return best;
}
export function fromWorld(canvas: Canvas, item: CanvasItem): CanvasItem {
  if (canvas.kind === "board" || item.kind === "arrow") return item;
  const own = itemBox(item, () => undefined);
  const page = pageUnder(canvas.pages, own.x + own.w / 2);
  return { ...item, page, x: item.x - offset(canvas, page) };
}

export const finder = (items: readonly CanvasItem[]) => {
  const map = new Map(items.map((item) => [item.id, item]));
  return (id: string) => map.get(id);
};
const round = (value: number) => Math.round(value);

export const touching = (one: Box, two: Box) =>
  one.x <= two.x + two.w &&
  two.x <= one.x + one.w &&
  one.y <= two.y + two.h &&
  two.y <= one.y + one.h;

export function snap(
  moving: Box,
  still: readonly Box[],
  reach: number,
): Readonly<{ dx: number; dy: number; guides: readonly Guide[] }> {
  const guides: Guide[] = [];
  const along = (way: "x" | "y") => {
    const [size, other, length] =
      way === "x" ? (["w", "y", "h"] as const) : (["h", "x", "w"] as const);
    const lines = (box: Box) => [
      box[way],
      box[way] + box[size] / 2,
      box[way] + box[size],
    ];
    let best: Readonly<{ far: number; at: number; box: Box }> | null = null;
    for (const box of still)
      for (const line of lines(box))
        for (const own of lines(moving)) {
          const far = line - own;
          if (
            Math.abs(far) <= reach &&
            (!best || Math.abs(far) < Math.abs(best.far) - 0.01)
          )
            best = { far, at: line, box };
        }
    if (!best) return 0;
    const { box, at, far } = best;
    guides.push({
      way,
      at,
      from: Math.min(box[other], moving[other]),
      to: Math.max(box[other] + box[length], moving[other] + moving[length]),
    });
    return far;
  };
  return { dx: along("x"), dy: along("y"), guides };
}

export function resized(
  item: Box,
  corner: Corner,
  dx: number,
  dy: number,
  keep: boolean,
): Box {
  const [west, east] = [corner.includes("w"), corner.includes("e")];
  const [north, south] = [corner.includes("n"), corner.includes("s")];
  let w = Math.max(LEAST, item.w + (east ? dx : west ? -dx : 0));
  let h = Math.max(LEAST, item.h + (south ? dy : north ? -dy : 0));
  if (keep && corner.length === 2 && item.w && item.h) {
    const rate = Math.max(w / item.w, h / item.h);
    w = item.w * rate;
    h = item.h * rate;
  }
  return {
    x: round(west ? item.x + item.w - w : item.x),
    y: round(north ? item.y + item.h - h : item.y),
    w: round(w),
    h: round(h),
  };
}

export function without(
  items: readonly CanvasItem[],
  gone: ReadonlySet<string>,
): readonly CanvasItem[] {
  return items.filter(
    ({ id, from, to }) => !gone.has(id) && !gone.has(from) && !gone.has(to),
  );
}

export function copies(
  items: readonly CanvasItem[],
  chosen: readonly CanvasItem[],
  shift: number,
): Readonly<{ items: readonly CanvasItem[]; ids: readonly string[] }> {
  const names = new Map<string, string>();
  const made: CanvasItem[] = [];
  const ordered = [
    ...chosen.filter(({ kind }) => kind !== "arrow"),
    ...chosen.filter(({ kind }) => kind === "arrow"),
  ];
  for (const item of ordered) {
    if (item.kind === "arrow" && !(names.has(item.from) && names.has(item.to)))
      continue;
    const id = freeId([...items, ...made]);
    names.set(item.id, id);
    made.push({
      ...item,
      id,
      x: item.x + shift,
      y: item.y + shift,
      from: names.get(item.from) ?? "",
      to: names.get(item.to) ?? "",
    });
  }
  return { items: [...items, ...made], ids: made.map(({ id }) => id) };
}

export function reorder(
  items: readonly CanvasItem[],
  chosen: ReadonlySet<string>,
  front: boolean,
): readonly CanvasItem[] {
  const own = items.filter(({ id }) => chosen.has(id));
  const rest = items.filter(({ id }) => !chosen.has(id));
  return front ? [...rest, ...own] : [...own, ...rest];
}

export function aligned(
  items: readonly CanvasItem[],
  chosen: ReadonlySet<string>,
  side: Side,
): readonly CanvasItem[] {
  const find = finder(items);
  const own = items.filter(
    ({ id, kind }) => chosen.has(id) && kind !== "arrow",
  );
  const around = boxAround(own.map((item) => itemBox(item, find)));
  return items.map((item) => {
    if (!chosen.has(item.id) || item.kind === "arrow") return item;
    const box = itemBox(item, find);
    const x =
      side === "left"
        ? around.x
        : side === "center"
          ? around.x + (around.w - box.w) / 2
          : side === "right"
            ? around.x + around.w - box.w
            : box.x;
    const y =
      side === "top"
        ? around.y
        : side === "middle"
          ? around.y + (around.h - box.h) / 2
          : side === "bottom"
            ? around.y + around.h - box.h
            : box.y;
    return {
      ...item,
      x: round(item.x + x - box.x),
      y: round(item.y + y - box.y),
    };
  });
}
