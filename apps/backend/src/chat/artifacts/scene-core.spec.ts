import {
  chartNumber,
  darkCanvas,
  drawCanvas,
  drawChart,
  lightCanvas,
  lightChart,
  niceTicks,
  parseCanvas,
  parseChart,
  roughMeasure,
  sceneSvg,
  writeCanvas,
  writeChart,
} from "@genyxo/contracts";
import { renderScenePdf, renderSceneSvg, scenesOf } from "./render/scene";

const CHART = `%% chart columns
%% title Sales <b>
%% unit €
%% language uk
Quarter,"Online, all",Shops
Q1,120,180
Q2,"1 250,5",
Q3,-30,170`;
const draw = (source: string) =>
  drawChart(parseChart(source), {
    width: 800,
    height: 480,
    paint: lightChart,
    measure: roughMeasure,
  });
const marksIn = (source: string) => JSON.stringify(draw(source).scene.marks);

describe("charts", () => {
  it("reads numbers the way people write them", () => {
    expect(
      ["1 250,5", "1,250,000", "$12", "35%", "−4", "", "n/a"].map(chartNumber),
    ).toEqual([1250.5, 1_250_000, 12, 35, -4, null, null]);
  });
  it("survives a round trip", () => {
    const chart = parseChart(CHART);
    expect(chart.series).toEqual(["Online, all", "Shops"]);
    expect(chart.rows[1].cells).toEqual(["1 250,5", ""]);
    expect(parseChart(writeChart(chart))).toEqual(chart);
  });
  it("keeps round steps on the axis and zero under columns", () => {
    expect(niceTicks(0, 187)).toEqual([0, 50, 100, 150, 200]);
    expect(niceTicks(5, 5)).toContain(0);
    expect(marksIn(CHART)).toContain('"text":"0');
  });
  it.each(["columns", "stacked", "bars", "line", "area", "donut", "scatter"])(
    "draws %s inside its frame without broken numbers",
    (type) => {
      const { scene, hits } = draw(CHART.replace("columns", type));
      expect(JSON.stringify(scene)).not.toMatch(/NaN|null,null|Infinity/);
      expect(hits.length).toBeGreaterThan(0);
      for (const mark of scene.marks)
        if (mark.kind === "text") {
          expect(mark.x).toBeGreaterThanOrEqual(0);
          expect(mark.x).toBeLessThanOrEqual(800);
          expect(mark.y).toBeLessThanOrEqual(480);
        }
    },
  );
  it.each(["", "%% chart line", "a,b", "a,b\nx,", "a,b\nx,0"])(
    "does not fail on nearly empty data: %j",
    (source) => {
      for (const type of ["columns", "bars", "line", "donut", "scatter"])
        expect(marksIn(`%% chart ${type}\n${source}`)).not.toContain("NaN");
    },
  );
  it("folds small parts of a whole into one", () => {
    const rows = Array.from({ length: 12 }, (_, at) => `p${at},${20 - at}`);
    const text = marksIn(`%% chart donut\nname,v\n${rows.join("\n")}`);
    expect(text).toContain('"Other"');
    expect(text).not.toContain('"p9"');
  });
});

const BOARD = `note a fill=yellow : First\\nline
box b : Second
diamond c fill=evil" : Third
arrow x from=a to=b : then
arrow b > c
arrow lost from=a to=nobody
pen p x=5 y=6 points=0,0;4,4;9,1 line=red`;

describe("boards and designs", () => {
  it("places linked elements from left to right", () => {
    const { items } = parseCanvas(BOARD, "board");
    const [a, b, c] = items;
    expect(a.text).toBe("First\nline");
    expect(b.x).toBeGreaterThan(a.x + a.w);
    expect(c.x).toBeGreaterThan(b.x + b.w);
    expect(c.fill).toBe("white");
    expect(items.map(({ id }) => id)).toEqual(["a", "b", "c", "x", "b-c", "p"]);
  });
  it("keeps arrows away from the elements between their ends", () => {
    const { items } = parseCanvas(
      "oval start\ndiamond check\nbox pack\nbox order\noval end\narrow start > check\narrow check > pack : yes\narrow check > order : no\narrow order > pack\narrow pack > end",
      "board",
    );
    const [start, check, pack, order, end] = items;
    expect(check.y).toBeGreaterThan(start.y + start.h);
    expect(end.y).toBeGreaterThan(pack.y + pack.h);
    const middle = check.x + check.w / 2;
    expect(pack.x + pack.w / 2).toBe(middle);
    expect(order.x > middle + 20 || order.x + order.w < middle - 20).toBe(true);
  });
  it("survives a circle of arrows", () => {
    const { items } = parseCanvas(
      "box a\nbox b\narrow a -> b\narrow b -> a",
      "board",
    );
    expect(items).toHaveLength(4);
  });
  it("survives a round trip", () => {
    const board = parseCanvas(BOARD, "board");
    expect(parseCanvas(writeCanvas(board), "board")).toEqual(board);
    const design = parseCanvas(
      '%% page 390x844 #fff Login\ntext t x=24 y=60 w=300 h=40 size=32 weight=bold : Hi: there\nimage i x=0 y=0 w=80 h=80 url="/api/chat/media/1"\n%% page 100x100 Two\nbox z x=1 y=2 w=30 h=30 fill=#0b7a5a : Go',
      "design",
    );
    expect(design.pages.map(({ background }) => background)).toEqual([
      "#ffffff",
      "#ffffff",
    ]);
    expect(design.items.map(({ page, text }) => [page, text])).toEqual([
      [0, "Hi: there"],
      [0, ""],
      [1, "Go"],
    ]);
    expect(design.items[1].url).toBe("/api/chat/media/1");
    expect(parseCanvas(writeCanvas(design), "design")).toEqual(design);
  });
  it("keeps coloured text readable on the page", () => {
    const light = (hex: string) =>
      [1, 3, 5]
        .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
        .map((part) =>
          part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4,
        )
        .reduce(
          (sum, part, at) => sum + part * [0.2126, 0.7152, 0.0722][at],
          0,
        );
    for (const { background, inks } of [lightCanvas, darkCanvas])
      for (const [name, ink] of Object.entries(inks)) {
        if (name === "white") continue;
        const [low, high] = [light(background), light(ink)].sort(
          (one, two) => one - two,
        );
        expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("takes pictures only from the service itself", () => {
    const { items } = parseCanvas(
      "image i x=0 y=0 w=9 h=9 url=https://evil.example/x.png",
      "design",
    );
    expect(items[0].url).toBe("");
  });
  it("writes text as text", () => {
    const [scene] = drawCanvas(
      parseCanvas('box a : <script>"&', "board"),
      lightCanvas,
      roughMeasure,
    );
    const svg = sceneSvg(scene, () => null);
    expect(svg).not.toContain("<script");
    expect(svg).toContain("&lt;script&gt;&quot;&amp;");
  });
});

describe("export of drawings", () => {
  it.each([
    ["chart", CHART, 1],
    ["board", BOARD, 1],
    [
      "design",
      "%% page 100x100\nbox a x=1 y=1 w=50 h=50 : Привіт\n%% page 50x80 Two\noval b x=1 y=1 w=9 h=9 fill=blue",
      2,
    ],
    ["board", "", 0],
  ] as const)("makes PDF and SVG from a %s", async (kind, source, pages) => {
    const scenes = scenesOf(kind, source);
    expect(scenes).toHaveLength(pages);
    const pdf = await renderScenePdf("x", scenes, new Map());
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(
      Math.max(1, pages),
    );
    const svg = renderSceneSvg(scenes, new Map()).toString();
    expect(svg).toMatch(/^<svg [\s\S]*<\/svg>$/);
    expect(svg).not.toMatch(/NaN|undefined/);
  });
});
