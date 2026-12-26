import { useMemo, useState, type ReactNode } from "react";
import { plainText, type Align, type Inline } from "./markdown-parser";
import { usePreferences } from "./preferences-context";
import { tableHtml } from "./rich-copy";
import { saveFile } from "./save-file";
import {
  isNumeric,
  sideOf,
  sortOrder,
  toCsv,
  toTsv,
  type Direction,
} from "./table-data";
import { CopyButton, Icon, IconButton } from "./ui";

type Row = readonly (readonly Inline[])[];
type Sort = Readonly<{ column: number; direction: Direction }>;

export function DataTable({
  head,
  rows,
  align = [],
  live = false,
  render,
}: {
  head: Row;
  rows: readonly Row[];
  align?: readonly Align[];
  live?: boolean;
  render: (cell: readonly Inline[]) => ReactNode;
}) {
  const { t, lang } = usePreferences();
  const [sort, setSort] = useState<Sort | null>(null);
  const texts = useMemo(
    () => rows.map((row) => row.map((cell) => plainText(cell))),
    [rows],
  );
  const sides = useMemo(
    () =>
      head.map((_, column) =>
        sideOf(align[column], isNumeric(texts.map((row) => row[column] ?? ""))),
      ),
    [align, head, texts],
  );
  const order = useMemo(
    () =>
      sort
        ? sortOrder(
            texts.map((row) => row[sort.column] ?? ""),
            sort.direction,
          )
        : rows.map((_, index) => index),
    [rows, sort, texts],
  );
  const all = () => [
    head.map((cell) => plainText(cell)),
    ...order.map((index) => texts[index]),
  ];
  const turn = (column: number) => {
    const first: Direction =
      sides[column] === "right" ? "descending" : "ascending";
    const second: Direction =
      first === "ascending" ? "descending" : "ascending";
    setSort(
      sort?.column !== column
        ? { column, direction: first }
        : sort.direction === first
          ? { column, direction: second }
          : null,
    );
  };
  const count = rows.length;
  const rule = new Intl.PluralRules(lang).select(count);
  return (
    <figure className="gx-table">
      <figcaption>
        <Icon name="table" />
        <span>
          {t(
            `${count} ${count === 1 ? "row" : "rows"}`,
            `${count} ${rule === "one" ? "строка" : rule === "few" ? "строки" : "строк"}`,
          )}
        </span>
        <IconButton
          icon="download"
          label={t("Save as CSV", "Сохранить в CSV")}
          onClick={() =>
            saveFile(
              new Blob(["\ufeff", toCsv(all())], {
                type: "text/csv;charset=utf-8",
              }),
              "genyxo.csv",
            )
          }
        />
        <CopyButton
          label={t("Copy for Excel", "Скопировать для Excel")}
          value={() => toTsv(all())}
          rich={() => tableHtml(all(), sides)}
        />
      </figcaption>
      <div className="gx-table-scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {head.map((cell, column) => {
                const state = sort?.column === column ? sort.direction : "none";
                return (
                  <th key={column} aria-sort={state} data-side={sides[column]}>
                    {live || count < 2 ? (
                      render(cell)
                    ) : (
                      <button type="button" onClick={() => turn(column)}>
                        <span>{render(cell)}</span>
                        <Icon name="arrowDown" />
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {order.map((index) => (
              <tr key={index}>
                {rows[index].map((cell, column) => (
                  <td key={column} data-side={sides[column]}>
                    {render(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
