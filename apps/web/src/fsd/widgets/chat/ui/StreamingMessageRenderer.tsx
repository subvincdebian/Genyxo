"use client";

import { memo, useEffect, useId, useMemo, useState, useSyncExternalStore, type ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { answerFormat, cellHtml, escapeHtml, nodeText, settleAnswer, type CalloutTone, type HastNode } from "@/features/conversation/model/answer-format";
import { extractMath, loadMath, renderTex, type MathSegment } from "@/features/conversation/model/math";
import { withoutNext } from "@/features/conversation/model/next";
import { OfferedPlan } from "./intelligence/PlanOffer";
import { useLanguage } from "@/shared/i18n";
import { isOwnPicture, pictureHost } from "@/shared/lib/answer-html";
import { readCsv, type TableData } from "../lib/table-data";
import { AnswerCode, AnswerIcon } from "./AnswerCode";
import styles from "./AnswerContent.module.css";
import { AnswerFile } from "./AnswerFile";
import { DataTable } from "./DataTable";
import { MermaidDiagram } from "./MermaidDiagram";
import { AnswerCard, siteName } from "./RichCards";

let mathReady = false;
const mathListeners = new Set<() => void>();
const watchMath = (listener: () => void) => {
  mathListeners.add(listener);
  return () => void mathListeners.delete(listener);
};
function useMath(needed: boolean) {
  useEffect(() => {
    if (!needed || mathReady) return;
    void loadMath().then(
      () => {
        mathReady = true;
        mathListeners.forEach((listener) => listener());
      },
      () => undefined,
    );
  }, [needed]);
  return useSyncExternalStore(watchMath, () => mathReady, () => false);
}

function Formula({ segment }: { segment: MathSegment }) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const html = segment.pending ? null : renderTex(segment.tex, segment.display);
  const drawn = html === null ? <code>{segment.pending ? "" : segment.tex}</code> : <span dangerouslySetInnerHTML={{ __html: html }} />;
  if (!segment.display) return <span className={styles.math} data-tex={segment.tex}>{drawn}</span>;
  const label = copied ? t("chat.code.copied", "Copied") : t("chat.math.copy", "Copy LaTeX");
  return (
    <span className={styles.formula} data-tex={segment.tex} data-display="" aria-busy={segment.pending || undefined}>
      <span className={styles.formulaScroll} data-scroll="" tabIndex={0}>{drawn}</span>
      {!segment.pending && (
        <button
          type="button"
          className={styles.tool}
          aria-label={label}
          title={label}
          data-copied={copied || undefined}
          onClick={() => void navigator.clipboard.writeText(segment.tex).then(() => setCopied(true), () => undefined)}
        >
          <AnswerIcon name={copied ? "check" : "copy"} />
        </button>
      )}
    </span>
  );
}

const TONE_ICONS: Readonly<Record<CalloutTone, string>> = {
  note: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14 M10 9.2v4 M10 6.7h.01",
  tip: "M7.5 13.5c0-1.5-2-2.5-2-5.2a4.5 4.5 0 0 1 9 0c0 2.7-2 3.7-2 5.2z M8.3 16.5h3.4",
  important: "M10 3.5l2 4.2 4.5.6-3.3 3.2.8 4.5-4-2.2-4 2.2.8-4.5L3.5 8.3l4.5-.6z",
  warning: "M10 3.8L17 16H3z M10 8.5V12 M10 14h.01",
  caution: "M7.2 3.5h5.6l3.7 3.7v5.6l-3.7 3.7H7.2l-3.7-3.7V7.2z M10 7v3.7 M10 13h.01",
};

function Callout({ tone, title, children }: { tone: CalloutTone; title: string; children: React.ReactNode }) {
  const { t } = useLanguage();
  const names: Readonly<Record<CalloutTone, string>> = {
    note: t("chat.callout.note", "Note"),
    tip: t("chat.callout.tip", "Tip"),
    important: t("chat.callout.important", "Important"),
    warning: t("chat.callout.warning", "Warning"),
    caution: t("chat.callout.caution", "Caution"),
  };
  return (
    <aside className={styles.callout} data-tone={tone}>
      <p className={styles.calloutTitle}>
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
          <path d={TONE_ICONS[tone]} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {title || names[tone]}
      </p>
      {children}
    </aside>
  );
}

const elements = (node: HastNode | undefined, tag: string): HastNode[] =>
  (node?.children ?? []).flatMap((child) => (child.tagName === tag ? [child] : elements(child, tag)));

function readTable(node: HastNode, segments: readonly MathSegment[]): TableData {
  const cell = (item: HastNode) => ({
    text: nodeText(item).trim(),
    html: (item.children ?? [])
      .map((child) => cellHtml(child, (index) => `<span data-tex="${escapeHtml(segments[index]?.tex ?? "")}">${renderTex(segments[index]?.tex ?? "", false) ?? ""}</span>`))
      .join(""),
  });
  const [head, ...rows] = elements(node, "tr");
  const cells = [...elements(head, "th")];
  return {
    head: cells.map(cell),
    rows: rows.map((row) => elements(row, "td").map(cell)),
    align: cells.map((item) => {
      const align = item.properties?.align;
      return align === "left" || align === "right" || align === "center" ? align : null;
    }),
  };
}

export const copyAsWritten = (event: React.ClipboardEvent<HTMLElement>) => {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return;
  const picked = selection.getRangeAt(0).cloneContents();
  const formulas = picked.querySelectorAll<HTMLElement>("[data-tex]");
  if (!formulas.length) return;
  formulas.forEach((node) => node.replaceWith(node.hasAttribute("data-display") ? `\n$$\n${node.dataset.tex}\n$$\n` : `$${node.dataset.tex}$`));
  event.clipboardData.setData("text/plain", picked.textContent ?? "");
  event.preventDefault();
};

function OutsidePicture({ src, alt }: { src: string; alt: string }) {
  const { t } = useLanguage();
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" title={t("chat.picture.outside", "Opens a picture on another site")}>
      {alt || pictureHost(src)}
    </a>
  );
}

type Components = ComponentProps<typeof ReactMarkdown>["components"];

function componentsFor(segments: readonly MathSegment[], streaming: boolean, length: number): Components {
  return {
    span({ node }) {
      const segment = segments[Number((node as HastNode | undefined)?.properties?.dataMath)];
      return segment ? <Formula segment={segment} /> : null;
    },
    aside({ node, children }) {
      const { dataTone, dataTitle } = (node as HastNode).properties ?? {};
      return <Callout tone={dataTone as CalloutTone} title={String(dataTitle ?? "")}>{children}</Callout>;
    },
    details({ children, node }) {
      return <details className={styles.fold} open={Boolean((node as HastNode).properties?.open)}>{children}</details>;
    },
    table({ node }) {
      return <DataTable table={readTable(node as HastNode, segments)} />;
    },
    pre({ node }) {
      const code = (node as HastNode | undefined)?.children?.[0];
      const classes = code?.properties?.className;
      const info = Array.isArray(classes) ? String(classes[0] ?? "").replace(/^language-/, "") : "";
      const source = code ? nodeText(code).replace(/\n$/, "") : "";
      const end = (node as { position?: { end?: { offset?: number } } } | undefined)?.position?.end?.offset ?? 0;
      const writing = streaming && end >= length;
      if (info === "genyxo-plan") return <OfferedPlan source={source} />;
      if (info.startsWith("genyxo-")) return writing ? null : <AnswerCard kind={info.slice(7)} source={source} />;
      if (info === "mermaid" && !writing) return <MermaidDiagram source={source} />;
      const sheet = writing || !/^(?:csv|tsv)$/.test(info) ? null : readCsv(source, info === "tsv" ? "\t" : undefined);
      if (sheet) return <DataTable table={sheet} />;
      const named = /^(?:([\w+#-]+):)?([\w./\\-]*[\w-]\.(\w+))$/.exec(info);
      const meta = (code as { data?: { meta?: string } } | undefined)?.data?.meta ?? "";
      const title = /(?:title|file(?:name)?)="?([^"\s]+)/.exec(meta)?.[1];
      const file = /\bfile(?:name)?="?([^"\s]+)/.exec(meta)?.[1];
      if (file) return <AnswerFile name={file} language={info || (/\.(\w+)$/.exec(file)?.[1] ?? "text")} code={source} writing={writing} />;
      return <AnswerCode language={named ? (named[1] ?? named[3]) : info} name={named?.[2] ?? title} marks={/\{([\d,\s-]+)\}/.exec(meta)?.[1]} code={source} writing={writing} />;
    },
    img({ src, alt }) {
      if (isOwnPicture(src)) return <img src={src} alt={alt ?? ""} loading="lazy" />;
      return typeof src === "string" && /^https?:/i.test(src) ? <OutsidePicture src={src} alt={alt ?? ""} /> : null;
    },
    a({ href, children, node, ...props }) {
      const safe = href && /^(https?:|mailto:|\/|#)/i.test(href) ? href : undefined;
      const outside = safe?.startsWith("http");
      const label = node ? nodeText(node as HastNode) : "";
      const cite = outside && /^\[?\d{1,3}\]?$/.test(label);
      return (
        <a {...props} href={safe} target={outside ? "_blank" : undefined} rel={outside ? "noopener noreferrer" : undefined} className={cite ? "gx-cite" : undefined} data-index={cite ? label.replace(/\D/g, "") : undefined}>
          {cite ? siteName(safe!) : children}
        </a>
      );
    },
  };
}

export interface StreamingMessageRendererProps {
  content: string;
  thinking?: string;
  isStreaming?: boolean;
}

export const StreamingMessageRenderer = memo(function StreamingMessageRenderer({ content, thinking, isStreaming = false }: StreamingMessageRendererProps) {
  const { t } = useLanguage();
  const math = useMemo(() => {
    const clean = withoutNext(content, isStreaming);
    return extractMath(isStreaming ? settleAnswer(clean) : clean, { streaming: isStreaming });
  }, [content, isStreaming]);
  const ready = useMath(math.segments.length > 0);
  const prefix = useId();
  const footnotes = useMemo(
    () => ({ clobberPrefix: `${prefix}-`, footnoteLabel: t("chat.footnotes.label", "Footnotes"), footnoteBackLabel: t("chat.footnotes.back", "Back to the text") }),
    [prefix, t],
  );
  const rehype = useMemo(() => [answerFormat(math.segments)], [math]);
  const components = useMemo(
    () => componentsFor(math.segments, isStreaming, math.text.trimEnd().length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [math, isStreaming, ready],
  );

  return (
    <div className={styles.answer}>
      {thinking ? (
        <details className={styles.thinking}>
          <summary>{isStreaming ? t("chat.thinking.now", "Thinking…") : t("chat.thinking.done", "Thought process")}</summary>
          <p>{thinking}</p>
        </details>
      ) : null}
      <div className={styles.text} data-answer>
        <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }]]} remarkRehypeOptions={footnotes} rehypePlugins={rehype} components={components}>
          {math.text}
        </ReactMarkdown>
        {isStreaming ? <span aria-hidden="true" className={styles.caret} /> : null}
      </div>
    </div>
  );
});
