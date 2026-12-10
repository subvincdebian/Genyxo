"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "@/shared/i18n";
import { isNumericColumn, planChart, sortRows, toCsv, type TableData } from "../lib/table-data";
import { TableChart } from "./TableChart";
import styles from "./DataTable.module.css";

type Sort = { column: number; direction: "ascending" | "descending" } | null;

const Icon = ({ d, size = 15 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ICONS = {
  copy: "M7.5 7.5h8v8h-8z M12.5 7.5V4.5h-8v8h3",
  check: "M4.5 10.5l3.5 3.5 7.5-8",
  download: "M10 3.5v9 M6 9l4 4 4-4 M4 16.5h12",
  expand: "M12 3.5h4.5V8 M8 16.5H3.5V12 M16.5 3.5l-5 5 M3.5 16.5l5-5",
  close: "M5 5l10 10 M15 5L5 15",
  table: "M3.5 4.5h13v11h-13z M3.5 8.5h13 M3.5 12h13 M8 8.5v7",
  chart: "M4 16V9 M8.5 16V5 M13 16v-5 M17 16V7.5",
};

function SortMark({ state }: { state: "ascending" | "descending" | "none" }) {
  return (
    <svg className={styles.sortMark} data-state={state} width="10" height="14" viewBox="0 0 10 14" aria-hidden="true">
      <path d="M5 1.5L8.5 5.5H1.5Z" className={styles.sortUp} />
      <path d="M5 12.5L1.5 8.5H8.5Z" className={styles.sortDown} />
    </svg>
  );
}

/**
 * A table from an answer, ready to work with: sort by any column, copy or
 * download it as CSV, see its numbers as a chart, open it full screen.
 */
export function DataTable({ table }: { table: TableData }) {
  const { t } = useLanguage();
  const [sort, setSort] = useState<Sort>(null);
  const [view, setView] = useState<"table" | "chart">("table");
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const plan = useMemo(() => planChart(table), [table]);
  const numeric = useMemo(() => table.head.map((_, column) => isNumericColumn(table.rows, column)), [table]);
  const rows = useMemo(() => (sort ? sortRows(table.rows, sort.column, sort.direction) : table.rows), [table.rows, sort]);

  const cycle = (column: number) =>
    setSort((current) =>
      current?.column !== column ? { column, direction: numeric[column] ? "descending" : "ascending" } : current.direction === (numeric[column] ? "descending" : "ascending") ? { column, direction: numeric[column] ? "ascending" : "descending" } : null,
    );

  const csv = () => toCsv({ head: table.head, rows });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(csv());
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* Clipboard blocked: the download still works. */
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob(["﻿", csv()], { type: "text/csv;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: `genyxo-table-${new Date().toISOString().slice(0, 10)}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const count = t("chat.table.rows", "{count} rows").replace("{count}", String(table.rows.length));
  const toolbar = (inDialog: boolean): ReactNode => (
    <div className={styles.toolbar}>
      {plan ? (
        <div className={styles.segmented} role="radiogroup" aria-label={t("chat.table.view", "View")}>
          <button type="button" role="radio" aria-checked={view === "table"} onClick={() => setView("table")}>
            <Icon d={ICONS.table} size={14} />
            {t("chat.table.table", "Table")}
          </button>
          <button type="button" role="radio" aria-checked={view === "chart"} onClick={() => setView("chart")}>
            <Icon d={ICONS.chart} size={14} />
            {t("chat.table.chart", "Chart")}
          </button>
        </div>
      ) : (
        <span className={styles.count}>{count}</span>
      )}
      <span className={styles.spacer} />
      {plan && <span className={styles.count}>{count}</span>}
      <button type="button" className={styles.tool} onClick={copy} aria-label={copied ? t("chat.table.copied", "Copied") : t("chat.table.copy_csv", "Copy as CSV")} title={t("chat.table.copy_csv", "Copy as CSV")}>
        <Icon d={copied ? ICONS.check : ICONS.copy} />
      </button>
      <button type="button" className={styles.tool} onClick={download} aria-label={t("chat.table.download_csv", "Download CSV")} title={t("chat.table.download_csv", "Download CSV")}>
        <Icon d={ICONS.download} />
      </button>
      {inDialog ? (
        <button type="button" className={styles.tool} onClick={() => setExpanded(false)} aria-label={t("chat.table.close", "Close")} title={t("chat.table.close", "Close")}>
          <Icon d={ICONS.close} />
        </button>
      ) : (
        <button type="button" className={styles.tool} onClick={() => setExpanded(true)} aria-label={t("chat.table.expand", "Full screen")} title={t("chat.table.expand", "Full screen")}>
          <Icon d={ICONS.expand} />
        </button>
      )}
    </div>
  );

  const body =
    view === "chart" && plan ? (
      <TableChart table={table} plan={plan} />
    ) : (
      <div className={styles.scroll} tabIndex={0} role="region" aria-label={t("chat.table.label", "Table")}>
        <table className={styles.table}>
          <thead>
            <tr>
              {table.head.map((cell, column) => {
                const state = sort?.column === column ? sort.direction : "none";
                const align = table.align[column] || (numeric[column] ? "right" : null);
                return (
                  <th key={column} scope="col" aria-sort={state} style={align ? { textAlign: align } : undefined}>
                    <button type="button" className={styles.sortButton} data-align={align || "left"} onClick={() => cycle(column)}>
                      {/<a\s/i.test(cell.html) ? <span>{cell.text}</span> : <span dangerouslySetInnerHTML={{ __html: cell.html }} />}
                      <SortMark state={state} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {table.head.map((_, column) => {
                  const align = table.align[column] || (numeric[column] ? "right" : null);
                  return <td key={column} style={align ? { textAlign: align } : undefined} data-numeric={numeric[column] || undefined} dangerouslySetInnerHTML={{ __html: row[column]?.html ?? "" }} />;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

  return (
    <section className={styles.card} aria-label={t("chat.table.label", "Table")}>
      {toolbar(false)}
      {body}
      <span className={styles.status} role="status">{copied ? t("chat.table.copied", "Copied") : ""}</span>
      {expanded && (
        <FullScreen label={t("chat.table.label", "Table")} onClose={() => setExpanded(false)}>
          {toolbar(true)}
          {body}
        </FullScreen>
      )}
    </section>
  );
}

/** A modal over the whole window (Escape or the close button leaves it). */
export function FullScreen({ label, onClose, children, className = "" }: { label: string; onClose: () => void; children: ReactNode; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    const closed = () => close.current();
    element.addEventListener("close", closed);
    return () => {
      element.removeEventListener("close", closed);
      if (element.open) element.close();
    };
  }, []);
  return createPortal(
    <dialog ref={dialog} className={`${styles.dialog} ${className}`} aria-label={label} onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className={styles.dialogBody}>{children}</div>
    </dialog>,
    document.body,
  );
}
