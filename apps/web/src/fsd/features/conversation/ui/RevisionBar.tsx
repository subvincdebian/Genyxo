"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import { diffWords } from "../model/code-lines";
import { messageList, type Revision } from "../model/message-list";
import styles from "./RevisionBar.module.css";

/**
 * Under an answer while part of it is rewritten in place: what is happening,
 * then what changed (word by word), with Undo. Status changes are announced.
 */
export function RevisionBar({ rowKey, revision }: { rowKey: string; revision: Revision }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const panel = useId();
  const bar = useRef<HTMLDivElement>(null);
  const handlers = () => messageList.assistantHandlers;
  const changes = useMemo(
    () => (revision.status === "done" && revision.before !== undefined && revision.after !== undefined ? diffWords(revision.before, revision.after) : []),
    [revision],
  );
  // When the rewrite lands, keyboard and screen reader users are taken to it.
  useEffect(() => {
    if (revision.status === "done") bar.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }, [revision.status]);

  return (
    <div ref={bar} className={styles.bar} data-status={revision.status}>
      <div className={styles.row}>
        <span className={styles.icon} aria-hidden="true">
          {revision.status === "working" ? (
            <span className={styles.spinner} />
          ) : revision.status === "done" ? (
            <svg width="14" height="14" viewBox="0 0 20 20"><path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 20 20"><path d="M10 3.5 17.5 16.5h-15Z M10 8.5v3.5 M10 14.3v.1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          )}
        </span>
        <span className={styles.text} role="status">
          {revision.status === "working" && t("chat.revision.working", "Rewriting the selected part · {label}…").replace("{label}", revision.label)}
          {revision.status === "done" && t("chat.revision.done", "Edited · {label}").replace("{label}", revision.label)}
          {revision.status === "failed" && (revision.error || t("chat.revision.failed", "This part could not be rewritten right now."))}
        </span>
        <span className={styles.spacer} />
        {revision.status === "done" && changes.length > 0 && (
          <button type="button" className={styles.button} aria-expanded={open} aria-controls={panel} onClick={() => setOpen((value) => !value)}>
            {open ? t("chat.revision.hide_changes", "Hide changes") : t("chat.revision.show_changes", "Show changes")}
          </button>
        )}
        {revision.status === "done" && revision.canUndo && (
          <button type="button" className={styles.button} onClick={() => handlers()?.undoRevision(rowKey)}>
            <svg width="13" height="13" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 5 4 8.5 7.5 12 M4.5 8.5h7a4.5 4.5 0 0 1 0 9H9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            {t("chat.revision.undo", "Undo")}
          </button>
        )}
        {revision.status !== "working" && (
          <button type="button" className={styles.close} onClick={() => handlers()?.dismissRevision(rowKey)} aria-label={t("chat.table.close", "Close")} title={t("chat.table.close", "Close")}>
            <svg width="12" height="12" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10 M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        )}
      </div>
      {open && (
        <p id={panel} className={styles.diff} aria-label={t("chat.revision.changes", "What changed")}>
          {changes.map((change, index) =>
            change.kind === "removed" ? (
              <del key={index}>{change.text}</del>
            ) : change.kind === "added" ? (
              // Right after removed words, the new ones start apart from them.
              <ins key={index}>{changes[index - 1]?.kind === "removed" && !/^\s/.test(change.text) ? ` ${change.text}` : change.text}</ins>
            ) : (
              <span key={index}>{change.text}</span>
            ),
          )}
        </p>
      )}
    </div>
  );
}
