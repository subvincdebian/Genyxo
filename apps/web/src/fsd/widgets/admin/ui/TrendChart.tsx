"use client";
import { useEffect, useId, useRef, useState } from "react";
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
  type ChartDataset,
} from "chart.js";
import { useFormat, useWords, type Unit } from "@/features/admin";
import { Empty, Panel } from "./States";
import { Help } from "./Metrics";
import styles from "./portal.module.css";

Chart.register(
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
);

export interface Series {
  label: string;
  values: (number | null)[];
  color?: 1 | 2 | 3 | 4;
}

function useThemeName() {
  const [theme, setTheme] = useState("");
  useEffect(() => {
    const root = document.documentElement;
    const read = () =>
      setTheme(`${root.dataset.theme}${root.getAttribute("style") ?? ""}`);
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme", "style"],
    });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export function TrendChart({
  title,
  help,
  days,
  series,
  unit = "count",
  kind = "line",
  stacked = false,
}: {
  title: string;
  help?: string;
  days: string[];
  series: Series[];
  unit?: Unit;
  kind?: "line" | "bar";
  stacked?: boolean;
}) {
  const w = useWords();
  const format = useFormat();
  const id = useId();
  const theme = useThemeName();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [table, setTable] = useState(false);
  const empty = series.every(({ values }) => values.every((value) => !value));

  useEffect(() => {
    const element = canvas.current;
    if (!element || !theme) return;
    const css = getComputedStyle(element);
    const token = (name: string) => css.getPropertyValue(name).trim();
    const font = { family: css.fontFamily, size: 11.5 };
    const datasets = series.map(
      ({ label, values, color }, index): ChartDataset<"line" | "bar"> => {
        const paint = token(`--chart-${color ?? index + 1}`);
        return kind === "bar"
          ? {
              type: "bar",
              label,
              data: values,
              backgroundColor: paint,
              borderColor: token("--gx-surface"),
              borderWidth: stacked ? { top: 1 } : 0,
              borderRadius: 4,
              maxBarThickness: 26,
              categoryPercentage: 0.8,
              barPercentage: 0.92,
            }
          : {
              type: "line",
              label,
              data: values,
              borderColor: paint,
              backgroundColor: paint,
              borderWidth: 2,
              borderJoinStyle: "round",
              borderCapStyle: "round",
              pointRadius: values.length === 1 ? 4 : 0,
              pointHoverRadius: 4,
              pointHoverBorderWidth: 2,
              pointHoverBorderColor: token("--gx-surface"),
              tension: 0,
            };
      },
    );
    const chart = new Chart<"line" | "bar">(element, {
      type: kind,
      data: { labels: days.map((day) => format.day(day)), datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          x: {
            stacked,
            grid: { display: false },
            border: { color: token("--gx-border-strong") },
            ticks: {
              color: token("--gx-muted"),
              font,
              maxRotation: 0,
              autoSkipPadding: 22,
            },
          },
          y: {
            stacked,
            beginAtZero: true,
            grid: { color: token("--gx-border") },
            border: { display: false },
            ticks: {
              color: token("--gx-muted"),
              font,
              maxTicksLimit: 5,
              ...(unit === "count" ? { precision: 0 } : {}),
              callback: (value) => format.unit(Number(value), unit, true),
            },
          },
        },
        plugins: {
          tooltip: {
            backgroundColor: token("--gx-elevated"),
            borderColor: token("--gx-border-strong"),
            borderWidth: 1,
            titleColor: token("--gx-muted"),
            bodyColor: token("--gx-text"),
            titleFont: { ...font, weight: 500 },
            bodyFont: { ...font, size: 13 },
            padding: 11,
            cornerRadius: 10,
            boxWidth: 8,
            boxHeight: 8,
            boxPadding: 5,
            usePointStyle: true,
            callbacks: {
              title: ([item]) => format.longDay(days[item.dataIndex]),
              label: ({ dataset, parsed }) =>
                ` ${dataset.label}: ${format.unit(parsed.y, unit)}`,
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [days, series, unit, kind, stacked, format, theme, table]);

  return (
    <Panel
      title={
        <span className={styles.withHelp}>
          {title}
          {help && <Help text={help} />}
        </span>
      }
      actions={
        !empty && (
          <button
            type="button"
            className={styles.textButton}
            aria-pressed={table}
            onClick={() => setTable(!table)}
          >
            {w(table ? "as_chart" : "as_table")}
          </button>
        )
      }
    >
      {series.length > 1 && !empty && (
        <ul className={styles.legend}>
          {series.map(({ label, color }, index) => (
            <li key={label} data-color={color ?? index + 1}>
              {label}
            </li>
          ))}
        </ul>
      )}
      {empty ? (
        <Empty>{w("no_data_period")}</Empty>
      ) : table ? (
        <div className={styles.chartTable} tabIndex={0} aria-label={title}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{w("date")}</th>
                {series.map(({ label }) => (
                  <th scope="col" key={label} data-number="">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days
                .map((day, index) => (
                  <tr key={day}>
                    <th scope="row">{format.longDay(day)}</th>
                    {series.map(({ label, values }) => (
                      <td key={label} data-number="">
                        {format.unit(values[index] ?? null, unit)}
                      </td>
                    ))}
                  </tr>
                ))
                .reverse()}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.chart}>
          <canvas
            ref={canvas}
            id={id}
            role="img"
            aria-label={`${title}. ${w("chart_hint")}`}
          />
        </div>
      )}
    </Panel>
  );
}
