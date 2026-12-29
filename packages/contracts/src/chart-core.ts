import {
  near,
  pathMark,
  rectMark,
  shorten,
  textMark,
  type Measure,
  type Scene,
  type SceneMark,
} from "./scene-core.ts";

export const chartTypes = [
  "columns",
  "stacked",
  "bars",
  "line",
  "area",
  "donut",
  "scatter",
] as const;
export type ChartType = (typeof chartTypes)[number];
export const MAX_SERIES = 8;
export const MAX_POINTS = 400;
const MAX_SLICES = 7;

export type ChartRow = Readonly<{
  label: string;
  cells: readonly string[];
}>;
export type Chart = Readonly<{
  type: ChartType;
  title: string;
  subtitle: string;
  note: string;
  unit: string;
  language: string;
  corner: string;
  series: readonly string[];
  rows: readonly ChartRow[];
}>;
export type ChartPaint = Readonly<{
  background: string;
  ink: string;
  muted: string;
  grid: string;
  axis: string;
  series: readonly string[];
}>;
export type ChartHit = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
  at: Readonly<{ x: number; y: number }>;
  title: string;
  values: readonly Readonly<{
    name: string;
    value: string;
    colour: string;
  }>[];
}>;
export type ChartDrawing = Readonly<{
  scene: Scene;
  hits: readonly ChartHit[];
}>;

export const lightChart: ChartPaint = {
  background: "#ffffff",
  ink: "#101614",
  muted: "#5f6965",
  grid: "#e6eae8",
  axis: "#bfc7c3",
  series: [
    "#257de0",
    "#f47230",
    "#00b894",
    "#f2a600",
    "#ee7fac",
    "#008a17",
    "#6a4ce2",
    "#ec4647",
  ],
};
export const darkChart: ChartPaint = {
  background: "#191c1c",
  ink: "#f3f5f4",
  muted: "#9aa39f",
  grid: "#2c3130",
  axis: "#474e4c",
  series: [
    "#338ced",
    "#e76624",
    "#00a888",
    "#d28e05",
    "#e24d8b",
    "#0aac23",
    "#9887ef",
    "#eb6263",
  ],
};

export const blankChart = (type: ChartType = "columns"): Chart => ({
  type,
  title: "",
  subtitle: "",
  note: "",
  unit: "",
  language: "",
  corner: "",
  series: [],
  rows: [],
});

export function chartNumber(cell: string): number | null {
  const compact = cell.replace(/[\s\u00a0\u202f'’]/g, "");
  let end = compact.length;
  while (end && !/\d/.test(compact[end - 1])) end -= 1;
  if (!end) return null;
  const text = compact
    .slice(compact.search(/[\d+\-.,−]/), end)
    .replace("−", "-");
  const plain = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text)
    ? text.replaceAll(",", "")
    : text.replace(",", ".");
  const value = Number(plain);
  return Number.isFinite(value) ? value : null;
}

export function readCells(source: string): string[][] {
  const tabs = source.includes("\t");
  const cells: string[][] = [[""]];
  let quoted = false;
  const text = source.replace(/\r\n?/g, "\n");
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    const row = cells[cells.length - 1];
    const own = row.length - 1;
    if (quoted) {
      if (char === '"' && text[at + 1] === '"') {
        row[own] += '"';
        at += 1;
      } else if (char === '"') quoted = false;
      else row[own] += char;
    } else if (char === '"' && !row[own].trim()) {
      row[own] = "";
      quoted = true;
    } else if (char === (tabs ? "\t" : ",")) row.push("");
    else if (char === "\n") cells.push([""]);
    else row[own] += char;
  }
  return cells
    .map((row) => row.map((cell) => cell.trim()))
    .filter((row) => row.some(Boolean));
}

export function parseChart(source: string): Chart {
  const facts = new Map<string, string>();
  const data: string[] = [];
  for (const line of source.replace(/\r\n?/g, "\n").split("\n")) {
    const own = /^%%\s*(\w+)\s*(.*)$/.exec(line);
    if (own) facts.set(own[1].toLowerCase(), own[2].trim());
    else if (!/^```/.test(line)) data.push(line);
  }
  const [head = [], ...rows] = readCells(data.join("\n"));
  const wanted = facts.get("chart")?.toLowerCase();
  const width = Math.min(
    MAX_SERIES,
    Math.max(0, head.length - 1, ...rows.map((row) => row.length - 1)),
  );
  return {
    type: chartTypes.find((type) => type === wanted) ?? "columns",
    title: facts.get("title") ?? "",
    subtitle: facts.get("subtitle") ?? "",
    note: facts.get("note") ?? "",
    unit: (facts.get("unit") ?? "").slice(0, 12),
    language: /^[a-z]{2}$/.test(facts.get("language") ?? "")
      ? (facts.get("language") ?? "")
      : "",
    corner: head[0] ?? "",
    series: Array.from({ length: width }, (_, at) => head[at + 1] ?? ""),
    rows: rows.slice(0, MAX_POINTS).map(([label, ...cells]) => ({
      label,
      cells: Array.from({ length: width }, (_, at) => cells[at] ?? ""),
    })),
  };
}

export function writeChart(chart: Chart): string {
  const facts = [
    ["title", chart.title],
    ["subtitle", chart.subtitle],
    ["note", chart.note],
    ["unit", chart.unit],
    ["language", chart.language],
  ]
    .filter(([, value]) => value.trim())
    .map(([name, value]) => `%% ${name} ${value.replace(/\s+/g, " ").trim()}`);
  const cell = (value: string) =>
    /[",\n\t%]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  const rows = [
    [chart.corner, ...chart.series],
    ...chart.rows.map(({ label, cells }) => [label, ...cells]),
  ];
  return [
    `%% chart ${chart.type}`,
    ...facts,
    ...(chart.series.length || chart.rows.length
      ? rows.map((row) => row.map(cell).join(","))
      : []),
  ].join("\n");
}

export function chartFormat(chart: Pick<Chart, "unit" | "language">) {
  const { unit, language } = chart;
  const before = /^[$€£₴₽¥]$/.test(unit) && /^(?:|en)$/.test(language);
  const cache = new Map<string, Intl.NumberFormat>();
  const number = (value: number, compact: boolean) => {
    const size = Math.abs(value);
    const digits = compact ? 1 : size >= 1_000 ? 0 : size >= 1 ? 2 : 3;
    const key = `${compact}${digits}`;
    let format = cache.get(key);
    if (!format) {
      format = new Intl.NumberFormat(language || "en", {
        maximumFractionDigits: digits,
        notation: compact ? "compact" : "standard",
      });
      cache.set(key, format);
    }
    return format.format(value);
  };
  return (value: number, compact = false): string => {
    const text = number(value, compact);
    if (!unit) return text;
    if (before) return value < 0 ? `-${unit}${text.slice(1)}` : unit + text;
    return unit === "%" ? `${text}%` : `${text}\u00a0${unit}`;
  };
}

export function niceTicks(low: number, high: number, wanted = 5): number[] {
  if (low === high) return niceTicks(Math.min(0, low), high || 1, wanted);
  const rough = (high - low) / wanted;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((own) => own * power >= rough) ?? 10;
  const size = step * power;
  const first = Math.floor(low / size + 1e-9);
  const last = Math.ceil(high / size - 1e-9);
  return Array.from({ length: last - first + 1 }, (_, at) =>
    Number(((first + at) * size).toPrecision(12)),
  );
}

type Frame = Readonly<{
  left: number;
  top: number;
  right: number;
  bottom: number;
}>;

function barPath(
  x: number,
  y: number,
  width: number,
  height: number,
  end: "top" | "bottom" | "right" | "left" | "none",
): string {
  const r =
    end === "none"
      ? 0
      : Math.min(
          4,
          end === "top" || end === "bottom" ? width / 2 : height / 2,
          end === "top" || end === "bottom" ? height : width,
        );
  const [a, b, c, d] = [x, y, x + width, y + height].map(near);
  const tl = end === "top" || end === "left" ? r : 0;
  const tr = end === "top" || end === "right" ? r : 0;
  const br = end === "bottom" || end === "right" ? r : 0;
  const bl = end === "bottom" || end === "left" ? r : 0;
  const turn = (size: number, tx: number, ty: number) =>
    size ? `A${near(size)} ${near(size)} 0 0 1 ${near(tx)} ${near(ty)}` : "";
  return `M${near(a + tl)} ${b}L${near(c - tr)} ${b}${turn(tr, c, b + tr)}L${c} ${near(d - br)}${turn(br, c - br, d)}L${near(a + bl)} ${d}${turn(bl, a, d - bl)}L${a} ${near(b + tl)}${turn(tl, a + tl, b)}Z`;
}
const dot = (x: number, y: number, r: number) =>
  `M${near(x - r)} ${near(y)}A${r} ${r} 0 1 1 ${near(x + r)} ${near(y)}A${r} ${r} 0 1 1 ${near(x - r)} ${near(y)}Z`;

export function drawChart(
  chart: Chart,
  options: Readonly<{
    width: number;
    height: number;
    paint: ChartPaint;
    measure: Measure;
    other?: string;
  }>,
): ChartDrawing {
  const { width, height, paint, measure, other = "Other" } = options;
  const { type } = chart;
  const marks: SceneMark[] = [];
  const hits: ChartHit[] = [];
  const format = chartFormat(chart);
  const pad = 28;
  const table = chart.rows.map(({ label, cells }) => ({
    label,
    values: cells.map(chartNumber),
  }));
  const names = chart.series.map((name, at) => name || `${at + 1}`);
  const colour = (at: number) => paint.series[at % paint.series.length];
  const done = (): ChartDrawing => ({
    scene: { width, height, background: paint.background, marks },
    hits,
  });
  const line = (x1: number, y1: number, x2: number, y2: number, ink: string) =>
    marks.push(
      pathMark(`M${near(x1)} ${near(y1)}L${near(x2)} ${near(y2)}`, {
        stroke: ink,
      }),
    );

  let top = pad;
  if (chart.title) {
    marks.push(
      textMark(
        pad,
        top + 18,
        shorten(chart.title, width - pad * 2, 20, 600, measure),
        20,
        paint.ink,
        "start",
        600,
      ),
    );
    top += 32;
  }
  if (chart.subtitle) {
    marks.push(
      textMark(
        pad,
        top + 12,
        shorten(chart.subtitle, width - pad * 2, 14, 400, measure),
        14,
        paint.muted,
      ),
    );
    top += 26;
  }
  let bottom = height - pad;
  if (chart.note) {
    marks.push(
      textMark(
        pad,
        bottom,
        shorten(chart.note, width - pad * 2, 12, 400, measure),
        12,
        paint.muted,
      ),
    );
    bottom -= 28;
  }
  if (!table.length || !names.length) return done();

  if (type === "donut") {
    const parts = table
      .map(({ label, values }) => ({ label, value: values[0] ?? 0 }))
      .filter(({ value }) => value > 0);
    const slices =
      parts.length > MAX_SLICES + 1
        ? [
            ...parts.slice(0, MAX_SLICES),
            {
              label: other,
              value: parts
                .slice(MAX_SLICES)
                .reduce((sum, { value }) => sum + value, 0),
            },
          ]
        : parts;
    const total = slices.reduce((sum, { value }) => sum + value, 0);
    if (!total) return done();
    top += 8;
    const wide = width > (bottom - top) * 1.25;
    const listed = slices.length * 26;
    const r = Math.max(
      40,
      Math.min(
        wide ? (bottom - top) / 2 : (bottom - top - listed - 24) / 2,
        wide ? width * 0.24 : (width - pad * 2) / 2,
        190,
      ),
    );
    const list = wide
      ? Math.min(
          280,
          Math.max(
            ...slices.map(({ label }) => measure(label, 14, 400) + 100),
            150,
          ),
        )
      : width - pad * 2;
    const cx = wide ? (width - list - 48) / 2 : width / 2;
    const cy = wide ? (top + bottom) / 2 : top + r;
    const inner = r * 0.66;
    let turn = -Math.PI / 2;
    slices.forEach(({ label, value }, at) => {
      const share = value / total;
      const size = share * Math.PI * 2;
      const gap = slices.length > 1 ? Math.min(1 / r, size / 4) : 0;
      const spot = (angle: number, radius: number) =>
        `${near(cx + Math.cos(angle) * radius)} ${near(cy + Math.sin(angle) * radius)}`;
      const from = turn + gap;
      const to = turn + size - gap;
      const half = turn + size / 2;
      const far = size > Math.PI ? 1 : 0;
      marks.push(
        pathMark(
          slices.length === 1
            ? `${dot(cx, cy, near(r))}M${near(cx - inner)} ${near(cy)}A${near(inner)} ${near(inner)} 0 1 0 ${near(cx + inner)} ${near(cy)}A${near(inner)} ${near(inner)} 0 1 0 ${near(cx - inner)} ${near(cy)}Z`
            : `M${spot(from, r)}A${near(r)} ${near(r)} 0 ${far} 1 ${spot(to, r)}L${spot(to, inner)}A${near(inner)} ${near(inner)} 0 ${far} 0 ${spot(from, inner)}Z`,
          { fill: colour(at) },
        ),
      );
      const x = wide ? cx + r + 48 : pad;
      const y = (wide ? cy - listed / 2 : cy + r + 24) + at * 26;
      const percent = `${near(Math.round(share * 1_000) / 10).toLocaleString(chart.language || "en")}%`;
      const middle = (r + inner) / 2;
      marks.push(
        rectMark(x, y + 7, 10, 10, colour(at), 3),
        textMark(
          x + 20,
          y + 17,
          shorten(label, list - 80, 14, 400, measure),
          14,
          paint.ink,
        ),
        textMark(x + list, y + 17, percent, 14, paint.muted, "end"),
      );
      const hit = {
        at: {
          x: cx + Math.cos(half) * middle,
          y: cy + Math.sin(half) * middle,
        },
        title: label,
        values: [
          {
            name: percent,
            value: format(value),
            colour: colour(at),
          },
        ],
      };
      hits.push({ ...hit, x, y, width: list, height: 26 });
      const steps = Math.max(1, Math.ceil(size / 0.35));
      for (let step = 0; step < steps; step += 1) {
        const angle = turn + (size * (step + 0.5)) / steps;
        const reach = (r - inner) / 2 + 4;
        hits.push({
          ...hit,
          x: cx + Math.cos(angle) * middle - reach,
          y: cy + Math.sin(angle) * middle - reach,
          width: reach * 2,
          height: reach * 2,
        });
      }
      turn += size;
    });
    const sum = format(total, total >= 100_000);
    marks.push(
      textMark(
        cx,
        cy + r * 0.1,
        sum,
        Math.min(r * 0.3, (inner * 1.6) / Math.max(1, measure(sum, 1, 600))),
        paint.ink,
        "middle",
        600,
      ),
    );
    return done();
  }

  const scatter = type === "scatter";
  if (!scatter && names.length > 1) {
    let x = pad;
    let y = top + 8;
    names.forEach((name, at) => {
      const text = shorten(name, 220, 13, 400, measure);
      const wide = measure(text, 13, 400) + 36;
      if (x > pad && x + wide > width - pad) {
        x = pad;
        y += 22;
      }
      marks.push(
        rectMark(x, y - 5, 10, 10, colour(at), 3),
        textMark(x + 16, y + 4.5, text, 13, paint.muted),
      );
      x += wide;
    });
    top = y + 24;
  } else top += 10;

  const flat = table.flatMap(({ values }) =>
    values.filter((value): value is number => value !== null),
  );
  if (!flat.length) return done();

  if (scatter) {
    const points = table.flatMap(({ label, values }) =>
      values[0] !== null &&
      values[0] !== undefined &&
      values[1] !== null &&
      values[1] !== undefined
        ? [{ label, x: values[0], y: values[1] }]
        : [],
    );
    if (!points.length) return done();
    const xs = points.map(({ x }) => x);
    const ys = points.map(({ y }) => y);
    const across = niceTicks(Math.min(...xs), Math.max(...xs), 6);
    const up = niceTicks(Math.min(...ys), Math.max(...ys));
    const plain = chartFormat({ ...chart, unit: "" });
    const side = Math.max(...up.map((tick) => measure(plain(tick), 12, 400)));
    const frame: Frame = {
      left: pad + side + 10,
      top: top + 18,
      right: width - pad - 8,
      bottom: bottom - 44,
    };
    const place = (
      value: number,
      ticks: readonly number[],
      a: number,
      b: number,
    ) =>
      a + ((value - ticks[0]) / (ticks[ticks.length - 1] - ticks[0])) * (b - a);
    for (const tick of up) {
      const y = place(tick, up, frame.bottom, frame.top);
      line(frame.left, y, frame.right, y, paint.grid);
      marks.push(
        textMark(frame.left - 10, y + 4, plain(tick), 12, paint.muted, "end"),
      );
    }
    for (const tick of across)
      marks.push(
        textMark(
          place(tick, across, frame.left, frame.right),
          frame.bottom + 20,
          plain(tick),
          12,
          paint.muted,
          "middle",
        ),
      );
    marks.push(
      textMark(pad, top + 4, names[1] ?? "", 12, paint.muted),
      textMark(
        frame.right,
        frame.bottom + 40,
        names[0],
        12,
        paint.muted,
        "end",
      ),
    );
    for (const point of points) {
      const x = place(point.x, across, frame.left, frame.right);
      const y = place(point.y, up, frame.bottom, frame.top);
      marks.push(
        pathMark(dot(x, y, 6), {
          fill: colour(0),
          stroke: paint.background,
          line: 2,
        }),
      );
      if (points.length <= 14 && point.label) {
        const over = x + 10 + measure(point.label, 12, 400) > width - 8;
        marks.push(
          textMark(
            over ? x - 10 : x + 10,
            y + 4,
            point.label,
            12,
            paint.ink,
            over ? "end" : "start",
          ),
        );
      }
      hits.push({
        x: x - 12,
        y: y - 12,
        width: 24,
        height: 24,
        at: { x, y },
        title: point.label,
        values: [
          { name: names[0], value: plain(point.x), colour: colour(0) },
          { name: names[1] ?? "", value: plain(point.y), colour: colour(0) },
        ],
      });
    }
    return done();
  }

  const stacked = type === "stacked";
  const sideways = type === "bars";
  const drawn = type === "line" || type === "area";
  const sums = table.map(({ values }) =>
    values.reduce<readonly [number, number]>(
      ([down, up], value) =>
        value === null
          ? [down, up]
          : value < 0
            ? [down + value, up]
            : [down, up + value],
      [0, 0],
    ),
  );
  const low = stacked
    ? Math.min(...sums.map(([down]) => down))
    : Math.min(...flat);
  const high = stacked
    ? Math.max(...sums.map(([, up]) => up))
    : Math.max(...flat);
  const close = type === "line" && low > 0 && high - low < high * 0.35;
  const ticks = niceTicks(
    close ? low : Math.min(0, low),
    Math.max(close ? high : 0, high),
  );
  const first = ticks[0];
  const last = ticks[ticks.length - 1];
  const compact = Math.max(Math.abs(first), Math.abs(last)) >= 10_000;
  const tickText = (tick: number) => format(tick, compact);
  const zero = Math.max(first, Math.min(last, 0));
  const alone = names.length === 1;
  const valuesOf = (row: (typeof table)[number]) =>
    row.values.flatMap((value, at) =>
      value === null
        ? []
        : [{ name: names[at], value: format(value), colour: colour(at) }],
    );

  if (sideways) {
    const label = Math.min(
      width * 0.34,
      Math.max(...table.map((row) => measure(row.label, 13, 400))),
    );
    const caps = alone && table.length <= 30;
    const cap = caps
      ? Math.max(...flat.map((value) => measure(format(value), 12, 600))) + 10
      : 0;
    const frame: Frame = {
      left: pad + label + 12 + (first < 0 && caps ? cap : 0),
      top,
      right: width - pad - cap,
      bottom: bottom - (caps ? 0 : 22),
    };
    const spot = (value: number) =>
      frame.left +
      ((value - first) / (last - first)) * (frame.right - frame.left);
    if (!caps)
      for (const tick of ticks) {
        line(spot(tick), frame.top, spot(tick), frame.bottom, paint.grid);
        marks.push(
          textMark(
            spot(tick),
            frame.bottom + 18,
            tickText(tick),
            12,
            paint.muted,
            "middle",
          ),
        );
      }
    const band = (frame.bottom - frame.top) / table.length;
    const thick = Math.max(
      1,
      Math.min(24, (band * 0.72 - (names.length - 1) * 2) / names.length),
    );
    table.forEach((row, index) => {
      const middle = frame.top + band * (index + 0.5);
      if (band >= 13)
        marks.push(
          textMark(
            pad + label,
            middle + 4.5,
            shorten(row.label, label + 1, 13, 400, measure),
            13,
            paint.ink,
            "end",
          ),
        );
      const whole = thick * names.length + 2 * (names.length - 1);
      row.values.forEach((value, at) => {
        if (value === null || value === 0) return;
        const from = Math.min(spot(zero), spot(value));
        const size = Math.abs(spot(value) - spot(zero));
        marks.push(
          pathMark(
            barPath(
              from,
              middle - whole / 2 + at * (thick + 2),
              Math.max(1, size),
              thick,
              value < 0 ? "left" : "right",
            ),
            { fill: colour(at) },
          ),
        );
        if (caps && band >= 13)
          marks.push(
            textMark(
              spot(value) + (value < 0 ? -8 : 8),
              middle + 4.5,
              format(value),
              12,
              paint.ink,
              value < 0 ? "end" : "start",
              600,
            ),
          );
      });
      hits.push({
        x: pad,
        y: middle - band / 2,
        width: width - pad * 2,
        height: band,
        at: {
          x: Math.max(...row.values.map((value) => spot(value ?? zero))),
          y: middle,
        },
        title: row.label,
        values: valuesOf(row),
      });
    });
    line(spot(zero), frame.top, spot(zero), frame.bottom, paint.axis);
    return done();
  }

  const side = Math.max(
    ...ticks.map((tick) => measure(tickText(tick), 12, 400)),
  );
  const ends = drawn && names.length <= 4 && table.length > 1;
  const tail = ends
    ? Math.max(
        0,
        ...names.map((_, at) => {
          const value = table[table.length - 1].values[at];
          return value === null || value === undefined
            ? 0
            : measure(format(value, compact), 12, 600) + 12;
        }),
      )
    : 0;
  const frame: Frame = {
    left: pad + side + 10,
    top: top + 8,
    right: width - pad - tail,
    bottom: bottom - 26,
  };
  const spot = (value: number) =>
    frame.bottom -
    ((value - first) / (last - first)) * (frame.bottom - frame.top);
  for (const tick of ticks) {
    line(
      frame.left,
      spot(tick),
      frame.right,
      spot(tick),
      tick === zero ? paint.axis : paint.grid,
    );
    marks.push(
      textMark(
        frame.left - 10,
        spot(tick) + 4,
        tickText(tick),
        12,
        paint.muted,
        "end",
      ),
    );
  }
  const band =
    (frame.right - frame.left) /
    (drawn ? Math.max(1, table.length - 1) : table.length);
  const column = (index: number) =>
    frame.left + (drawn ? index * band : (index + 0.5) * band);
  const widest = Math.max(...table.map((row) => measure(row.label, 12, 400)));
  const each = Math.max(
    1,
    Math.ceil((Math.min(widest, 110) + 12) / Math.max(1, band)),
  );
  table.forEach((row, index) => {
    if (index % each) return;
    const text = shorten(
      row.label,
      Math.max(24, band * each - 6),
      12,
      400,
      measure,
    );
    const half = measure(text, 12, 400) / 2;
    marks.push(
      textMark(
        Math.max(pad + half, Math.min(width - pad - half, column(index))),
        frame.bottom + 20,
        text,
        12,
        paint.muted,
        "middle",
      ),
    );
  });

  if (drawn) {
    const finals: number[] = [];
    names.forEach((_, at) => {
      const runs: [number, number][][] = [[]];
      table.forEach((row, index) => {
        const value = row.values[at];
        if (value === null || value === undefined) runs.push([]);
        else runs[runs.length - 1].push([column(index), spot(value)]);
      });
      for (const run of runs) {
        if (!run.length) continue;
        const d = run
          .map(([x, y], index) => `${index ? "L" : "M"}${near(x)} ${near(y)}`)
          .join("");
        if (type === "area" && run.length > 1)
          marks.push(
            pathMark(
              `${d}L${near(run[run.length - 1][0])} ${near(spot(zero))}L${near(run[0][0])} ${near(spot(zero))}Z`,
              { fill: colour(at), opacity: 0.12 },
            ),
          );
        if (run.length > 1)
          marks.push(pathMark(d, { stroke: colour(at), line: 2 }));
        else
          marks.push(
            pathMark(dot(run[0][0], run[0][1], 4), { fill: colour(at) }),
          );
      }
      const value = table[table.length - 1].values[at];
      if (!ends || value === null || value === undefined) return;
      const x = column(table.length - 1);
      const y = spot(value);
      marks.push(
        pathMark(dot(x, y, 5), {
          fill: colour(at),
          stroke: paint.background,
          line: 2,
        }),
      );
      if (finals.every((known) => Math.abs(known - y) >= 15))
        marks.push(
          textMark(
            x + 10,
            y + 4,
            format(value, compact),
            12,
            paint.ink,
            "start",
            600,
          ),
        );
      finals.push(y);
    });
  } else {
    const groups = stacked ? 1 : names.length;
    const thick = Math.max(
      1,
      Math.min(24, (band * 0.72 - (groups - 1) * 2) / groups),
    );
    const whole = thick * groups + 2 * (groups - 1);
    const caps =
      alone &&
      table.every(
        ({ values }) =>
          values[0] === null ||
          measure(format(values[0], compact), 12, 600) + 6 <= band,
      );
    table.forEach((row, index) => {
      let [up, down] = [zero, zero];
      const tops = row.values.reduce<readonly [number, number]>(
        ([over, under], value, at) =>
          value === null || value === 0
            ? [over, under]
            : value > 0
              ? [at, under]
              : [over, at],
        [-1, -1],
      );
      row.values.forEach((value, at) => {
        if (value === null || value === 0) return;
        const x = column(index) - whole / 2 + (stacked ? 0 : at * (thick + 2));
        const from = stacked ? (value < 0 ? down : up) : zero;
        const to = from + value;
        if (stacked && value < 0) down = to;
        else if (stacked) up = to;
        const outer = !stacked || tops[value < 0 ? 1 : 0] === at;
        const gap = stacked && !outer ? 2 : 0;
        const y = Math.min(spot(from), spot(to)) + (value > 0 ? gap : 0);
        const size = Math.abs(spot(to) - spot(from)) - gap;
        marks.push(
          pathMark(
            barPath(
              x,
              y,
              thick,
              Math.max(1, size),
              outer ? (value < 0 ? "bottom" : "top") : "none",
            ),
            { fill: colour(at) },
          ),
        );
        if (caps)
          marks.push(
            textMark(
              column(index),
              value < 0 ? spot(to) + 16 : spot(to) - 7,
              format(value, compact),
              12,
              paint.ink,
              "middle",
              600,
            ),
          );
      });
    });
  }
  table.forEach((row, index) => {
    const known = row.values.filter((value): value is number => value !== null);
    hits.push({
      x: column(index) - band / 2,
      y: frame.top,
      width: band,
      height: frame.bottom - frame.top,
      at: {
        x: column(index),
        y: spot(stacked ? sums[index][1] : Math.max(zero, ...known)),
      },
      title: row.label,
      values: valuesOf(row),
    });
  });
  return done();
}
