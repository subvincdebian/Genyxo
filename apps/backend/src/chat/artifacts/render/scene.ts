import PDFDocument from "pdfkit";
import {
  canvasColours,
  drawCanvas,
  drawChart,
  lightCanvas,
  lightChart,
  parseCanvas,
  parseChart,
  sceneSvg,
  type Measure,
  type Scene,
  type SceneMark,
  type SceneWeight,
} from "@genyxo/contracts";
import { pictureSize } from "./image-size";
import { PdfFonts, type FontName } from "./pdf-fonts";

const POINT = 0.75;
const CHART = { width: 880, height: 496 };
const MAX_SIDE = 14_000;
const FACES: Readonly<Record<SceneWeight, FontName>> = {
  300: "light",
  400: "regular",
  600: "bold",
  800: "heavy",
};
export type SceneKind = "chart" | "board" | "design";

const widthOf = (
  fonts: PdfFonts,
  text: string,
  size: number,
  weight: SceneWeight,
) =>
  fonts
    .pieces(FACES[weight], text, size)
    .reduce((sum, { width }) => sum + width, 0);

export function scenesOf(kind: SceneKind, content: string): Scene[] {
  const fonts = new PdfFonts(new PDFDocument({ autoFirstPage: false }));
  const measure: Measure = (text, size, weight) =>
    widthOf(fonts, text, size, weight);
  return kind === "chart"
    ? [
        drawChart(parseChart(content), {
          ...CHART,
          paint: lightChart,
          measure,
        }).scene,
      ]
    : drawCanvas(parseCanvas(content, kind), lightCanvas, measure);
}

export const scenePictures = (scenes: readonly Scene[]) =>
  scenes.flatMap(({ marks }) =>
    marks.flatMap((mark) => (mark.kind === "image" ? [mark.url] : [])),
  );

export function renderSceneSvg(
  scenes: readonly Scene[],
  pictures: ReadonlyMap<string, Buffer>,
): Buffer {
  const gap = 48;
  const [first] = scenes;
  const scene: Scene =
    scenes.length === 1
      ? first
      : {
          width: Math.max(
            1,
            scenes.reduce((sum, { width }) => sum + width + gap, -gap),
          ),
          height: Math.max(1, ...scenes.map(({ height }) => height)),
          background: "#ffffff",
          marks: scenes.flatMap((own, at) => {
            const x = scenes
              .slice(0, at)
              .reduce((sum, { width }) => sum + width + gap, 0);
            return [
              {
                kind: "rect" as const,
                x: 0,
                y: 0,
                width: own.width,
                height: own.height,
                radius: 0,
                fill: own.background,
                stroke: null,
                line: 1,
              },
              ...own.marks,
            ].map((mark) => moved(mark, x));
          }),
        };
  return Buffer.from(
    sceneSvg(scene, (url) => {
      const data = pictures.get(url);
      const type = data && pictureSize(data)?.type;
      return data && type
        ? `data:image/${type};base64,${data.toString("base64")}`
        : null;
    }),
    "utf8",
  );
}

const moved = (mark: SceneMark, x: number): SceneMark => {
  if (!x) return mark;
  if (mark.kind !== "path") return { ...mark, x: mark.x + x };
  let place = 0;
  let command = "";
  const d = mark.d.replace(
    /([MLCQAZ])|(-?\d+(?:\.\d+)?(?:e-?\d+)?)/g,
    (own, letter?: string) => {
      if (letter) {
        command = letter;
        place = 0;
        return own;
      }
      const at = place;
      place += 1;
      const across = command === "A" ? at % 7 === 5 : at % 2 === 0;
      return across ? String(Number(own) + x) : own;
    },
  );
  return { ...mark, d };
};

export function renderScenePdf(
  title: string,
  scenes: readonly Scene[],
  pictures: ReadonlyMap<string, Buffer>,
): Promise<Buffer> {
  const doc = new PDFDocument({
    margin: 0,
    autoFirstPage: false,
    info: { Title: title, Creator: "Genyxo", Producer: "Genyxo" },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const fonts = new PdfFonts(doc);
  const pages: readonly Scene[] = scenes.length
    ? scenes
    : [{ ...CHART, background: "#ffffff", marks: [] }];
  for (const { width, height, background, marks } of pages) {
    const scale = Math.min(POINT, MAX_SIDE / Math.max(width, height));
    doc.addPage({ size: [width * scale, height * scale], margin: 0 });
    doc.scale(scale);
    doc.rect(0, 0, width, height).fill(background);
    for (const mark of marks) paintMark(doc, fonts, mark, pictures);
  }
  doc.end();
  return done;
}

function paintMark(
  doc: PDFKit.PDFDocument,
  fonts: PdfFonts,
  mark: SceneMark,
  pictures: ReadonlyMap<string, Buffer>,
) {
  if (mark.kind === "text") {
    const pieces = fonts.pieces(FACES[mark.weight], mark.text, mark.size);
    const whole = pieces.reduce((sum, { width }) => sum + width, 0);
    let x =
      mark.x -
      (mark.anchor === "end"
        ? whole
        : mark.anchor === "middle"
          ? whole / 2
          : 0);
    doc.fillColor(mark.fill);
    for (const { font, text, width } of pieces) {
      fonts.draw(font, text, mark.size, x, mark.y);
      x += width;
    }
    return;
  }
  doc.save();
  try {
    if (mark.kind === "image") {
      const data = pictures.get(mark.url);
      if (!data) return;
      const { x, y, width, height, radius } = mark;
      doc.roundedRect(x, y, width, height, radius).clip();
      doc.image(data, x, y, {
        cover: [width, height],
        align: "center",
        valign: "center",
      });
      return;
    }
    if (mark.kind === "rect") {
      const { x, y, width, height, radius } = mark;
      if (radius) doc.roundedRect(x, y, width, height, radius);
      else doc.rect(x, y, width, height);
    } else {
      doc.opacity(mark.opacity);
      doc.path(mark.d);
    }
    doc.lineWidth(mark.line).lineCap("round").lineJoin("round");
    if (mark.fill && mark.stroke) doc.fillAndStroke(mark.fill, mark.stroke);
    else if (mark.fill) doc.fill(mark.fill);
    else if (mark.stroke) doc.stroke(mark.stroke);
  } finally {
    doc.restore();
  }
}

export const paletteNames = canvasColours.join(", ");
