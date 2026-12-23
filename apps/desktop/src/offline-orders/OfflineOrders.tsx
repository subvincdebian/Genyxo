import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  resolveOrderConflicts, units, type Analysis, type OrderRow, type ReadyAnalysis,
} from "../order-analysis/index.ts";
import type { Text } from "../p02/preferences";
import { CsvInputError, readCsvSelection, visibleCsvField } from "./selection";
import "./offline-orders.css";

type View =
  | { type: "empty" | "loading" }
  | { type: "error"; error: CsvInputError }
  | { type: "ready"; analysis: Analysis };

const SOURCE_PAGE = 30;
const CHOICE_PAGE = 12;

function sourceLine(row: OrderRow) {
  return row.firstLine === row.lastLine ? String(row.firstLine) : `${row.firstLine}–${row.lastLine}`;
}

function inputError(error: CsvInputError, t: Text): string {
  const messages = {
    type: t("Choose a .csv file.", "Выберите файл .csv."),
    empty: t("The file is empty.", "Файл пуст."),
    size: t("The file exceeds the 2,000,000 byte limit.", "Файл превышает лимит в 2 000 000 байт."),
    read: t("Couldn't read this file. Select it again.", "Не удалось прочитать файл. Выберите его снова."),
    encoding: t("Save this CSV as UTF-8 and select it again.", "Сохраните CSV в UTF-8 и выберите его снова."),
    format: t("Expected a valid CSV with Order,Status,Total and decimal totals.", "Ожидается корректный CSV с колонками Order,Status,Total и числовой суммой."),
    label: t("Order IDs and statuses must be at most 128 characters.", "ID и статусы заказов должны содержать не более 128 символов."),
  };
  return (error.line === undefined ? "" : `${t("Line", "Строка")} ${error.line}: `) + messages[error.code];
}

function Pager({ index, count, change, title, t }: {
  index: number; count: number; change: (index: number) => void; title: string; t: Text;
}) {
  if (count < 2) return null;
  return (
    <nav className="orders-pager" aria-label={title}>
      <button type="button" aria-label={t("Previous page", "Предыдущая страница")} disabled={index === 0}
        onClick={() => change(index - 1)}>‹</button>
      <span aria-live="polite">{index + 1} / {count}</span>
      <button type="button" aria-label={t("Next page", "Следующая страница")} disabled={index + 1 >= count}
        onClick={() => change(index + 1)}>›</button>
    </nav>
  );
}

export function OfflineOrders({ t }: { t: Text }) {
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const attempt = useRef(0);
  const [view, setView] = useState<View>({ type:"empty" });
  const [choices, setChoices] = useState<ReadonlyMap<string, number>>(new Map());
  const [resolved, setResolved] = useState<ReadyAnalysis | null>(null);
  const [sourcePage, setSourcePage] = useState(0);
  const [conflictIndex, setConflictIndex] = useState(0);
  const [choicePage, setChoicePage] = useState(0);
  const [invalidChoice, setInvalidChoice] = useState(false);

  useEffect(() => () => { attempt.current += 1; }, []);

  const analysis = view.type === "ready" ? view.analysis : null;
  const final = analysis?.state === "ready" ? analysis : resolved;
  const chosenLines = useMemo(() => new Set(final?.chosen.map(row => row.firstLine)), [final]);
  const orders = useMemo(() => analysis
    ? [...analysis.groups.flatMap(group => group.rows), ...analysis.unpaid]
        .sort((a, b) => a.firstLine - b.firstLine)
    : [], [analysis]);
  const pending = analysis?.state === "needs-rule" ? analysis : null;
  const conflict = pending?.conflicts[conflictIndex];

  function resetAnalysis() {
    setChoices(new Map());
    setResolved(null);
    setSourcePage(0);
    setConflictIndex(0);
    setChoicePage(0);
    setInvalidChoice(false);
  }

  async function select(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.item(0);
    event.currentTarget.value = "";
    if (!file) return;
    const token = ++attempt.current;
    resetAnalysis();
    setView({ type:"loading" });
    try {
      const data = await readCsvSelection(file);
      if (token === attempt.current) setView({ type:"ready", analysis:data });
    } catch (error) {
      if (token === attempt.current) {
        setView({ type:"error", error:error instanceof CsvInputError ? error : new CsvInputError("read") });
      }
    }
  }

  function clear() {
    attempt.current += 1;
    resetAnalysis();
    setView({ type:"empty" });
    fileInput.current?.focus();
  }

  function apply() {
    if (!pending) return;
    try {
      setResolved(resolveOrderConflicts(pending, choices));
      setInvalidChoice(false);
    } catch {
      setResolved(null);
      setInvalidChoice(true);
    }
  }

  function choose(id: string, line: number) {
    setChoices(old => new Map(old).set(id, line));
    setResolved(null);
    setInvalidChoice(false);
  }

  return (
    <section className="offline-orders" aria-label={t("Offline order analysis", "Локальный анализ заказов")}
      onDragOverCapture={event => { event.preventDefault(); event.stopPropagation(); }}
      onDropCapture={event => { event.preventDefault(); event.stopPropagation(); }}>
      <p className="orders-note">
        {t(
          "Only UTF-8 .csv with Order,Status,Total (up to 2,000,000 bytes). Read locally only. No upload or changes to the original.",
          "Только .csv в UTF-8 с колонками Order,Status,Total (до 2 000 000 байт). Чтение локальное: без отправки и изменений исходника.",
        )}
      </p>
      <div className="orders-picker">
        <label htmlFor={inputId}>{t("Orders CSV file", "CSV-файл заказов")}</label>
        <input ref={fileInput} id={inputId} type="file" accept=".csv,text/csv" data-initial
          onChange={event => { void select(event); }} />
        {view.type !== "empty" && <button type="button" onClick={clear}>{t("Clear analysis", "Очистить анализ")}</button>}
      </div>
      {view.type === "loading" && <p role="status">{t("Reading CSV…", "Читаем CSV…")}</p>}
      {view.type === "error" && <p role="alert">{inputError(view.error, t)}</p>}
      {analysis && <>
        <dl className="orders-totals">
          <div><dt>{t("Paid before review", "Оплачено до сверки")}</dt><dd>{units(analysis.gross)}</dd></div>
          <div><dt>{t("Other statuses excluded", "Прочие статусы исключены")}</dt><dd>{units(analysis.unpaidTotal)}</dd></div>
          {final && <>
            <div><dt>{t("Removed as duplicates", "Исключено дублей на сумму")}</dt><dd>{units(final.removed)}</dd></div>
            <div><dt>{t("Paid after review", "Оплачено после сверки")}</dt><dd>{units(final.net)}</dd></div>
          </>}
        </dl>
        <p className="orders-note" role="status">{final
          ? t(`Review ready: ${final.chosen.length} unique paid orders. No currency assumed.`,
              `Сверка готова: уникальных оплаченных заказов — ${final.chosen.length}. Валюта не задана.`)
          : t("Final total unavailable until every conflict is resolved.", "Итог недоступен до разрешения всех конфликтов.")}</p>
        {pending && conflict && <fieldset className="orders-conflict">
          <legend>{t("Choose which paid line to keep", "Выберите оплаченный источник")}</legend>
          <p>{t("Conflicting order", "Спорный заказ")}: <bdi>{visibleCsvField(conflict.id)}</bdi></p>
          <Pager index={conflictIndex} count={pending.conflicts.length}
            change={index => { setConflictIndex(index); setChoicePage(0); }}
            title={t("Conflicting orders", "Спорные заказы")} t={t} />
          {conflict.rows.slice(choicePage * CHOICE_PAGE, (choicePage + 1) * CHOICE_PAGE).map(row => (
            <label className="orders-choice" key={row.firstLine}>
              <input type="radio" name={inputId + "-kept-line"} checked={choices.get(conflict.id) === row.firstLine}
                onChange={() => choose(conflict.id, row.firstLine)} />
              {t("Line", "Строка")} {sourceLine(row)}: {units(row.hundredths)}
            </label>
          ))}
          <Pager index={choicePage} count={Math.ceil(conflict.rows.length / CHOICE_PAGE)}
            change={setChoicePage} title={t("Conflicting lines", "Спорные строки")} t={t} />
          <p className="orders-note">{t(`${choices.size} of ${pending.conflicts.length} choices made.`,
            `Выбрано ${choices.size} из ${pending.conflicts.length}.`)}</p>
          <button type="button" disabled={choices.size !== pending.conflicts.length || !!resolved} onClick={apply}>
            {t("Apply choices", "Применить выбор")}
          </button>
          {invalidChoice && <p role="alert">{t("Choose a current source line for every conflict.", "Выберите строку текущего файла для каждого конфликта.")}</p>}
        </fieldset>}
        {orders.length ? <>
          <div className="orders-scroll">
            <table>
              <caption>{t("Source rows", "Исходные строки")}</caption>
              <thead><tr>
                <th scope="col">{t("Line", "Строка")}</th>
                <th scope="col">{t("Order", "Заказ")}</th>
                <th scope="col">{t("Status", "Статус")}</th>
                <th scope="col">{t("Amount", "Сумма")}</th>
                <th scope="col">{t("Review", "Сверка")}</th>
              </tr></thead>
              <tbody>{orders.slice(sourcePage * SOURCE_PAGE, (sourcePage + 1) * SOURCE_PAGE).map(row => (
                <tr key={row.firstLine}>
                  <td>{sourceLine(row)}</td>
                  <td><bdi>{visibleCsvField(row.id)}</bdi></td>
                  <td><bdi>{visibleCsvField(row.status)}</bdi></td>
                  <td>{units(row.hundredths)}</td>
                  <td>{row.status !== "Paid" ? t("Excluded", "Исключён")
                    : !final ? t("Pending review", "Ожидает сверки")
                    : chosenLines.has(row.firstLine) ? t("Kept", "Принят") : t("Duplicate", "Дубль")}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pager index={sourcePage} count={Math.ceil(orders.length / SOURCE_PAGE)}
            change={setSourcePage} title={t("Source row pages", "Страницы исходных строк")} t={t} />
        </> : <p>{t("This file has no order rows.", "В файле нет строк заказов.")}</p>}
        <p className="orders-note">
          {t(
            "Saving a new CSV copy is not available in this build. The original is unchanged.",
            "Сохранение новой копии CSV недоступно в этой сборке. Исходный файл не изменён.",
          )}
        </p>
      </>}
    </section>
  );
}
