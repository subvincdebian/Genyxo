"use client";
import { useEffect, useId, useState, type ReactNode } from "react";
import {
  Button,
  useFormat,
  useWords,
  type Cohort,
  type Unit,
} from "@/features/admin";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { useSettled } from "./GlobalSearch";
import { Empty } from "./States";
import styles from "./portal.module.css";

export function Ranking({
  rows,
  unit = "count",
}: {
  rows: { name: string; value: number; note?: string }[];
  unit?: Unit;
}) {
  const w = useWords();
  const format = useFormat();
  const most = Math.max(...rows.map(({ value }) => value), 0);
  if (!most) return <Empty>{w("no_data_period")}</Empty>;
  return (
    <ul className={styles.ranking}>
      {rows.map(({ name, value, note }) => (
        <li key={name}>
          <span>{name}</span>
          <span>
            {format.unit(value, unit)}
            {note && <small>{note}</small>}
          </span>
          <i style={{ transform: `scaleX(${value / most})` }} />
        </li>
      ))}
    </ul>
  );
}

export function Cohorts({
  rows,
  shares = false,
}: {
  rows: Cohort[];
  shares?: boolean;
}) {
  const w = useWords();
  const format = useFormat();
  if (rows.every(({ size }) => !size))
    return <Empty>{w("no_data_period")}</Empty>;
  return (
    <div className={styles.scroll} tabIndex={0} aria-label={w("cohorts")}>
      <table className={`${styles.table} ${styles.cohorts}`}>
        <thead>
          <tr>
            <th scope="col">{w("cohort_week")}</th>
            <th scope="col" data-number="">
              {w("cohort_size")}
            </th>
            {rows.map((row, index) => (
              <th scope="col" key={row.week} data-number="">
                {w("cohort_after", { week: index })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ week, size, weeks }) => (
            <tr key={week}>
              <th scope="row">{format.day(week)}</th>
              <td data-number="">{format.unit(size, "count")}</td>
              {rows.map((other, index) => {
                const count = weeks[index];
                const share =
                  count === undefined || count === null || !size
                    ? null
                    : shares
                      ? count
                      : count / size;
                return (
                  <td
                    key={other.week}
                    data-number=""
                    style={
                      share === null
                        ? undefined
                        : {
                            background: `color-mix(in srgb, var(--chart-1) ${Math.round(share * 46)}%, transparent)`,
                          }
                    }
                  >
                    {count === undefined
                      ? ""
                      : share === null
                        ? "–"
                        : format.share(share)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface Column<Row> {
  name: string;
  number?: boolean;
  wide?: boolean;
  cell: (row: Row) => ReactNode;
}

export function DataTable<Row>({
  label,
  columns,
  rows,
  id,
  empty,
  open,
  opened,
}: {
  label: string;
  columns: Column<Row>[];
  rows: Row[];
  id: (row: Row) => string | number;
  empty: string;
  open?: (row: Row) => void;
  opened?: string | number;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className={styles.scroll} tabIndex={0} role="region" aria-label={label}>
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map(({ name, number }) => (
              <th scope="col" key={name} data-number={number ? "" : undefined}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={id(row)}
              data-open={open ? "" : undefined}
              data-opened={opened === id(row) || undefined}
              onClick={
                open &&
                ((event) => {
                  if (
                    event.target instanceof Element &&
                    !event.target.closest("a, button")
                  )
                    open(row);
                })
              }
            >
              {columns.map(({ name, number, wide, cell }) => (
                <td
                  key={name}
                  data-number={number ? "" : undefined}
                  data-wide={wide || undefined}
                >
                  {cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RowButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className={styles.rowButton} onClick={onClick}>
      {children}
    </button>
  );
}

export function Pager({
  page,
  last,
  total,
  go,
}: {
  page: number;
  last: number;
  total: number;
  go: (page: number) => void;
}) {
  const w = useWords();
  const format = useFormat();
  return (
    <nav className={styles.pager} aria-label={w("pages")}>
      <span>{w("total", { count: format.count(total) })}</span>
      {last > 1 && (
        <div>
          <Button disabled={page <= 1} onClick={() => go(page - 1)}>
            {w("previous")}
          </Button>
          <span>{w("page_of", { page, last })}</span>
          <Button disabled={page >= last} onClick={() => go(page + 1)}>
            {w("next")}
          </Button>
        </div>
      )}
    </nav>
  );
}

export function SearchField({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState({ from: value, text: value });
  const text = draft.from === value ? draft.text : value;
  const settled = useSettled(text);
  useEffect(() => {
    if (settled === text && settled.trim() !== value) onChange(settled.trim());
  }, [settled, text, value, onChange]);
  return (
    <div className={styles.field}>
      <WorkspaceIcon name="search" size={16} />
      <input
        type="search"
        value={text}
        aria-label={label}
        placeholder={label}
        onChange={(event) =>
          setDraft({ from: value, text: event.target.value })
        }
      />
    </div>
  );
}

export function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <label className={styles.date} htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function Facts({
  rows,
}: {
  rows: { name: string; value: ReactNode }[];
}) {
  return (
    <dl className={styles.facts}>
      {rows.map(({ name, value }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
