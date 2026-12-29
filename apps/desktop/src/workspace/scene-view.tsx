import { Fragment, memo, useEffect, useState } from "react";
import {
  drawCanvas,
  lightCanvas,
  parseCanvas,
} from "@genyxo/contracts/canvas-core";
import {
  drawChart,
  lightChart,
  parseChart,
} from "@genyxo/contracts/chart-core";
import {
  SCENE_FONT,
  type Measure,
  type Scene,
  type SceneMark,
} from "@genyxo/contracts/scene-core";
import { loadImage } from "./Markdown";

const pen = document.createElement("canvas").getContext("2d");
const widths = new Map<string, number>();
export const measure: Measure = (text, size, weight) => {
  if (!pen || !text) return 0;
  const key = `${weight}${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    pen.font = `${weight} 100px ${SCENE_FONT}`;
    width = pen.measureText(text).width / 100;
    if (widths.size > 20_000) widths.clear();
    widths.set(key, width);
  }
  return width * size;
};

const letters = "A\u042f";
let ready: Promise<unknown> | null = null;
export function useSceneFonts(): boolean {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let current = true;
    ready ??= Promise.all(
      [300, 400, 600, 800].map((weight) =>
        document.fonts.load(`${weight} 16px Inter`, letters),
      ),
    ).then(() => widths.clear());
    ready.catch(() => undefined).then(() => current && setLoaded(true));
    return () => {
      current = false;
    };
  }, []);
  return loaded;
}

function ScenePicture({ mark }: { mark: SceneMark & { kind: "image" } }) {
  const [data, setData] = useState<string | null>(null);
  const { url, x, y, width, height, radius } = mark;
  useEffect(() => {
    let current = true;
    loadImage(url).then(
      (own) => current && setData(own),
      () => current && setData(null),
    );
    return () => {
      current = false;
    };
  }, [url]);
  return (
    <svg
      x={x}
      y={y}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="gx-scene-picture"
    >
      <foreignObject width={width} height={height}>
        <div style={{ borderRadius: radius }}>
          {data && <img src={data} alt="" draggable={false} />}
        </div>
      </foreignObject>
    </svg>
  );
}

export const SceneMarks = memo(function SceneMarks({
  marks,
}: {
  marks: readonly SceneMark[];
}) {
  return marks.map((mark, index) => {
    if (mark.kind === "text")
      return (
        <text
          key={index}
          x={mark.x}
          y={mark.y}
          fontSize={mark.size}
          fontWeight={mark.weight}
          fill={mark.fill}
          textAnchor={mark.anchor}
        >
          {mark.text}
        </text>
      );
    if (mark.kind === "image")
      return (
        <Fragment key={index}>
          <rect
            x={mark.x}
            y={mark.y}
            width={mark.width}
            height={mark.height}
            rx={mark.radius}
            className="gx-scene-blank"
          />
          <ScenePicture mark={mark} />
        </Fragment>
      );
    const look = {
      fill: mark.fill ?? "none",
      stroke: mark.stroke ?? "none",
      strokeWidth: mark.line,
    };
    return mark.kind === "rect" ? (
      <rect
        key={index}
        x={mark.x}
        y={mark.y}
        width={mark.width}
        height={mark.height}
        rx={mark.radius}
        {...look}
      />
    ) : (
      <path
        key={index}
        d={mark.d}
        opacity={mark.opacity}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...look}
      />
    );
  });
});

const picture = async (url: string) => {
  const data = await loadImage(url).catch(() => null);
  if (!data) return null;
  const image = new Image();
  image.src = data;
  await image.decode();
  return image;
};

export async function scenePng(scene: Scene): Promise<Blob> {
  const { width, height, background, marks } = scene;
  const scale = Math.min(2, 8_000 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas is unavailable");
  context.scale(scale, scale);
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const mark of marks) {
    if (mark.kind === "text") {
      context.font = `${mark.weight} ${mark.size}px ${SCENE_FONT}`;
      context.textAlign =
        mark.anchor === "middle"
          ? "center"
          : mark.anchor === "end"
            ? "right"
            : "left";
      context.fillStyle = mark.fill;
      context.fillText(mark.text, mark.x, mark.y);
      continue;
    }
    if (mark.kind === "image") {
      const image = await picture(mark.url);
      if (!image) continue;
      const cover = Math.max(
        mark.width / image.naturalWidth,
        mark.height / image.naturalHeight,
      );
      const [w, h] = [mark.width / cover, mark.height / cover];
      context.save();
      context.beginPath();
      context.roundRect(mark.x, mark.y, mark.width, mark.height, mark.radius);
      context.clip();
      context.drawImage(
        image,
        (image.naturalWidth - w) / 2,
        (image.naturalHeight - h) / 2,
        w,
        h,
        mark.x,
        mark.y,
        mark.width,
        mark.height,
      );
      context.restore();
      continue;
    }
    const path = new Path2D(mark.kind === "path" ? mark.d : undefined);
    if (mark.kind === "rect")
      path.roundRect(mark.x, mark.y, mark.width, mark.height, mark.radius);
    context.globalAlpha = mark.kind === "path" ? mark.opacity : 1;
    if (mark.fill) {
      context.fillStyle = mark.fill;
      context.fill(path);
    }
    if (mark.stroke) {
      context.strokeStyle = mark.stroke;
      context.lineWidth = mark.line;
      context.stroke(path);
    }
    context.globalAlpha = 1;
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("the picture is empty")),
      "image/png",
    ),
  );
}

export const drawnScenes = (
  kind: "chart" | "board" | "design",
  content: string,
  other: string,
): readonly Scene[] =>
  kind === "chart"
    ? [
        drawChart(parseChart(content), {
          width: 880,
          height: 496,
          paint: lightChart,
          measure,
          other,
        }).scene,
      ]
    : drawCanvas(parseCanvas(content, kind), lightCanvas, measure);
