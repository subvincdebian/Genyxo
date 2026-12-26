export type Drawing = Readonly<{
  url: string;
  width: number;
  height: number;
}>;

const light = matchMedia("(prefers-color-scheme: light)");
const color = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export const watchTheme = (listener: () => void) => {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  light.addEventListener("change", listener);
  return () => {
    observer.disconnect();
    light.removeEventListener("change", listener);
  };
};
export const themeKey = () => color("--bg");

function palette() {
  const [bg, raised, float, ink, soft, muted, accent] = [
    "--raised",
    "--bg",
    "--float",
    "--ink",
    "--soft",
    "--muted",
    "--accent",
  ].map(color);
  const tints = ["blue", "green", "orange", "purple", "pink", "yellow", "red"];
  const series = [accent, ...tints.map((tint) => color(`--tint-${tint}`))];
  return {
    darkMode: Number.parseInt(bg.slice(1, 3), 16) < 128,
    background: bg,
    primaryColor: raised,
    primaryBorderColor: muted,
    primaryTextColor: ink,
    secondaryColor: float,
    secondaryBorderColor: muted,
    secondaryTextColor: ink,
    tertiaryColor: bg,
    tertiaryBorderColor: muted,
    tertiaryTextColor: soft,
    lineColor: muted,
    textColor: ink,
    titleColor: ink,
    mainBkg: raised,
    nodeBorder: muted,
    edgeLabelBackground: bg,
    clusterBkg: bg,
    clusterBorder: muted,
    noteBkgColor: float,
    noteBorderColor: muted,
    noteTextColor: ink,
    actorBkg: raised,
    actorBorder: muted,
    actorTextColor: ink,
    actorLineColor: muted,
    signalColor: soft,
    signalTextColor: ink,
    labelBoxBkgColor: raised,
    labelBoxBorderColor: muted,
    labelTextColor: ink,
    loopTextColor: soft,
    activationBkgColor: float,
    activationBorderColor: muted,
    sectionBkgColor: raised,
    altSectionBkgColor: bg,
    gridColor: muted,
    taskBkgColor: accent,
    taskBorderColor: accent,
    taskTextColor: bg,
    taskTextDarkColor: bg,
    taskTextLightColor: bg,
    taskTextOutsideColor: ink,
    doneTaskBkgColor: float,
    doneTaskBorderColor: muted,
    activeTaskBkgColor: color("--tint-blue"),
    activeTaskBorderColor: color("--tint-blue"),
    todayLineColor: color("--tint-red"),
    pieTitleTextColor: ink,
    pieSectionTextColor: bg,
    pieLegendTextColor: ink,
    pieStrokeColor: bg,
    pieOuterStrokeColor: bg,
    pieOpacity: "1",
    ...Object.fromEntries(
      series.map((value, index) => [`pie${index + 1}`, value]),
    ),
    ...Object.fromEntries(
      series.flatMap((value, index) => [
        [`git${index}`, value],
        [`gitBranchLabel${index}`, bg],
        [`cScale${index}`, value],
        [`cScaleLabel${index}`, bg],
      ]),
    ),
    xyChart: {
      backgroundColor: bg,
      titleColor: ink,
      xAxisLabelColor: soft,
      xAxisTitleColor: soft,
      xAxisTickColor: muted,
      xAxisLineColor: muted,
      yAxisLabelColor: soft,
      yAxisTitleColor: soft,
      yAxisTickColor: muted,
      yAxisLineColor: muted,
      plotColorPalette: series.join(","),
    },
  };
}

let queue: Promise<unknown> = Promise.resolve();
let sequence = 0;
const drawn = new Map<string, Drawing>();

const quoted = (source: string) =>
  /^\s*xychart/.test(source)
    ? source.replace(
        /(x-axis[^\n[]*\[)([^\]"]*)\]/,
        (_, head: string, items: string) =>
          `${head}${items
            .split(",")
            .map((item) => `"${item.trim()}"`)
            .join(", ")}]`,
      )
    : source;

async function draw(raw: string): Promise<Drawing> {
  const source = quoted(raw);
  const { default: mermaid } = await import("mermaid");
  const fontFamily = getComputedStyle(document.body).fontFamily;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    htmlLabels: false,
    flowchart: { htmlLabels: false, curve: "basis", padding: 14 },
    theme: "base",
    themeVariables: { ...palette(), fontFamily, fontSize: "14px" },
    fontFamily,
    maxTextSize: 60_000,
    gantt: { fontSize: 12, sectionFontSize: 12, barHeight: 24, barGap: 6 },
    sequence: {
      actorFontSize: 14,
      messageFontSize: 14,
      noteFontSize: 13,
      mirrorActors: false,
    },
  });
  const rules = new CSSStyleSheet();
  const stage = document.createElement("div");
  stage.className = "gx-diagram-stage";
  document.body.append(stage);
  try {
    sequence += 1;
    const id = `gx-drawing-${sequence}`;
    const first = await mermaid.render(id, source, stage);
    await rules.replace(
      /<style[^>]*>([\s\S]*?)<\/style>/.exec(first.svg)?.[1] ?? "",
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, rules];
    stage.replaceChildren();
    const { svg } = await mermaid.render(id, source, stage);
    const root = new DOMParser()
      .parseFromString(svg, "text/html")
      .querySelector("svg");
    if (!root) throw new Error("the diagram is empty");
    const box = (root.getAttribute("viewBox") ?? "")
      .split(/[\s,]+/)
      .map(Number);
    const width = Math.ceil(box[2]);
    const height = Math.ceil(box[3]);
    if (!(width > 0 && height > 0)) throw new Error("the diagram is empty");
    for (const label of root.querySelectorAll(
      '.mindmap-node > .label[transform^="translate(0,"] text',
    ))
      label.setAttribute("text-anchor", "middle");
    root.setAttribute("width", String(width));
    root.setAttribute("height", String(height));
    return {
      url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`,
      width,
      height,
    };
  } finally {
    stage.remove();
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => sheet !== rules,
    );
  }
}

export function drawDiagram(source: string): Promise<Drawing> {
  const key = `${themeKey()}\n${source}`;
  const cached = drawn.get(key);
  if (cached) return Promise.resolve(cached);
  const next = queue.then(() => draw(source));
  queue = next.catch(() => {});
  return next.then((drawing) => {
    drawn.set(key, drawing);
    if (drawn.size > 40) drawn.delete([...drawn.keys()][0]);
    return drawing;
  });
}

export async function toPng({ url, width, height }: Drawing): Promise<Blob> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(2, 8_000 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas is unavailable");
  context.fillStyle = color("--raised");
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("the picture is empty")),
      "image/png",
    ),
  );
}
