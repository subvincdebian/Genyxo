"use client";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useLanguage } from "@/shared/i18n";
import { niceTicks, parseNumber, type ChartKind, type ChartPlan, type TableData } from "../lib/table-data";
import styles from "./DataTable.module.css";

const MAX_POINTS = 60;
const color = (slot: number) => `var(--gx-series-${(slot % 8) + 1})`;

/** Bar from the baseline x0 to x1, rounded only at its data end. */
function barPath(x0: number, x1: number, y: number, height: number) {
  const width = Math.abs(x1 - x0);
  const r = Math.min(4, width, height / 2);
  if (width < 0.5) return "";
  if (x1 >= x0)
    return `M${x0},${y}H${x1 - r}Q${x1},${y} ${x1},${y + r}V${y + height - r}Q${x1},${y + height} ${x1 - r},${y + height}H${x0}Z`;
  return `M${x0},${y}H${x1 + r}Q${x1},${y} ${x1},${y + r}V${y + height - r}Q${x1},${y + height} ${x1 + r},${y + height}H${x0}Z`;
}

function arc(cx: number, cy: number, outer: number, inner: number, start: number, end: number) {
  const point = (radius: number, angle: number) => [cx + radius * Math.sin(angle), cy - radius * Math.cos(angle)];
  const large = end - start > Math.PI ? 1 : 0;
  const [x1, y1] = point(outer, start);
  const [x2, y2] = point(outer, end);
  const [x3, y3] = point(inner, end);
  const [x4, y4] = point(inner, start);
  return `M${x1},${y1}A${outer},${outer} 0 ${large} 1 ${x2},${y2}L${x3},${y3}A${inner},${inner} 0 ${large} 0 ${x4},${y4}Z`;
}

type Tip = { x: number; y: number; title: string; lines: { slot: number; name: string; value: string }[] } | null;

/**
 * A table's numbers drawn as a chart: bars for categories, a line over time,
 * a donut for the parts of one whole. Every mark has a tooltip with the
 * value exactly as the table writes it; the table stays one tap away.
 */
export function TableChart({ table, plan }: { table: TableData; plan: ChartPlan }) {
  const { t, lang } = useLanguage();
  const [kind, setKind] = useState<ChartKind>(plan.kind);
  const [visible, setVisible] = useState<number[]>(plan.visible);
  const [width, setWidth] = useState(560);
  const [tip, setTip] = useState<Tip>(null);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const rows = table.rows.slice(0, MAX_POINTS);
  const label = (row: number) => (plan.labelColumn === null ? String(row + 1) : rows[row][plan.labelColumn]?.text.trim() || "—");
  const name = (column: number) => table.head[column]?.text.trim() || `${t("chat.table.column", "Column")} ${column + 1}`;
  const value = (row: number, column: number) => parseNumber(rows[row][column]?.text || "");
  const shown = plan.series.filter((column) => visible.includes(column));
  const compact = useMemo(() => new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 }), [lang]);
  const percent = useMemo(() => new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 1 }), [lang]);
  const slotOf = (column: number) => plan.series.indexOf(column);
  const tipFor = (row: number): Tip => ({
    x: 0,
    y: 0,
    title: label(row),
    lines: shown.map((column) => ({ slot: slotOf(column), name: name(column), value: rows[row][column]?.text.trim() || "—" })),
  });
  const place = (event: ReactPointerEvent, next: Tip) => {
    const box = frame.current!.getBoundingClientRect();
    setTip(next && { ...next, x: event.clientX - box.left, y: event.clientY - box.top });
  };

  const toggle = (column: number) =>
    setVisible((list) => (list.includes(column) ? (list.length > 1 ? list.filter((item) => item !== column) : list) : [...list, column]));

  let svg: React.ReactNode = null;
  let height = 240;
  const all = shown.flatMap((column) => rows.map((_, row) => value(row, column))).filter(Number.isFinite);
  const ticks = niceTicks(Math.min(...all, 0), Math.max(...all, 0));
  const low = ticks[0];
  const high = ticks[ticks.length - 1];

  if (kind === "bar") {
    const longest = Math.max(...rows.map((_, row) => label(row).length));
    const left = Math.min(Math.round(width * 0.38), Math.max(48, longest * 6.6 + 14));
    const right = 16;
    const thickness = shown.length > 1 ? 10 : 16;
    const band = shown.length * thickness + (shown.length - 1) * 2 + 14;
    const top = 6;
    height = top + rows.length * band + 26;
    const x = (amount: number) => left + ((amount - low) / (high - low || 1)) * (width - left - right);
    svg = (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t("chat.table.chart_bar", "Bar chart")}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line className={tick === 0 ? styles.axis : styles.grid} x1={x(tick)} x2={x(tick)} y1={top} y2={height - 22} />
            <text className={styles.tick} x={x(tick)} y={height - 6} textAnchor="middle">{compact.format(tick)}</text>
          </g>
        ))}
        {rows.map((_, row) => {
          const y = top + row * band;
          const text = label(row);
          const clipped = text.length * 6.6 > left - 12 ? `${text.slice(0, Math.max(3, Math.floor((left - 18) / 6.6)))}…` : text;
          return (
            <g key={row} onPointerMove={(event) => place(event, tipFor(row))} onPointerLeave={() => setTip(null)}>
              <rect className={styles.hit} x={0} y={y} width={width} height={band} />
              <text className={styles.category} x={left - 8} y={y + band / 2} dominantBaseline="middle" textAnchor="end">
                <title>{text}</title>
                {clipped}
              </text>
              {shown.map((column, index) => {
                const amount = value(row, column);
                if (!Number.isFinite(amount)) return null;
                return <path key={column} d={barPath(x(0), x(amount), y + 7 + index * (thickness + 2), thickness)} fill={color(slotOf(column))} />;
              })}
            </g>
          );
        })}
      </svg>
    );
  } else if (kind === "line") {
    const left = 46;
    const right = 18;
    const top = 12;
    const bottom = 28;
    height = 260;
    const step = rows.length > 1 ? (width - left - right) / (rows.length - 1) : 0;
    const x = (row: number) => left + row * step;
    const y = (amount: number) => top + (1 - (amount - low) / (high - low || 1)) * (height - top - bottom);
    const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor((width - left) / 72))));
    const nearest = (event: ReactPointerEvent<SVGSVGElement>) => {
      const box = event.currentTarget.getBoundingClientRect();
      return Math.max(0, Math.min(rows.length - 1, Math.round((event.clientX - box.left - left) / (step || 1))));
    };
    const hover = tip ? rows.findIndex((_, row) => label(row) === tip.title) : -1;
    svg = (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={t("chat.table.chart_line", "Line chart")}
        onPointerMove={(event) => place(event, tipFor(nearest(event)))}
        onPointerLeave={() => setTip(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line className={tick === 0 ? styles.axis : styles.grid} x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} />
            <text className={styles.tick} x={left - 8} y={y(tick)} dominantBaseline="middle" textAnchor="end">{compact.format(tick)}</text>
          </g>
        ))}
        {rows.map((_, row) =>
          row % every === 0 || row === rows.length - 1 ? (
            <text key={row} className={styles.tick} x={x(row)} y={height - 8} textAnchor={row === 0 ? "start" : row === rows.length - 1 ? "end" : "middle"}>
              {label(row)}
            </text>
          ) : null,
        )}
        {hover >= 0 && <line className={styles.crosshair} x1={x(hover)} x2={x(hover)} y1={top} y2={height - bottom} />}
        {shown.map((column) => {
          const points = rows.map((_, row) => [row, value(row, column)] as const).filter(([, amount]) => Number.isFinite(amount));
          const d = points.map(([row, amount], index) => `${index ? "L" : "M"}${x(row)},${y(amount)}`).join("");
          return (
            <g key={column}>
              <path d={d} fill="none" stroke={color(slotOf(column))} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {(rows.length <= 24 || hover >= 0) &&
                points
                  .filter(([row]) => rows.length <= 24 || row === hover)
                  .map(([row, amount]) => <circle key={row} className={styles.marker} cx={x(row)} cy={y(amount)} r={4} fill={color(slotOf(column))} />)}
            </g>
          );
        })}
      </svg>
    );
  } else {
    const column = plan.series[0];
    const amounts = rows.map((_, row) => Math.max(0, value(row, column)) || 0);
    const total = amounts.reduce((sum, amount) => sum + amount, 0) || 1;
    height = 220;
    const cx = width / 2;
    const cy = height / 2;
    const outer = 96;
    const starts = amounts.map((_, row) => (amounts.slice(0, row).reduce((sum, amount) => sum + amount, 0) / total) * Math.PI * 2);
    svg = (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t("chat.table.chart_pie", "Donut chart")}>
        {amounts.map((amount, row) => {
          const start = starts[row];
          const d = arc(cx, cy, outer, 58, start, Math.min(start + (amount / total) * Math.PI * 2, start + Math.PI * 2 - 1e-4));
          return (
            <path
              key={row}
              className={styles.slice}
              d={d}
              fill={color(row)}
              onPointerMove={(event) => place(event, { x: 0, y: 0, title: label(row), lines: [{ slot: row, name: name(column), value: `${rows[row][column]?.text.trim()} · ${percent.format(amount / total)}` }] })}
              onPointerLeave={() => setTip(null)}
            />
          );
        })}
        <text className={styles.donutTotal} x={cx} y={cy - 4} textAnchor="middle">{compact.format(total)}</text>
        <text className={styles.tick} x={cx} y={cy + 16} textAnchor="middle">{name(column)}</text>
      </svg>
    );
  }

  const kindLabel = { bar: t("chat.table.bars", "Bars"), line: t("chat.table.line", "Line"), pie: t("chat.table.donut", "Donut") };
  const subject = plan.labelColumn === null ? "" : ` ${t("chat.table.by", "by")} ${name(plan.labelColumn).toLowerCase()}`;

  return (
    <figure className={styles.chart}>
      <div className={styles.chartBar}>
        <figcaption className={styles.chartTitle}>
          {(kind === "pie" ? [plan.series[0]] : shown).map(name).join(", ")}
          {subject}
        </figcaption>
        {plan.kinds.length > 1 && (
          <div className={styles.segmented} role="radiogroup" aria-label={t("chat.table.chart_type", "Chart type")}>
            {plan.kinds.map((option) => (
              <button key={option} type="button" role="radio" aria-checked={kind === option} onClick={() => { setKind(option); setTip(null); }}>
                {kindLabel[option]}
              </button>
            ))}
          </div>
        )}
      </div>
      {kind !== "pie" && plan.series.length > 1 && (
        <div className={styles.legend}>
          {plan.series.map((column) => (
            <button key={column} type="button" aria-pressed={visible.includes(column)} onClick={() => toggle(column)}>
              <span className={styles.swatch} style={{ background: color(slotOf(column)) }} aria-hidden="true" />
              {name(column)}
            </button>
          ))}
        </div>
      )}
      {kind === "pie" && (
        <ul className={styles.legend}>
          {rows.map((_, row) => (
            <li key={row}>
              <span className={styles.swatch} style={{ background: color(row) }} aria-hidden="true" />
              {label(row)}
            </li>
          ))}
        </ul>
      )}
      <div ref={frame} className={styles.plot} style={{ height }}>
        {svg}
        {tip && (
          <div className={styles.tooltip} role="tooltip" style={{ left: Math.min(tip.x + 14, width - 190), top: Math.max(0, tip.y - 12) }}>
            <strong>{tip.title}</strong>
            {tip.lines.map((line) => (
              <span key={line.name}>
                <i style={{ background: color(line.slot) }} aria-hidden="true" />
                {line.name}
                <b>{line.value}</b>
              </span>
            ))}
          </div>
        )}
      </div>
      {table.rows.length > MAX_POINTS && (
        <p className={styles.note}>
          {t("chat.table.first_rows", "Showing the first {count} rows").replace("{count}", String(MAX_POINTS))}
        </p>
      )}
    </figure>
  );
}
