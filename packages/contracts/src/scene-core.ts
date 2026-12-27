export type SceneWeight = 300 | 400 | 600 | 800;
export type SceneAnchor = "start" | "middle" | "end";
export type SceneMark =
  | Readonly<{
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      radius: number;
      fill: string | null;
      stroke: string | null;
      line: number;
    }>
  | Readonly<{
      kind: "path";
      d: string;
      fill: string | null;
      stroke: string | null;
      line: number;
      opacity: number;
    }>
  | Readonly<{
      kind: "text";
      x: number;
      y: number;
      text: string;
      size: number;
      weight: SceneWeight;
      fill: string;
      anchor: SceneAnchor;
    }>
  | Readonly<{
      kind: "image";
      x: number;
      y: number;
      width: number;
      height: number;
      radius: number;
      url: string;
    }>;
export type Scene = Readonly<{
  width: number;
  height: number;
  background: string;
  marks: readonly SceneMark[];
}>;
export type Measure = (
  text: string,
  size: number,
  weight: SceneWeight,
) => number;

export const SCENE_FONT = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif";
export const near = (value: number) => Math.round(value * 100) / 100;

export const rectMark = (
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string | null,
  radius = 0,
  stroke: string | null = null,
  line = 1,
): SceneMark => ({
  kind: "rect",
  x,
  y,
  width,
  height,
  fill,
  radius,
  stroke,
  line,
});
export const pathMark = (
  d: string,
  own: Readonly<{
    fill?: string;
    stroke?: string;
    line?: number;
    opacity?: number;
  }>,
): SceneMark => ({
  kind: "path",
  d,
  fill: own.fill ?? null,
  stroke: own.stroke ?? null,
  line: own.line ?? 1,
  opacity: own.opacity ?? 1,
});
export const textMark = (
  x: number,
  y: number,
  text: string,
  size: number,
  fill: string,
  anchor: SceneAnchor = "start",
  weight: SceneWeight = 400,
): SceneMark => ({ kind: "text", x, y, text, size, fill, anchor, weight });

export const roughMeasure: Measure = (text, size, weight) =>
  [...text].reduce(
    (sum, char) =>
      sum +
      (/[\s.,:;!|'ilIjtfr()[\]]/.test(char)
        ? 0.31
        : /[A-ZА-ЯЁІЇЄҐмшщжюыфMW@%mw]/.test(char)
          ? 0.72
          : /[\u1100-\uffff]/.test(char)
            ? 1
            : 0.57),
    0,
  ) *
  size *
  (weight > 400 ? 1.05 : 1);

function brokenWord(
  word: string,
  width: number,
  measure: (text: string) => number,
): string[] {
  const parts: string[] = [];
  let part = "";
  for (const char of word) {
    if (part && measure(part + char) > width) {
      parts.push(part);
      part = "";
    }
    part += char;
  }
  return part ? [...parts, part] : parts;
}

export function wrapText(
  text: string,
  width: number,
  size: number,
  weight: SceneWeight,
  measure: Measure,
): string[] {
  const own = (value: string) => measure(value, size, weight);
  return text.split("\n").flatMap((row) => {
    const lines: string[] = [];
    let line = "";
    for (const word of row.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (own(next) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      const parts = own(word) > width ? brokenWord(word, width, own) : [word];
      lines.push(...parts.slice(0, -1));
      line = parts[parts.length - 1] ?? "";
    }
    return [...lines, line];
  });
}

export function shorten(
  text: string,
  width: number,
  size: number,
  weight: SceneWeight,
  measure: Measure,
): string {
  if (measure(text, size, weight) <= width) return text;
  let kept = text;
  while (kept && measure(`${kept}…`, size, weight) > width)
    kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

const escaped = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (char) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[char]};`,
  );

export function sceneSvg(
  scene: Scene,
  picture: (url: string) => string | null,
): string {
  const { width, height, background, marks } = scene;
  const paint = (
    fill: string | null,
    stroke: string | null,
    line: number,
  ): string =>
    ` fill="${fill ? escaped(fill) : "none"}"${stroke ? ` stroke="${escaped(stroke)}" stroke-width="${line}" stroke-linecap="round" stroke-linejoin="round"` : ""}`;
  const drawn = marks.map((mark, index) => {
    if (mark.kind === "rect")
      return `<rect x="${near(mark.x)}" y="${near(mark.y)}" width="${near(mark.width)}" height="${near(mark.height)}"${mark.radius ? ` rx="${near(mark.radius)}"` : ""}${paint(mark.fill, mark.stroke, mark.line)}/>`;
    if (mark.kind === "path")
      return `<path d="${mark.d}"${mark.opacity < 1 ? ` opacity="${mark.opacity}"` : ""}${paint(mark.fill, mark.stroke, mark.line)}/>`;
    if (mark.kind === "text")
      return `<text x="${near(mark.x)}" y="${near(mark.y)}" font-size="${near(mark.size)}" font-weight="${mark.weight}" text-anchor="${mark.anchor}" fill="${escaped(mark.fill)}">${escaped(mark.text)}</text>`;
    const data = picture(mark.url);
    if (!data) return "";
    const place = `x="${near(mark.x)}" y="${near(mark.y)}" width="${near(mark.width)}" height="${near(mark.height)}"`;
    return `<clipPath id="p${index}"><rect ${place} rx="${near(mark.radius)}"/></clipPath><image ${place} preserveAspectRatio="xMidYMid slice" clip-path="url(#p${index})" href="${escaped(data)}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${near(width)}" height="${near(height)}" viewBox="0 0 ${near(width)} ${near(height)}" font-family="${SCENE_FONT}"><rect width="100%" height="100%" fill="${escaped(background)}"/>${drawn.join("")}</svg>`;
}
