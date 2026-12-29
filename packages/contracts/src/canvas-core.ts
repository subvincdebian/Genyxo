import { contrastOf } from "./slides-core.ts";
import {
  near,
  pathMark,
  rectMark,
  textMark,
  wrapText,
  type Measure,
  type Scene,
  type SceneMark,
  type SceneWeight,
} from "./scene-core.ts";

export type CanvasKind = "board" | "design";
export const itemKinds = [
  "note",
  "box",
  "oval",
  "diamond",
  "text",
  "image",
  "pen",
  "arrow",
] as const;
export type ItemKind = (typeof itemKinds)[number];
export const canvasColours = [
  "white",
  "gray",
  "yellow",
  "orange",
  "red",
  "pink",
  "purple",
  "blue",
  "green",
  "black",
] as const;
export type CanvasColour = (typeof canvasColours)[number];
export const itemWeights = ["light", "regular", "bold", "heavy"] as const;
export type ItemWeight = (typeof itemWeights)[number];
export const itemAligns = ["left", "center", "right"] as const;
export type ItemAlign = (typeof itemAligns)[number];
export type Point = readonly [number, number];
export type CanvasItem = Readonly<{
  id: string;
  kind: ItemKind;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  ink: string;
  line: string;
  size: number;
  weight: ItemWeight;
  align: ItemAlign;
  radius: number;
  text: string;
  url: string;
  points: readonly Point[];
  from: string;
  to: string;
}>;
export type CanvasPage = Readonly<{
  name: string;
  width: number;
  height: number;
  background: string;
}>;
export type Canvas = Readonly<{
  kind: CanvasKind;
  pages: readonly CanvasPage[];
  items: readonly CanvasItem[];
}>;
export type CanvasPaint = Readonly<{
  background: string;
  ink: string;
  muted: string;
  colours: Readonly<Record<CanvasColour, string>>;
  inks: Readonly<Record<CanvasColour, string>>;
}>;
export type Box = Readonly<{ x: number; y: number; w: number; h: number }>;

export const lightCanvas: CanvasPaint = {
  background: "#ffffff",
  ink: "#16201c",
  muted: "#7c8783",
  colours: {
    white: "#ffffff",
    gray: "#e8ecea",
    yellow: "#ffedaa",
    orange: "#ffd8b5",
    red: "#ffcdc8",
    pink: "#fcd2e5",
    purple: "#e3d8fb",
    blue: "#cfe4fd",
    green: "#cdeed6",
    black: "#16201c",
  },
  inks: {
    white: "#ffffff",
    gray: "#5f6b66",
    yellow: "#8a6100",
    orange: "#b04a00",
    red: "#c4291c",
    pink: "#b8256e",
    purple: "#6b3fd4",
    blue: "#1463c4",
    green: "#12743a",
    black: "#16201c",
  },
};
export const darkCanvas: CanvasPaint = {
  background: "#141616",
  ink: "#f3f5f4",
  muted: "#87918d",
  colours: {
    white: "#262b2a",
    gray: "#343a38",
    yellow: "#5b4a15",
    orange: "#643f1e",
    red: "#66302c",
    pink: "#602f48",
    purple: "#46366d",
    blue: "#23466f",
    green: "#22543a",
    black: "#e6ebe9",
  },
  inks: {
    white: "#262b2a",
    gray: "#a5afab",
    yellow: "#f0c64b",
    orange: "#f5a362",
    red: "#f58a82",
    pink: "#f08ab8",
    purple: "#b9a0f7",
    blue: "#7fb4f7",
    green: "#6fd295",
    black: "#e6ebe9",
  },
};

export const MAX_ITEMS = 1_500;
export const MAX_PAGES = 30;
export const PAGE_GAP = 96;
const FREE = "none";
const starts: Readonly<
  Record<
    ItemKind,
    Pick<CanvasItem, "w" | "h" | "fill" | "size" | "align" | "radius">
  >
> = {
  note: { w: 200, h: 160, fill: "yellow", size: 16, align: "left", radius: 10 },
  box: { w: 200, h: 96, fill: "white", size: 16, align: "center", radius: 12 },
  oval: { w: 180, h: 110, fill: "white", size: 16, align: "center", radius: 0 },
  diamond: {
    w: 190,
    h: 130,
    fill: "white",
    size: 16,
    align: "center",
    radius: 0,
  },
  text: { w: 260, h: 32, fill: FREE, size: 20, align: "left", radius: 0 },
  image: {
    w: 320,
    h: 220,
    fill: "gray",
    size: 14,
    align: "center",
    radius: 10,
  },
  pen: { w: 0, h: 0, fill: FREE, size: 0, align: "left", radius: 0 },
  arrow: { w: 0, h: 0, fill: FREE, size: 14, align: "center", radius: 0 },
};
const outlined = new Set<ItemKind>(["box", "oval", "diamond"]);

export const makeItem = (
  kind: ItemKind,
  own: Partial<CanvasItem> & Pick<CanvasItem, "id">,
  design = false,
): CanvasItem => ({
  kind,
  page: 0,
  x: 0,
  y: 0,
  ink: "",
  line: design ? FREE : "",
  weight: "regular",
  text: "",
  url: "",
  points: [],
  from: "",
  to: "",
  ...starts[kind],
  ...own,
});

export const freeId = (items: readonly CanvasItem[], start = "i"): string => {
  const known = new Set(items.map(({ id }) => id));
  let at = items.length + 1;
  while (known.has(`${start}${at}`)) at += 1;
  return `${start}${at}`;
};

export const isColour = (value: string) =>
  value === FREE ||
  canvasColours.some((name) => name === value) ||
  /^#[\da-f]{6}$/i.test(value);
const readColour = (value: string | undefined, rest: string) => {
  const own = value?.toLowerCase() ?? "";
  const full = /^#[\da-f]{3}$/.test(own)
    ? own.replace(/[\da-f]/g, (char) => char + char)
    : own;
  return isColour(full) ? full : rest;
};
const bounded = (
  value: string | undefined,
  rest: number,
  low: number,
  high: number,
) => {
  const own = Number(value);
  return value !== undefined && value !== "" && Number.isFinite(own)
    ? Math.max(low, Math.min(high, own))
    : rest;
};

function readFacts(source: string): readonly [Map<string, string>, string] {
  const facts = new Map<string, string>();
  let rest = source.trim();
  for (;;) {
    const own =
      /^(\w+)=(?:"([^"]*)"|(#?[^\s:]*(?::\/\/\S*|:[^\s,;]*[,;]\S*)?))\s*/.exec(
        rest,
      );
    if (!own) break;
    facts.set(own[1].toLowerCase(), own[2] ?? own[3] ?? "");
    rest = rest.slice(own[0].length);
  }
  return [
    facts,
    rest
      .replace(/^:\s?/, "")
      .replace(/\\(n|\\)/g, (_, char: string) => (char === "n" ? "\n" : "\\")),
  ];
}

const blankPage = (kind: CanvasKind): CanvasPage =>
  kind === "board"
    ? { name: "", width: 0, height: 0, background: "" }
    : { name: "", width: 1080, height: 1080, background: "#ffffff" };

type Loose = { item: CanvasItem; placed: boolean };

export function parseCanvas(source: string, kind: CanvasKind): Canvas {
  const pages: CanvasPage[] = kind === "board" ? [blankPage(kind)] : [];
  const found: Loose[] = [];
  const ids = new Set<string>();
  for (const raw of source.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const page =
      /^%%\s*page\s+(\d+)\s*[x×х*]\s*(\d+)(?:\s+(#[\da-f]{3,6}))?\s*(.*)$/i.exec(
        line,
      );
    if (page) {
      if (kind === "design" && pages.length < MAX_PAGES)
        pages.push({
          width: bounded(page[1], 1080, 16, 8_000),
          height: bounded(page[2], 1080, 16, 8_000),
          background: readColour(page[3], "#ffffff"),
          name: page[4].slice(0, 80),
        });
      continue;
    }
    const short =
      /^arrow\s+([\w-]+)\s*(?:-*>|→)\s*([\w-]+)\s*(?::\s*(.*))?$/.exec(line);
    const own = /^([a-z]+)\s+([\w-]+)(?=[\s:]|$)\s*(.*)$/i.exec(line);
    const type = itemKinds.find((name) => name === own?.[1].toLowerCase());
    if (!own || !type || found.length >= MAX_ITEMS) continue;
    const [facts, text] = short
      ? [
          new Map([
            ["from", short[1]],
            ["to", short[2]],
          ]),
          short[3] ?? "",
        ]
      : readFacts(own[3]);
    let id = short ? `${short[1]}-${short[2]}` : own[2];
    for (let copy = 2; ids.has(id); copy += 1) id = `${own[2]}-${copy}`;
    ids.add(id);
    if (!pages.length) pages.push(blankPage(kind));
    const rest = starts[type];
    const points = (facts.get("points") ?? "")
      .split(";")
      .map((pair) => pair.split(",").map(Number))
      .filter((pair) => pair.length === 2 && pair.every(Number.isFinite))
      .slice(0, 2_000)
      .map(([x, y]): Point => [x, y]);
    const size = bounded(facts.get("size"), rest.size, 6, 600);
    found.push({
      placed: facts.has("x") && facts.has("y"),
      item: makeItem(
        type,
        {
          id,
          page: pages.length - 1,
          x: bounded(facts.get("x"), 0, -50_000, 50_000),
          y: bounded(facts.get("y"), 0, -50_000, 50_000),
          w: bounded(facts.get("w"), rest.w, type === "pen" ? 0 : 8, 20_000),
          h: bounded(
            facts.get("h"),
            type === "text" ? Math.ceil(size * 1.35) : rest.h,
            type === "pen" ? 0 : 8,
            20_000,
          ),
          fill: readColour(facts.get("fill"), rest.fill),
          ink: readColour(facts.get("ink"), ""),
          line: readColour(facts.get("line"), kind === "design" ? FREE : ""),
          size,
          weight:
            itemWeights.find((name) => name === facts.get("weight")) ??
            "regular",
          align:
            itemAligns.find((name) => name === facts.get("align")) ??
            rest.align,
          radius: bounded(facts.get("radius"), rest.radius, 0, 4_000),
          text: text.slice(0, 8_000),
          url: /^(?:\/api\/|data:image\/)/.test(facts.get("url") ?? "")
            ? (facts.get("url") ?? "")
            : "",
          points,
          from: facts.get("from") ?? "",
          to: facts.get("to") ?? "",
        },
        kind === "design",
      ),
    });
  }
  if (!pages.length) return { kind, pages, items: [] };
  const known = new Set(
    found
      .filter(({ item }) => item.kind !== "arrow")
      .map(({ item }) => item.id),
  );
  const valid = found.filter(({ item }) =>
    item.kind === "arrow"
      ? known.has(item.from) && known.has(item.to) && item.from !== item.to
      : item.kind === "pen"
        ? item.points.length > 1
        : true,
  );
  return { kind, pages, items: arrange(valid, kind) };
}

function arrange(found: readonly Loose[], kind: CanvasKind): CanvasItem[] {
  const loose = found.filter(
    ({ item, placed }) =>
      !placed && item.kind !== "arrow" && item.kind !== "pen",
  );
  if (!loose.length) return found.map(({ item }) => item);
  const spots = new Map<string, Point>();
  if (kind === "design") {
    const ends = new Map<number, number>();
    for (const { item, placed } of found)
      if (placed)
        ends.set(
          item.page,
          Math.max(ends.get(item.page) ?? 0, item.y + item.h),
        );
    for (const { item } of loose) {
      const y = (ends.get(item.page) ?? 40) + 24;
      spots.set(item.id, [64, y]);
      ends.set(item.page, y + item.h);
    }
  } else {
    const top = Math.max(
      0,
      ...found
        .filter(({ placed }) => placed)
        .map(({ item }) => item.y + item.h + 80),
    );
    const names = new Set(loose.map(({ item }) => item.id));
    const links = found
      .filter(
        ({ item }) =>
          item.kind === "arrow" && names.has(item.from) && names.has(item.to),
      )
      .map(({ item }) => item);
    const ranks = new Map(loose.map(({ item }) => [item.id, 0]));
    for (
      let turn = 0;
      links.length && turn < Math.min(loose.length, 60);
      turn += 1
    ) {
      let moved = false;
      for (const { from, to } of links) {
        const next = (ranks.get(from) ?? 0) + 1;
        if (next > (ranks.get(to) ?? 0) && next < loose.length) {
          ranks.set(to, next);
          moved = true;
        }
      }
      if (!moved) break;
    }
    const linked = new Set(links.flatMap(({ from, to }) => [from, to]));
    const levels = [
      ...new Set([...linked].map((id) => ranks.get(id) ?? 0)),
    ].sort((a, b) => a - b);
    const columns = levels.map((level) =>
      loose
        .map(({ item }) => item)
        .filter(({ id }) => linked.has(id) && ranks.get(id) === level),
    );
    const down = columns.length > 3;
    const deep = ({ w, h }: CanvasItem) => (down ? h : w);
    const wide = ({ w, h }: CanvasItem) => (down ? w : h);
    const middles = new Map<string, number>();
    for (const column of columns) {
      let at =
        (40 - column.reduce((sum, item) => sum + wide(item) + 40, 0)) / 2;
      for (const item of column) {
        middles.set(item.id, at + wide(item) / 2);
        at += wide(item) + 40;
      }
    }
    const places = new Map(
      columns.flatMap((column, at) => column.map(({ id }) => [id, at])),
    );
    columns.forEach((column, at) => {
      for (const { from, to } of links) {
        const ends = [from, to].map((id) => places.get(id) ?? 0);
        if (at <= Math.min(...ends) || at >= Math.max(...ends)) continue;
        const [first, last] = [from, to].map((id) => middles.get(id) ?? 0);
        const way =
          first +
          ((last - first) * (at - ends[0])) / Math.max(1, ends[1] - ends[0]);
        const clear = (items: readonly CanvasItem[], side: number) => {
          let edge = way + side * 28;
          for (const item of items) {
            const own = middles.get(item.id) ?? 0;
            const next = edge + (side * wide(item)) / 2;
            const middle = side > 0 ? Math.max(own, next) : Math.min(own, next);
            middles.set(item.id, middle);
            edge = middle + side * (wide(item) / 2 + 40);
          }
        };
        const before = (item: CanvasItem) => (middles.get(item.id) ?? 0) < way;
        clear(column.filter(before).reverse(), -1);
        clear(
          column.filter((item) => !before(item)),
          1,
        );
      }
    });
    const sides = columns
      .flat()
      .map((item) => [middles.get(item.id) ?? 0, wide(item) / 2] as const);
    const least = Math.min(...sides.map(([middle, half]) => middle - half));
    let along = 0;
    for (const column of columns) {
      const size = Math.max(...column.map(deep));
      for (const item of column) {
        const main = along + (size - deep(item)) / 2;
        const cross = (middles.get(item.id) ?? 0) - wide(item) / 2 - least;
        spots.set(item.id, down ? [cross, top + main] : [main, top + cross]);
      }
      along += size + (down ? 80 : 120);
    }
    const most = !columns.length
      ? 0
      : down
        ? along - 80
        : Math.max(...sides.map(([middle, half]) => middle + half)) - least;
    const others = loose
      .map(({ item }) => item)
      .filter(({ id }) => !linked.has(id));
    const across = Math.max(1, Math.ceil(Math.sqrt(others.length * 1.4)));
    let y = top + (most ? most + 80 : 0);
    for (let at = 0; at < others.length; at += across) {
      const row = others.slice(at, at + across);
      let left = 0;
      for (const item of row) {
        spots.set(item.id, [left, y]);
        left += item.w + 32;
      }
      y += Math.max(...row.map(({ h }) => h)) + 32;
    }
  }
  return found.map(({ item }) => {
    const spot = spots.get(item.id);
    return spot
      ? { ...item, x: Math.round(spot[0]), y: Math.round(spot[1]) }
      : item;
  });
}

export function writeItem(item: CanvasItem, design: boolean): string {
  const { kind, id, text } = item;
  const rest = makeItem(kind, { id }, design);
  const facts: string[] = [];
  const put = (
    name: string,
    value: string | number,
    plain: string | number,
  ) => {
    if (value !== plain) facts.push(`${name}=${value}`);
  };
  if (kind === "arrow") facts.push(`from=${item.from}`, `to=${item.to}`);
  else
    facts.push(
      ...(["x", "y", "w", "h"] as const).map(
        (name) => `${name}=${near(item[name])}`,
      ),
    );
  put("fill", item.fill, rest.fill);
  put("ink", item.ink, rest.ink);
  put("line", item.line, rest.line);
  put("size", item.size, rest.size);
  put("weight", item.weight, rest.weight);
  put("align", item.align, rest.align);
  put("radius", item.radius, rest.radius);
  if (item.points.length)
    facts.push(
      `points=${item.points.map(([x, y]) => `${near(x)},${near(y)}`).join(";")}`,
    );
  if (item.url) facts.push(`url="${item.url}"`);
  const words = text.replaceAll("\\", "\\\\").replaceAll("\n", "\\n");
  return `${kind} ${id} ${facts.join(" ")}${words ? ` : ${words}` : ""}`;
}

export function writeCanvas({ kind, pages, items }: Canvas): string {
  if (kind === "board")
    return items.map((item) => writeItem(item, false)).join("\n");
  return pages
    .map(({ width, height, background, name }, at) =>
      [
        `%% page ${width}x${height} ${background} ${name.replace(/\s+/g, " ")}`.trim(),
        ...items
          .filter(({ page }) => page === at)
          .map((item) => writeItem(item, true)),
      ].join("\n"),
    )
    .join("\n\n");
}

export const inkOn = (background: string) =>
  contrastOf(background, "#ffffff") >= contrastOf(background, "#16201c")
    ? "#ffffff"
    : "#16201c";
export const colourOf = (value: string, paint: CanvasPaint): string | null => {
  if (!value || value === FREE) return null;
  const name = canvasColours.find((own) => own === value);
  return name ? paint.colours[name] : value;
};
export const inkOf = (value: string, paint: CanvasPaint): string | null => {
  const name = canvasColours.find((own) => own === value);
  return name ? paint.inks[name] : colourOf(value, paint);
};
const weights: Readonly<Record<ItemWeight, SceneWeight>> = {
  light: 300,
  regular: 400,
  bold: 600,
  heavy: 800,
};

export type TextBlock = Readonly<{
  lines: readonly string[];
  size: number;
  leading: number;
  top: number;
  padX: number;
  padY: number;
  ink: string;
}>;
export const leadingOf = (size: number) =>
  size >= 40 ? 1.12 : size >= 24 ? 1.22 : 1.35;

export function textBlock(
  item: CanvasItem,
  paint: CanvasPaint,
  measure: Measure,
  behind: string,
): TextBlock {
  const { kind, w, h, text } = item;
  const [padX, padY] =
    kind === "text"
      ? [0, 0]
      : kind === "oval"
        ? [w * 0.15, h * 0.12]
        : kind === "diamond"
          ? [w * 0.22, h * 0.2]
          : [Math.min(16, w * 0.12), Math.min(14, h * 0.14)];
  const fill = colourOf(item.fill, paint);
  const ink = inkOf(item.ink, paint) ?? (fill ? inkOn(fill) : inkOn(behind));
  const wide = Math.max(4, w - padX * 2);
  const tall = Math.max(4, h - padY * 2);
  const weight = weights[item.weight];
  let size = item.size;
  let lines = wrapText(text, wide, size, weight, measure);
  if (kind !== "text")
    while (
      size > Math.max(8, item.size * 0.55) &&
      lines.length * size * leadingOf(size) > tall
    ) {
      size *= 0.94;
      lines = wrapText(text, wide, size, weight, measure);
    }
  const leading = size * leadingOf(size);
  const height = lines.length * leading;
  return {
    lines,
    size,
    leading,
    padX,
    padY,
    ink,
    top: outlined.has(kind) || kind === "image" ? (h - height) / 2 : padY,
  };
}

const spline = (points: readonly Point[], x: number, y: number) => {
  const at = ([px, py]: Point) => `${near(px + x)} ${near(py + y)}`;
  const [first, ...rest] = points;
  if (rest.length < 2)
    return `M${at(first)}${rest.map((point) => `L${at(point)}`).join("")}`;
  const parts = rest
    .slice(0, -1)
    .map((point, index) => {
      const next = rest[index + 1];
      return `Q${at(point)} ${at([(point[0] + next[0]) / 2, (point[1] + next[1]) / 2])}`;
    })
    .join("");
  return `M${at(first)}${parts}L${at(rest[rest.length - 1])}`;
};

export type ArrowShape = Readonly<{ d: string; head: string; middle: Point }>;
export function arrowShape(from: Box, to: Box, bend = 0): ArrowShape {
  const [ax, ay] = [from.x + from.w / 2, from.y + from.h / 2];
  const [bx, by] = [to.x + to.w / 2, to.y + to.h / 2];
  const gapX = Math.max(to.x - (from.x + from.w), from.x - (to.x + to.w));
  const gapY = Math.max(to.y - (from.y + from.h), from.y - (to.y + to.h));
  const flat = gapX >= gapY;
  const way = flat ? Math.sign(bx - ax) || 1 : Math.sign(by - ay) || 1;
  const start: Point = flat
    ? [ax + (way * from.w) / 2 + way * 4, ay + bend]
    : [ax + bend, ay + (way * from.h) / 2 + way * 4];
  const end: Point = flat
    ? [bx - (way * to.w) / 2 - way * 6, by + bend]
    : [bx + bend, by - (way * to.h) / 2 - way * 6];
  const reach = Math.max(
    24,
    Math.abs(flat ? end[0] - start[0] : end[1] - start[1]) / 2,
  );
  const one: Point = flat
    ? [start[0] + way * reach, start[1]]
    : [start[0], start[1] + way * reach];
  const two: Point = flat
    ? [end[0] - way * reach, end[1]]
    : [end[0], end[1] - way * reach];
  const at = ([x, y]: Point) => `${near(x)} ${near(y)}`;
  const wing = (side: number): Point =>
    flat
      ? [end[0] - way * 9, end[1] + side * 6]
      : [end[0] + side * 6, end[1] - way * 9];
  return {
    d: `M${at(start)}C${at(one)} ${at(two)} ${at(end)}`,
    head: `M${at(wing(-1))}L${at(end)}L${at(wing(1))}`,
    middle: [
      (start[0] + 3 * one[0] + 3 * two[0] + end[0]) / 8,
      (start[1] + 3 * one[1] + 3 * two[1] + end[1]) / 8,
    ],
  };
}

export const pageOffset = (
  pages: readonly CanvasPage[],
  page: number,
): number =>
  pages.slice(0, page).reduce((sum, { width }) => sum + width + PAGE_GAP, 0);

export function itemMarks(
  item: CanvasItem,
  paint: CanvasPaint,
  measure: Measure,
  options: Readonly<{
    behind: string;
    find: (id: string) => CanvasItem | undefined;
    twin?: boolean;
    hideText?: boolean;
  }>,
): SceneMark[] {
  const { kind, x, y, w, h } = item;
  const { behind } = options;
  const marks: SceneMark[] = [];
  if (kind === "arrow") {
    const from = options.find(item.from);
    const to = options.find(item.to);
    if (!from || !to) return [];
    const { d, head, middle } = arrowShape(from, to, options.twin ? 10 : 0);
    const stroke = inkOf(item.line, paint) ?? paint.muted;
    marks.push(
      pathMark(d, { stroke, line: 2 }),
      pathMark(head, { stroke, line: 2 }),
    );
    if (item.text && !options.hideText) {
      const text = item.text.replace(/\s+/g, " ");
      const wide = measure(text, item.size, 400) + 14;
      marks.push(
        rectMark(
          middle[0] - wide / 2,
          middle[1] - item.size * 0.8,
          wide,
          item.size * 1.6,
          behind,
          6,
        ),
        textMark(
          middle[0],
          middle[1] + item.size * 0.35,
          text,
          item.size,
          inkOf(item.ink, paint) ?? inkOn(behind),
          "middle",
        ),
      );
    }
    return marks;
  }
  if (kind === "pen")
    return [
      pathMark(spline(item.points, x, y), {
        stroke: inkOf(item.line, paint) ?? paint.ink,
        line: 3,
      }),
    ];
  const fill = colourOf(item.fill, paint);
  const stroke =
    item.line === FREE
      ? null
      : (inkOf(item.line, paint) ??
        (outlined.has(kind) && item.fill === "white" ? paint.muted : null));
  if (kind === "image" && item.url)
    marks.push({
      kind: "image",
      x,
      y,
      width: w,
      height: h,
      radius: Math.min(item.radius, w / 2, h / 2),
      url: item.url,
    });
  else if (kind === "oval" || kind === "diamond") {
    if (fill || stroke)
      marks.push(
        pathMark(
          kind === "oval"
            ? `M${near(x)} ${near(y + h / 2)}A${near(w / 2)} ${near(h / 2)} 0 1 1 ${near(x + w)} ${near(y + h / 2)}A${near(w / 2)} ${near(h / 2)} 0 1 1 ${near(x)} ${near(y + h / 2)}Z`
            : `M${near(x + w / 2)} ${near(y)}L${near(x + w)} ${near(y + h / 2)}L${near(x + w / 2)} ${near(y + h)}L${near(x)} ${near(y + h / 2)}Z`,
          {
            ...(fill ? { fill } : {}),
            ...(stroke ? { stroke, line: 1.5 } : {}),
          },
        ),
      );
  } else if (fill || stroke)
    marks.push(
      rectMark(
        x,
        y,
        w,
        h,
        fill,
        Math.min(item.radius, w / 2, h / 2),
        stroke,
        1.5,
      ),
    );
  if (!item.text || options.hideText || (kind === "image" && item.url))
    return marks;
  const block = textBlock(item, paint, measure, behind);
  const anchor =
    item.align === "left" ? "start" : item.align === "right" ? "end" : "middle";
  const left =
    item.align === "left"
      ? x + block.padX
      : item.align === "right"
        ? x + w - block.padX
        : x + w / 2;
  block.lines.forEach((row, at) => {
    if (row)
      marks.push(
        textMark(
          left,
          y +
            block.top +
            block.leading * at +
            block.leading / 2 +
            block.size * 0.355,
          row,
          block.size,
          block.ink,
          anchor,
          weights[item.weight],
        ),
      );
  });
  return marks;
}

export function itemBox(
  item: CanvasItem,
  find: (id: string) => CanvasItem | undefined,
): Box {
  if (item.kind === "arrow") {
    const from = find(item.from);
    const to = find(item.to);
    return from && to
      ? boxAround([from, to])
      : { x: item.x, y: item.y, w: 0, h: 0 };
  }
  if (item.kind !== "pen") return item;
  const xs = item.points.map(([x]) => x);
  const ys = item.points.map(([, y]) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return {
    x: item.x + left,
    y: item.y + top,
    w: Math.max(...xs) - left,
    h: Math.max(...ys) - top,
  };
}
export function boxAround(boxes: readonly Box[]): Box {
  if (!boxes.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((box) => box.x + box.w)) - x,
    h: Math.max(...boxes.map((box) => box.y + box.h)) - y,
  };
}

const shifted = (item: CanvasItem, x: number, y: number): CanvasItem => ({
  ...item,
  x: item.x + x,
  y: item.y + y,
});

export function drawCanvas(
  canvas: Canvas,
  paint: CanvasPaint,
  measure: Measure,
): Scene[] {
  const { kind, pages, items } = canvas;
  const scene = (
    own: readonly CanvasItem[],
    size: Readonly<{ width: number; height: number }>,
    background: string,
  ): Scene => {
    const map = new Map(own.map((item) => [item.id, item]));
    const find = (id: string) => map.get(id);
    const links = new Set(
      own
        .filter((item) => item.kind === "arrow")
        .map(({ from, to }) => `${from} ${to}`),
    );
    return {
      ...size,
      background,
      marks: own.flatMap((item) =>
        itemMarks(item, paint, measure, {
          behind: background,
          find,
          twin: links.has(`${item.to} ${item.from}`),
        }),
      ),
    };
  };
  if (kind === "design")
    return pages.map(({ width, height, background }, at) =>
      scene(
        items.filter(({ page }) => page === at),
        { width, height },
        background,
      ),
    );
  if (!items.length) return [];
  const map = new Map(items.map((item) => [item.id, item]));
  const around = boxAround(
    items.map((item) => itemBox(item, (id) => map.get(id))),
  );
  const pad = 48;
  return [
    scene(
      items.map((item) => shifted(item, pad - around.x, pad - around.y)),
      { width: around.w + pad * 2, height: around.h + pad * 2 },
      paint.background,
    ),
  ];
}
