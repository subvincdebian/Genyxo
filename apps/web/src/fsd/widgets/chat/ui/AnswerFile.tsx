"use client";
import { useId, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import { openCanvas } from "../lib/canvas";
import { AnswerCode, AnswerIcon, languageName, saveText } from "./AnswerCode";
import styles from "./AnswerFile.module.css";

const size = (text: string) => {
  const bytes = new Blob([text]).size;
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB`;
};

export function AnswerFile({ name: path, language, code, writing }: { name: string; language: string; code: string; writing: boolean }) {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const id = useId();
  const name = path.split(/[\\/]/).at(-1) || path;
  const extension = /\.(\w{1,5})$/.exec(name)?.[1] ?? language;
  const count = code.split("\n").length;
  const plural = new Intl.PluralRules(lang).select(count);
  const forms: Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> = {
    one: t("chat.file.line_one", "{n} line"),
    few: t("chat.file.line_few", "{n} lines"),
  };
  const lines = (forms[plural] ?? t("chat.file.line_many", "{n} lines")).replace("{n}", String(count));
  const download = t("chat.file.download", "Download {name}").replace("{name}", name);
  return (
    <section className={`gx-code-file ${styles.file}`} aria-label={name} data-open={open || undefined}>
      <div className={styles.row}>
        <span className={styles.kind} aria-hidden="true">{extension.toUpperCase()}</span>
        <span className={styles.meta}>
          <strong title={path}>{name}</strong>
          <small>{writing ? t("chat.file.writing", "Writing…") : `${languageName(language)} · ${lines} · ${size(code)}`}</small>
        </span>
        {!writing && (
          <>
            <button type="button" className={styles.action} onClick={() => openCanvas({ content: code, language, title: name })}>
              {t("chat.file.open", "Open")}
            </button>
            <button type="button" className={styles.action} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
              <span>{open ? t("chat.file.hide", "Hide code") : t("chat.file.show", "Show code")}</span>
              <AnswerIcon name="down" />
            </button>
            <button type="button" className={styles.icon} aria-label={download} title={download} onClick={() => saveText(code, name)}>
              <AnswerIcon name="download" />
            </button>
          </>
        )}
      </div>
      <div id={id} className={styles.fold} inert={!open}>
        <div>
          <AnswerCode language={language} code={code} name={name} />
        </div>
      </div>
    </section>
  );
}

export function CanvasCard({ content, language, lines }: { content: string; language: string; lines: number }) {
  const { t } = useLanguage();
  const names: Readonly<Record<string, string>> = {
    html: t("chat.file.page", "HTML page"),
    svg: t("chat.file.graphic", "SVG graphic"),
  };
  return (
    <button type="button" className={`gx-canvas-card ${styles.canvas}`} onClick={() => openCanvas({ content, language })}>
      <span className={styles.kind} aria-hidden="true"><AnswerIcon name="open" /></span>
      <span className={styles.meta}>
        <strong>{names[language] ?? t("chat.file.component", "React component")}</strong>
        <small>{t("chat.file.canvas_hint", "{n} lines · Preview and edit in canvas").replace("{n}", String(lines))}</small>
      </span>
      <span className={styles.cta}>{t("chat.file.open", "Open")}</span>
    </button>
  );
}
