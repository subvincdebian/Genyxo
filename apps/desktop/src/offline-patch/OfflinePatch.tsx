import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { DiffLine, PatchHunk } from "../patch-review/index.ts";
import { compareLocalText, MAX_TEXT_BYTES, MAX_TEXT_LINES, TextComparisonError, visibleDiffText,
  withinTextLimit, type LocalComparison } from "./comparison.ts";
import "./offline-patch.css";

type Language = "en" | "ru";
type Text = (en: string, ru: string) => string;
type CopyNotice = "working" | "copied" | "manual" | "";
const PAGE_LINES = 48;
const text = (language: Language): Text => (en, ru) => language === "ru" ? ru : en;

export function OfflinePatchLines({ lines, language }: { lines: readonly DiffLine[]; language: Language }) {
  const t = text(language);
  return (
    <table className="patch-lines">
      <caption>{t("Read-only line comparison", "Сравнение строк без записи")}</caption>
      <thead><tr>
        <th scope="col">{t("Before", "До")}</th><th scope="col">{t("After", "После")}</th>
        <th scope="col">{t("Change", "Изменение")}</th><th scope="col">{t("Text", "Текст")}</th>
      </tr></thead>
      <tbody>{lines.map((line, ix) => (
        <tr key={ix} data-kind={line.kind}>
          <td>{line.oldLine ?? "·"}</td><td>{line.newLine ?? "·"}</td>
          <td>{line.kind === "add" ? t("+ Added", "+ Добавлено") : line.kind === "remove"
            ? t("− Removed", "− Удалено") : t("Unchanged", "Без изменений")}</td>
          <td><code>{visibleDiffText(line.text)}</code>
            {line.ending === "none" && <small>{t("No final newline", "Нет перевода строки в конце")}</small>}
            {line.ending === "crlf" && <small>CRLF</small>}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

export function OfflinePatch({ language }: { language: Language }) {
  const t = text(language);
  const id = useId();
  const expiry = useRef(0);
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [review, setReview] = useState<LocalComparison | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<PatchHunk>>(new Set());
  const [hunkIndex, setHunkIndex] = useState(0);
  const [page, setPage] = useState(0);
  const [problem, setProblem] = useState<TextComparisonError["code"] | "">("");
  const [copy, setCopy] = useState("");
  const [notice, setNotice] = useState<CopyNotice>("");
  useEffect(() => () => { expiry.current++; }, []);

  const hunk = review?.hunks[hunkIndex];
  const pageCount = hunk ? Math.ceil(hunk.lines.length / PAGE_LINES) : 0;
  const errors = {
    size: t("Too much text. Previous input is unchanged (limit 64 KiB per version).",
      "Слишком много текста. Предыдущий ввод не изменён (лимит 64 КиБ на версию)."),
    lines: t("Use at most 512 lines per version.", "Не больше 512 строк на версию."),
    format: t("Cannot compare these texts. Check for binary data, unusual line endings, or unresolved conflict markers.",
      "Не удалось сравнить тексты. Проверьте, нет ли там двоичных данных, необычных переводов строк или маркеров конфликта."),
    stale: t("The comparison changed. Compare again before copying.", "Тексты изменились. Сравните их снова перед копированием."),
  };

  function clearCopy() {
    expiry.current++;
    setNotice("");
    setCopy("");
  }
  function clearReview() {
    clearCopy();
    setReview(null);
    setSelected(new Set());
    setHunkIndex(0);
    setPage(0);
    setProblem("");
  }
  function edit(which: "before" | "after", value: string) {
    clearReview();
    if (!withinTextLimit(value)) { setProblem("size"); return; }
    if (which === "before") setBefore(value); else setAfter(value);
  }
  function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearReview();
    try {
      setReview(compareLocalText(before, after));
    } catch (error) {
      setProblem(error instanceof TextComparisonError ? error.code : "format");
    }
  }
  function toggle(checked: boolean, item: PatchHunk) {
    clearCopy();
    setSelected(current => {
      const next = new Set(current);
      if (checked) next.add(item); else next.delete(item);
      return next;
    });
  }
  function changeHunk(index: number) {
    setHunkIndex(index);
    setPage(0);
  }
  function prepareCopy() {
    if (!review || !selected.size) return;
    clearCopy();
    try {
      setCopy(review.copySelected(before, after, [...selected]));
    } catch {
      setProblem("stale");
    }
  }
  async function copyToClipboard() {
    if (!copy) return;
    const ticket = ++expiry.current;
    setNotice("working");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Unavailable");
      await navigator.clipboard.writeText(copy);
      if (ticket === expiry.current) setNotice("copied");
    } catch {
      if (ticket === expiry.current) setNotice("manual");
    }
  }

  return (
    <section className="offline-patch" aria-labelledby={id + "-title"}>
      <h2 id={id + "-title"}>{t("Review a patch locally", "Проверить патч локально")}</h2>
      <p id={id + "-scope"} className="patch-note">{t(
        "Paste two versions of a text. This does not open a repository, run tests, or write files.",
        "Вставьте две версии текста. Репозиторий не открывается, тесты не запускаются, файлы не меняются.",
      )}</p>
      <p className="patch-note">{t("Limit", "Лимит")}: {MAX_TEXT_BYTES / 1024} KiB / {MAX_TEXT_LINES} {t("lines per version", "строк на версию")}.</p>
      <form onSubmit={compare}>
        <div className="patch-inputs">
          <label htmlFor={id + "-before"}>{t("Before", "До")}
            <textarea id={id + "-before"} rows={5} spellCheck={false} autoCapitalize="off" autoComplete="off"
              aria-describedby={id + "-scope"} value={before} onChange={event => edit("before", event.currentTarget.value)} />
          </label>
          <label htmlFor={id + "-after"}>{t("After", "После")}
            <textarea id={id + "-after"} rows={5} spellCheck={false} autoCapitalize="off" autoComplete="off"
              aria-describedby={id + "-scope"} value={after} onChange={event => edit("after", event.currentTarget.value)} />
          </label>
        </div>
        <div className="patch-actions">
          <button type="submit">{t("Compare the texts", "Сравнить тексты")}</button>
          <button type="button" disabled={!before && !after && !review && !problem}
            onClick={() => { clearReview(); setBefore(""); setAfter(""); }}>{t("Clear texts", "Очистить тексты")}</button>
        </div>
      </form>
      {problem && <p role="alert">{errors[problem]}</p>}
      {review && <p role="status">{review.hunks.length
        ? t("Changes found. Tests were not run.", "Есть изменения. Тесты не запускались.")
        : t("No differences.", "Различий нет.")}</p>}
      {review && hunk && (
        <fieldset className="patch-review">
          <legend>{t("Change group", "Группа изменений")} {hunkIndex + 1} / {review.hunks.length}</legend>
          <div className="patch-actions">
            <button type="button" disabled={hunkIndex === 0} onClick={() => changeHunk(hunkIndex - 1)}>
              {t("Previous group", "Предыдущая группа")}</button>
            <button type="button" disabled={hunkIndex + 1 === review.hunks.length} onClick={() => changeHunk(hunkIndex + 1)}>
              {t("Next group", "Следующая группа")}</button>
            <label className="patch-select">
              <input type="checkbox" checked={selected.has(hunk)} onChange={event => toggle(event.currentTarget.checked, hunk)} />
              {t("Include this group in the copy", "Включить эту группу в копию")}
            </label>
          </div>
          <OfflinePatchLines lines={hunk.lines.slice(page * PAGE_LINES, (page + 1) * PAGE_LINES)} language={language} />
          {pageCount > 1 && <nav className="patch-actions" aria-label={t("Lines in this group", "Строки в этой группе")}>
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>{t("Previous lines", "Предыдущие строки")}</button>
            <span aria-live="polite">{page + 1} / {pageCount}</span>
            <button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}>{t("Next lines", "Следующие строки")}</button>
          </nav>}
          <button type="button" disabled={!selected.size} onClick={prepareCopy}>
            {t("Prepare patch copy", "Подготовить копию патча")} ({selected.size})
          </button>
        </fieldset>
      )}
      {copy && <div className="patch-export">
        <label htmlFor={id + "-copy"}>{t("Selected changes only (pasted-text.txt)", "Только выбранные изменения (pasted-text.txt)")}
          <textarea id={id + "-copy"} rows={6} readOnly spellCheck={false} value={copy} />
        </label>
        <button type="button" disabled={notice === "working"} onClick={() => { void copyToClipboard(); }}>
          {t("Copy patch to clipboard", "Скопировать патч в буфер обмена")}
        </button>
        {notice === "copied" && <p role="status">{t("Copied. No files changed.", "Скопировано. Файлы не изменены.")}</p>}
        {notice === "manual" && <p role="status">{t(
          "Clipboard unavailable. Select and copy the patch from the field above.",
          "Буфер обмена недоступен. Выделите и скопируйте патч из поля выше.",
        )}</p>}
      </div>}
    </section>
  );
}
