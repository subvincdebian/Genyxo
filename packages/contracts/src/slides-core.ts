export const SLIDE_WIDTH = 1280;
export const SLIDE_HEIGHT = 720;
export const MAX_SLIDES = 120;
export const slideLayouts = [
  "title",
  "section",
  "text",
  "columns",
  "image",
  "quote",
  "number",
  "blank",
] as const;
export type SlideLayout = (typeof slideLayouts)[number];
export const headingWeights = ["light", "regular", "heavy"] as const;
export type HeadingWeight = (typeof headingWeights)[number];
export type SlideStyle = Readonly<{
  background: string;
  ink: string;
  accent: string;
  weight: HeadingWeight;
}>;
export const slideThemes = {
  paper: {
    background: "#ffffff",
    ink: "#14201b",
    accent: "#0b7a5a",
    weight: "regular",
  },
  night: {
    background: "#0e1311",
    ink: "#eef4f1",
    accent: "#4fd6b3",
    weight: "regular",
  },
  sand: {
    background: "#f6f1e7",
    ink: "#2a241b",
    accent: "#b04a22",
    weight: "light",
  },
  ocean: {
    background: "#0f2742",
    ink: "#f2f7fc",
    accent: "#7cc4ff",
    weight: "light",
  },
  forest: {
    background: "#143528",
    ink: "#f1f7ef",
    accent: "#d9f07a",
    weight: "heavy",
  },
  lilac: {
    background: "#f4f1fb",
    ink: "#241c3a",
    accent: "#6d3fc0",
    weight: "regular",
  },
  coral: {
    background: "#fff5f1",
    ink: "#2b1712",
    accent: "#c93a25",
    weight: "heavy",
  },
  mono: {
    background: "#ffffff",
    ink: "#111111",
    accent: "#111111",
    weight: "heavy",
  },
} as const satisfies Readonly<Record<string, SlideStyle>>;
export type SlideTheme = keyof typeof slideThemes;
export const slideThemeNames = Object.keys(slideThemes) as SlideTheme[];
export type SlideImage = Readonly<{ url: string; alt: string }>;
export type Slide = Readonly<{
  layout: SlideLayout;
  title: string;
  body: string;
  side: string;
  image: SlideImage | null;
  notes: string;
}>;
export type Deck = Readonly<{
  theme: SlideTheme | null;
  style: SlideStyle;
  slides: readonly Slide[];
}>;
export type SlideBox = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
  size: number;
  anchor: "top" | "middle" | "bottom";
  tone: "ink" | "muted" | "accent";
}>;
export type SlidePart = "title" | "body" | "side" | "image";

const box = (
  x: number,
  y: number,
  width: number,
  height: number,
  size: number,
  anchor: SlideBox["anchor"] = "top",
  tone: SlideBox["tone"] = "ink",
): SlideBox => ({ x, y, width, height, size, anchor, tone });
const heading = box(96, 60, 1088, 112, 44, "bottom");
export const slideBoxes: Readonly<
  Record<SlideLayout, Readonly<Partial<Record<SlidePart, SlideBox>>>>
> = {
  title: {
    title: box(96, 176, 1088, 240, 76, "bottom"),
    body: box(96, 440, 1088, 170, 30, "top", "muted"),
  },
  section: {
    title: box(96, 176, 1088, 240, 68, "bottom"),
    body: box(96, 440, 1088, 170, 28),
  },
  text: { title: heading, body: box(96, 200, 1088, 440, 28) },
  columns: {
    title: heading,
    body: box(96, 200, 516, 440, 26),
    side: box(668, 200, 516, 440, 26),
  },
  image: {
    title: heading,
    image: box(96, 196, 1088, 400, 20),
    body: box(96, 608, 1000, 44, 20, "top", "muted"),
  },
  quote: {
    body: box(140, 96, 1000, 330, 44, "bottom"),
    title: box(140, 450, 1000, 60, 24, "top", "muted"),
  },
  number: {
    title: box(96, 130, 1088, 280, 190, "bottom", "accent"),
    body: box(96, 434, 1088, 200, 32),
  },
  blank: { body: box(96, 64, 1088, 576, 28) },
};
export const pageNumberBox = box(1084, 664, 100, 24, 15, "top", "muted");

const channel = (colour: string, at: number) =>
  Number.parseInt(colour.slice(1 + at * 2, 3 + at * 2), 16);
export const mixColours = (first: string, second: string, share: number) =>
  `#${[0, 1, 2]
    .map((at) =>
      Math.round(channel(first, at) * share + channel(second, at) * (1 - share))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const light = (colour: string) => {
  const [red, green, blue] = [0, 1, 2].map((at) => {
    const part = channel(colour, at) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
};
export const contrastOf = (first: string, second: string) => {
  const [low, high] = [light(first), light(second)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};
export type SlidePalette = Readonly<{
  background: string;
  ink: string;
  muted: string;
  accent: string;
  line: string;
  tint: string;
}>;
export function slidePalette(
  style: SlideStyle,
  layout: SlideLayout,
): SlidePalette {
  const section = layout === "section";
  const background = section ? style.accent : style.background;
  const ink = section
    ? contrastOf(style.accent, "#ffffff") >= contrastOf(style.accent, "#101512")
      ? "#ffffff"
      : "#101512"
    : style.ink;
  return {
    background,
    ink,
    muted: mixColours(ink, background, 0.68),
    accent: section ? ink : style.accent,
    line: mixColours(ink, background, 0.22),
    tint: mixColours(ink, background, 0.06),
  };
}

export const blankSlide = (layout: SlideLayout): Slide => ({
  layout,
  title: "",
  body: "",
  side: "",
  image: null,
  notes: "",
});
export const blankDeck = (slides: readonly Slide[] = []): Deck => ({
  theme: "paper",
  style: slideThemes.paper,
  slides,
});

const colour = (value: string | undefined, rest: string) =>
  value && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : rest;
const IMAGE = /^\s*!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)\s*$/;

function readTheme(words: readonly string[]): Pick<Deck, "theme" | "style"> {
  const theme =
    slideThemeNames.find((name) => name === words[0]?.toLowerCase()) ?? null;
  const base = slideThemes[theme ?? "paper"];
  const facts = new Map(
    words
      .filter((word) => word.includes("="))
      .map((word) => {
        const cut = word.indexOf("=");
        return [word.slice(0, cut).toLowerCase(), word.slice(cut + 1)];
      }),
  );
  if (!facts.size) return { theme: theme ?? "paper", style: base };
  const style: SlideStyle = {
    background: colour(facts.get("background"), base.background),
    ink: colour(facts.get("ink"), base.ink),
    accent: colour(facts.get("accent"), base.accent),
    weight:
      headingWeights.find((weight) => weight === facts.get("weight")) ??
      base.weight,
  };
  return { theme: null, style };
}

function readSlide(lines: readonly string[], first: boolean): Slide | null {
  let layout: SlideLayout | null = null;
  let title = "";
  let titled = false;
  let image: SlideImage | null = null;
  const notes: string[] = [];
  const columns: string[][] = [[]];
  let fence = "";
  for (const line of lines) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? "";
    if (fence) {
      if (mark.startsWith(fence)) fence = "";
      columns[columns.length - 1].push(line);
      continue;
    }
    if (mark) fence = mark;
    const own = /^%%\s*(\w+)\s?(.*)$/.exec(line);
    if (own) {
      if (own[1] === "layout")
        layout =
          slideLayouts.find((name) => name === own[2].trim().toLowerCase()) ??
          (/^bullets?$/i.test(own[2].trim()) ? "text" : layout);
      else if (own[1] === "notes") notes.push(own[2]);
      continue;
    }
    const head = titled ? null : /^#{1,3}\s+(.*?)\s*#*$/.exec(line);
    if (head) {
      title = head[1];
      titled = true;
      continue;
    }
    const picture: RegExpExecArray | null = image ? null : IMAGE.exec(line);
    if (picture) {
      image = { url: picture[2], alt: picture[1] };
      continue;
    }
    if (/^\s*\|\|\|\s*$/.test(line)) {
      columns.push([]);
      continue;
    }
    columns[columns.length - 1].push(line);
  }
  const [body, side] = [columns[0], columns.slice(1).flat()].map((part) =>
    part.join("\n").trim(),
  );
  if (!layout && !title && !body && !side && !image && !notes.length)
    return null;
  layout ??= image
    ? "image"
    : side
      ? "columns"
      : first && title && !/^\s*(?:[-*+]|\d+[.)]|\|)\s/m.test(body)
        ? "title"
        : title
          ? "text"
          : "blank";
  const boxes = slideBoxes[layout];
  return {
    layout,
    title: boxes.title ? title : "",
    body: [
      !boxes.title && title ? `## ${title}` : "",
      body,
      side && !boxes.side ? side : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    side: boxes.side ? side : "",
    image: boxes.image ? image : null,
    notes: notes.join("\n").trim(),
  };
}

export function parseDeck(source: string): Deck {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  if (/^```(?:markdown|md)?\s*$/.test(lines[0] ?? "")) lines.shift();
  let look = readTheme([]);
  const groups: string[][] = [[]];
  let fence = "";
  for (const line of lines) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? "";
    if (mark && !fence) fence = mark;
    else if (mark && mark.startsWith(fence)) fence = "";
    if (!fence && /^-{3,}\s*$/.test(line)) {
      groups.push([]);
      continue;
    }
    const theme = fence ? null : /^%%\s*theme\s+(.+)$/.exec(line);
    if (theme) look = readTheme(theme[1].trim().split(/\s+/));
    else groups[groups.length - 1].push(line);
  }
  const slides: Slide[] = [];
  for (const group of groups) {
    const slide = readSlide(group, !slides.length);
    if (slide && slides.length < MAX_SLIDES) slides.push(slide);
  }
  return { ...look, slides };
}

const calm = (text: string) =>
  text.replace(/^(-{3,}\s*|%%.*|\s*\|\|\|\s*)$/gm, (line) => `\\${line}`);

export function writeSlide(slide: Slide): string {
  const { layout, title, body, side, image, notes } = slide;
  const lines = [`%% layout ${layout}`];
  if (notes.trim())
    lines.push(
      ...notes
        .trim()
        .split("\n")
        .map((line) => `%% notes ${line}`),
    );
  const parts = [
    title.trim() && `# ${title.replace(/\s+/g, " ").trim()}`,
    image && `![${image.alt.replace(/[[\]\n]/g, " ")}](${image.url})`,
    calm(body.trim()),
    side.trim() && `|||\n\n${calm(side.trim())}`,
  ].filter(Boolean);
  return [lines.join("\n"), ...parts].join("\n\n");
}

export function writeDeck({ theme, style, slides }: Deck): string {
  const look =
    theme ??
    `custom background=${style.background} ink=${style.ink} accent=${style.accent} weight=${style.weight}`;
  return `%% theme ${look}\n\n${slides.map(writeSlide).join("\n\n---\n\n")}`;
}

export const FIT_STEPS = [
  1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 0.58, 0.52, 0.46, 0.4,
] as const;
