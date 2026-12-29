import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import {
  chartTypes,
  darkChart,
  drawChart,
  lightChart,
  MAX_POINTS,
  MAX_SERIES,
  parseChart,
  readCells,
  writeChart,
  type Chart,
  type ChartHit,
  type ChartType,
} from "@genyxo/contracts/chart-core";
import { themeKey, watchTheme } from "./diagram-engine";
import type { IconName } from "./icons";
import { commandKey } from "./platform";
import { usePreferences } from "./preferences-context";
import { measure, SceneMarks, useSceneFonts } from "./scene-view";
import { Button, Icon, IconButton, Menu } from "./ui";
import { useSource, type EditorProps } from "./use-source";

const icons: Readonly<Record<ChartType, IconName>> = {
  columns: "chart",
  stacked: "stacked",
  bars: "bars",
  line: "trend",
  area: "area",
  donut: "donut",
  scatter: "scatter",
};
const starters: readonly ChartType[] = ["columns", "line", "bars", "donut"];
const color = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const isDark = () =>
  Number.parseInt(themeKey().slice(1, 3) || "ff", 16) < 128;

export function ChartEditor(props: EditorProps) {
  const { editable, live, label } = props;
  const { t, lang } = usePreferences();
  const { model, now, change, step } = useSource(props, parseChart, writeChart);
  const theme = useSyncExternalStore(watchTheme, themeKey);
  const fonts = useSceneFonts();
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hit, setHit] = useState<ChartHit | null>(null);
  const [data, setData] = useState(true);
  const blank = !model.rows.length && !model.series.length;

  useLayoutEffect(() => {
    const box = stage.current;
    if (!box) return;
    const look = () =>
      setSize({ width: box.clientWidth, height: box.clientHeight });
    look();
    const watcher = new ResizeObserver(look);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [blank]);

  const other = t("Other", "Другое");
  const drawing = useMemo(
    () =>
      size.width > 80 && size.height > 80 && fonts
        ? drawChart(
            { ...model, language: model.language || lang },
            {
              ...size,
              paint: {
                ...(isDark() ? darkChart : lightChart),
                background: theme && color("--raised"),
              },
              measure,
              other,
            },
          )
        : null,
    [fonts, lang, model, other, size, theme],
  );

  const names: Readonly<Record<ChartType, string>> = {
    columns: t("Columns", "Столбцы"),
    stacked: t("Stacked", "С накоплением"),
    bars: t("Bars", "Полосы"),
    line: t("Line", "Линия"),
    area: t("Area", "Область"),
    donut: t("Donut", "Кольцо"),
    scatter: t("Scatter", "Точки"),
  };
  const hints: Readonly<Partial<Record<ChartType, string>>> = {
    columns: t("Compare several groups", "Сравнить несколько групп"),
    line: t("Show change over time", "Показать динамику"),
    bars: t("Rank long names", "Расставить длинные названия"),
    donut: t("Show parts of a whole", "Показать части целого"),
  };
  const patch = (own: Partial<Chart>, soon = false) =>
    change(
      { ...now.current, language: now.current.language || lang, ...own },
      soon,
    );

  const start = (type: ChartType) => {
    const many = type === "columns" || type === "line";
    const labels =
      type === "columns" || type === "line"
        ? [1, 2, 3, 4].map((at) => t(`Quarter ${at}`, `Квартал ${at}`))
        : [1, 2, 3, 4].map((at) => t(`Item ${at}`, `Пункт ${at}`));
    const first = [40, 55, 48, 72];
    const second = [30, 34, 46, 51];
    patch({
      type,
      title: t("New chart", "Новый график"),
      corner: "",
      series: many
        ? [t("Series 1", "Ряд 1"), t("Series 2", "Ряд 2")]
        : [t("Amount", "Количество")],
      rows: labels.map((own, at) => ({
        label: own,
        cells: many
          ? [String(first[at]), String(second[at])]
          : [String(first[3 - at])],
      })),
    });
  };

  const setCell = (row: number, column: number, value: string) => {
    const { rows, series } = now.current;
    if (row < 0)
      return column < 0
        ? patch({ corner: value }, true)
        : patch(
            { series: series.map((own, at) => (at === column ? value : own)) },
            true,
          );
    patch(
      {
        rows: rows.map((own, at) =>
          at !== row
            ? own
            : column < 0
              ? { ...own, label: value }
              : {
                  ...own,
                  cells: own.cells.map((cell, place) =>
                    place === column ? value : cell,
                  ),
                },
        ),
      },
      true,
    );
  };
  const addRow = () => {
    const { rows, series } = now.current;
    if (rows.length < MAX_POINTS)
      patch({ rows: [...rows, { label: "", cells: series.map(() => "") }] });
  };
  const addSeries = () => {
    const { rows, series } = now.current;
    if (series.length >= MAX_SERIES) return;
    const at = series.length + 1;
    patch({
      series: [...series, t(`Series ${at}`, `Ряд ${at}`)],
      rows: rows.map((row) => ({ ...row, cells: [...row.cells, ""] })),
    });
  };
  const paste = (
    event: ClipboardEvent<HTMLInputElement>,
    row: number,
    column: number,
  ) => {
    const text = event.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) return;
    event.preventDefault();
    const cells = readCells(text.includes("\t") ? text : text.trim());
    const { rows, series, corner } = now.current;
    const grid = [
      [corner, ...series],
      ...rows.map((own) => [own.label, ...own.cells]),
    ];
    const width = Math.min(
      MAX_SERIES + 1,
      Math.max(
        series.length + 1,
        ...cells.map((own) => own.length + column + 1),
      ),
    );
    const height = Math.min(
      MAX_POINTS + 1,
      Math.max(grid.length, cells.length + row + 1),
    );
    const next = Array.from({ length: height }, (_, y) =>
      Array.from(
        { length: width },
        (_unused, x) =>
          cells[y - row - 1]?.[x - column - 1] ?? grid[y]?.[x] ?? "",
      ),
    );
    const [[head, ...names_], ...body] = next;
    patch({
      corner: head,
      series: names_,
      rows: body.map(([own, ...values]) => ({ label: own, cells: values })),
    });
  };
  const move = (
    event: KeyboardEvent<HTMLInputElement>,
    row: number,
    column: number,
  ) => {
    if (commandKey(event) && !event.altKey) {
      const undo = event.code === "KeyZ" || event.code === "KeyY";
      if (!undo) return;
      event.preventDefault();
      event.stopPropagation();
      step(event.code === "KeyY" || event.shiftKey);
      return;
    }
    const input = event.currentTarget;
    const down =
      event.key === "ArrowDown" || (event.key === "Enter" && !event.shiftKey);
    const up =
      event.key === "ArrowUp" || (event.key === "Enter" && event.shiftKey);
    const left = event.key === "ArrowLeft" && input.selectionEnd === 0;
    const right =
      event.key === "ArrowRight" && input.selectionStart === input.value.length;
    if (!down && !up && !left && !right) return;
    event.preventDefault();
    const to = [
      row + (down ? 1 : up ? -1 : 0),
      column + (right ? 1 : left ? -1 : 0),
    ];
    if (event.key === "Enter" && to[0] >= now.current.rows.length) addRow();
    const table = input.closest("table");
    requestAnimationFrame(() => {
      const next = table?.querySelector<HTMLInputElement>(
        `[data-cell="${to[0]}.${to[1]}"]`,
      );
      next?.focus();
      next?.select();
    });
  };
  const cell = (row: number, column: number, value: string, name: string) => (
    <input
      data-cell={`${row}.${column}`}
      value={value}
      readOnly={!editable}
      aria-label={name}
      inputMode={row >= 0 && column >= 0 ? "decimal" : undefined}
      onChange={(event) => setCell(row, column, event.target.value)}
      onKeyDown={(event) => move(event, row, column)}
      onPaste={(event) => paste(event, row, column)}
    />
  );
  const fields = [
    ["title", t("Title", "Заголовок"), 120],
    ["subtitle", t("What is measured", "Что измеряется"), 160],
    ["unit", t("Unit", "Единица"), 12],
    ["note", t("Source", "Источник"), 200],
  ] as const;
  const paints = isDark() ? darkChart.series : lightChart.series;

  if (blank)
    return (
      <div className="gx-deck gx-plot">
        <div className="gx-deck-start">
          {!live && editable && (
            <>
              <h3>{t("Start with a chart", "Начните с графика")}</h3>
              <div>
                {starters.map((type) => (
                  <button key={type} type="button" onClick={() => start(type)}>
                    <Icon name={icons[type]} />
                    <strong>{names[type]}</strong>
                    <small>{hints[type]}</small>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    );
  return (
    <div className="gx-deck gx-plot">
      <div className="gx-deck-bar">
        <div
          className="gx-deck-tools"
          role="toolbar"
          aria-label={t("Chart", "График")}
          inert={!editable}
        >
          <Menu
            className="gx-doc-style"
            label={t("Type of chart", "Вид графика")}
            trigger={
              <>
                <Icon name={icons[model.type]} />
                <span>{names[model.type]}</span>
                <Icon name="down" />
              </>
            }
            items={chartTypes.map((type) => ({
              label: names[type],
              icon: icons[type],
              checked: type === model.type,
              onSelect: () => patch({ type }),
            }))}
          />
        </div>
        <Button
          tone="plain"
          aria-pressed={data}
          onClick={() => setData((value) => !value)}
        >
          <Icon name="table" />
          {t("Data", "Данные")}
        </Button>
      </div>
      <div
        ref={stage}
        className="gx-plot-stage"
        onPointerLeave={() => setHit(null)}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const [x, y] = [event.clientX - box.left, event.clientY - box.top];
          setHit(
            drawing?.hits.find(
              (own) =>
                x >= own.x &&
                x <= own.x + own.width &&
                y >= own.y &&
                y <= own.y + own.height,
            ) ?? null,
          );
        }}
      >
        {drawing && (
          <svg
            role="img"
            aria-label={model.title || label}
            width={size.width}
            height={size.height}
            className="gx-scene"
          >
            <SceneMarks marks={drawing.scene.marks} />
          </svg>
        )}
        {hit && drawing?.hits.includes(hit) && (
          <div
            className="gx-plot-tip"
            data-side={hit.at.x > size.width - 200 ? "left" : "right"}
            style={{
              left: hit.at.x,
              top: Math.max(8, Math.min(size.height - 90, hit.at.y - 20)),
            }}
          >
            {hit.title && <strong>{hit.title}</strong>}
            {hit.values.map(({ name, value, colour }, at) => (
              <span key={at}>
                <i style={{ background: colour }} />
                {name}
                <b>{value}</b>
              </span>
            ))}
          </div>
        )}
      </div>
      {data && (
        <div className="gx-plot-data">
          <div className="gx-plot-fields">
            {fields.map(([field, name, most]) => (
              <label key={field} data-field={field}>
                <span>{name}</span>
                <input
                  value={model[field]}
                  maxLength={most}
                  readOnly={!editable}
                  onChange={(event) =>
                    patch({ [field]: event.target.value }, true)
                  }
                />
              </label>
            ))}
          </div>
          <div className="gx-plot-table">
            <table>
              <thead>
                <tr>
                  <th>{cell(-1, -1, model.corner, t("Labels", "Подписи"))}</th>
                  {model.series.map((name, at) => (
                    <th key={at}>
                      <span>
                        {model.type !== "donut" && model.type !== "scatter" && (
                          <i style={{ background: paints[at] }} />
                        )}
                        {cell(
                          -1,
                          at,
                          name,
                          t(
                            `Name of series ${at + 1}`,
                            `Название ряда ${at + 1}`,
                          ),
                        )}
                        {editable && model.series.length > 1 && (
                          <IconButton
                            icon="close"
                            label={t(
                              `Delete series ${name || at + 1}`,
                              `Удалить ряд ${name || at + 1}`,
                            )}
                            onClick={() =>
                              patch({
                                series: model.series.filter(
                                  (_, own) => own !== at,
                                ),
                                rows: model.rows.map((row) => ({
                                  ...row,
                                  cells: row.cells.filter(
                                    (_, own) => own !== at,
                                  ),
                                })),
                              })
                            }
                          />
                        )}
                      </span>
                    </th>
                  ))}
                  <th>
                    {editable && model.series.length < MAX_SERIES && (
                      <IconButton
                        icon="plus"
                        label={t("Add a series", "Добавить ряд")}
                        onClick={addSeries}
                      />
                    )}
                  </th>
                </tr>
              </thead>
              <tbody>
                {model.rows.map((row, at) => (
                  <tr key={at}>
                    <th scope="row">
                      {cell(
                        at,
                        -1,
                        row.label,
                        t(`Label ${at + 1}`, `Подпись ${at + 1}`),
                      )}
                    </th>
                    {row.cells.map((value, column) => (
                      <td key={column}>
                        {cell(
                          at,
                          column,
                          value,
                          `${row.label || at + 1}, ${model.series[column]}`,
                        )}
                      </td>
                    ))}
                    <td>
                      {editable && (
                        <IconButton
                          icon="close"
                          label={t(
                            `Delete row ${row.label || at + 1}`,
                            `Удалить строку ${row.label || at + 1}`,
                          )}
                          onClick={() =>
                            patch({
                              rows: model.rows.filter((_, own) => own !== at),
                            })
                          }
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {editable && (
              <Button tone="plain" onClick={addRow}>
                <Icon name="plus" />
                {t("Add a row", "Добавить строку")}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
