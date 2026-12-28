"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { answerHtml } from "@/shared/lib/answer-html";
import { marked } from "marked";
import { useLanguage } from "@/shared/i18n";
import { extractMath, loadMath, restoreMath, upgradeMath } from "@/features/conversation/model/math";
import { Speaker, collectSentences, detectLanguage, type SpeakerState } from "@/features/conversation/model/read-aloud";
import styles from "./ReaderView.module.css";

export type ReaderRequest = { messageId: string | null; html: string; markdown: string; model: string; apiBase: string; token: string };

const SIZE_KEY = "gx-reader-size";
const FONT_KEY = "gx-reader-font";
const SIZES = [16, 18, 20, 22, 25, 28, 32];
const RATES = [0.75, 1, 1.25, 1.5, 2];

const stored = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
};
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
};

/** Markdown (the simple version) as safe HTML, formulas included. */
function renderMarkdown(markdown: string) {
  const math = extractMath(markdown);
  return DOMPurify.sanitize(restoreMath(answerHtml(marked.parse(math.text) as string), math.segments));
}

/** The answer as the chat shows it, without the controls that only work there. */
function readable(html: string) {
  const doc = new DOMParser().parseFromString(DOMPurify.sanitize(html), "text/html");
  doc.body.querySelectorAll("button, .ai-code-actions, .ai-code-output, .ai-code-changes, iframe, .gx-canvas-card, [data-gx-outline]").forEach((node) => node.remove());
  return Array.from(doc.body.childNodes)
    .map((node) => (node.nodeType === Node.ELEMENT_NODE ? (node as Element).outerHTML : (node.textContent ?? "")))
    .join("");
}

/**
 * Reading mode: an answer full screen in large, calm type, read aloud with
 * the sentence being read highlighted, and a plain-language version one tap
 * away (written once by a fast model and kept with the message).
 */
export function ReaderView() {
  const { t, lang } = useLanguage();
  const [request, setRequest] = useState<ReaderRequest | null>(null);
  const [view, setView] = useState<"original" | "simple">("original");
  const [simple, setSimple] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState("");
  const [size, setSize] = useState(() => Number(stored(SIZE_KEY, "20")) || 20);
  const [serif, setSerif] = useState(() => stored(FONT_KEY, "sans") === "serif");
  const [speech, setSpeech] = useState<SpeakerState>({ playing: false, index: 0, count: 0 });
  const [rate, setRate] = useState(1);
  const dialog = useRef<HTMLDialogElement>(null);
  const article = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const speaker = useRef<Speaker | null>(null);
  const rateRef = useRef(1);

  useEffect(() => {
    const open = (event: Event) => {
      setRequest((event as CustomEvent<ReaderRequest>).detail);
      setView("original");
      setFailure("");
    };
    document.addEventListener("genyxo:reader-open", open);
    return () => document.removeEventListener("genyxo:reader-open", open);
  }, []);

  const close = useCallback(() => {
    speaker.current?.stop();
    setRequest(null);
  }, []);

  useEffect(() => {
    const element = dialog.current;
    if (!request || !element) return;
    if (!element.open) element.showModal();
    const closed = () => close();
    element.addEventListener("close", closed);
    return () => element.removeEventListener("close", closed);
  }, [request, close]);

  const simpleMarkdown = request?.messageId ? simple[request.messageId] : undefined;
  const html = useMemo(() => {
    if (!request) return "";
    if (view === "simple") return simpleMarkdown ? renderMarkdown(simpleMarkdown) : "";
    return readable(request.html);
  }, [request, view, simpleMarkdown]);
  const language = useMemo(() => detectLanguage((view === "simple" ? simpleMarkdown : request?.markdown) || ""), [request, view, simpleMarkdown]);
  const words = useMemo(() => ((view === "simple" ? simpleMarkdown : request?.markdown) || "").split(/\s+/).filter(Boolean).length, [request, view, simpleMarkdown]);

  // New text: formulas rendered, sentences found, reading starts over.
  useLayoutEffect(() => {
    speaker.current?.stop();
    speaker.current = null;
    const root = article.current;
    if (!root || !html) {
      setSpeech({ playing: false, index: 0, count: 0 });
      return;
    }
    const build = () => {
      speaker.current?.stop();
      speaker.current = new Speaker(collectSentences(root, language), language, setSpeech, scroller.current);
      speaker.current.rate = rateRef.current;
      setSpeech(speaker.current.state);
    };
    build();
    if (root.querySelector("[data-math-loading]")) void loadMath().then(() => {
      upgradeMath(root, (markup) => DOMPurify.sanitize(markup));
      build();
    });
    return () => speaker.current?.stop();
  }, [html, language]);

  const loadSimple = useCallback(async () => {
    if (!request?.messageId || simple[request.messageId]) return;
    setLoading(true);
    setFailure("");
    try {
      const response = await fetch(`${request.apiBase}/chat/messages/${request.messageId}/simplify`, {
        method: "POST",
        headers: { Authorization: `Bearer ${request.token}` },
      });
      const body = (await response.json().catch(() => ({}))) as { markdown?: string; message?: string };
      if (!response.ok || !body.markdown) throw new Error(response.status === 429 ? t("chat.reader.too_many", "Too many requests. Try again in a minute.") : body.message || "");
      setSimple((current) => ({ ...current, [request.messageId!]: body.markdown! }));
    } catch (error) {
      setFailure((error as Error).message || t("chat.reader.simple_failed", "The simple version could not be made right now."));
    } finally {
      setLoading(false);
    }
  }, [request, simple, t]);

  const choose = (next: "original" | "simple") => {
    setView(next);
    if (next === "simple") void loadSimple();
  };
  const resize = (by: number) => {
    const index = Math.max(0, Math.min(SIZES.length - 1, SIZES.findIndex((value) => value >= size) + by));
    setSize(SIZES[index]);
    store(SIZE_KEY, String(SIZES[index]));
  };
  const toggleFont = () => {
    setSerif((value) => {
      store(FONT_KEY, value ? "sans" : "serif");
      return !value;
    });
  };
  const changeRate = (value: number) => {
    setRate(value);
    rateRef.current = value;
    speaker.current?.setRate(value);
  };

  // Keyboard: Space reads or pauses, arrows move by sentence, +/- change the size.
  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest("button, select, input")) return;
    if (event.key === " ") {
      event.preventDefault();
      speaker.current?.toggle();
    } else if (event.key === "ArrowRight" && speech.count) {
      event.preventDefault();
      speaker.current?.step(1);
    } else if (event.key === "ArrowLeft" && speech.count) {
      event.preventDefault();
      speaker.current?.step(-1);
    } else if (event.key === "+" || event.key === "=") resize(1);
    else if (event.key === "-") resize(-1);
  };
  // A click on the text starts reading there while reading aloud.
  const onArticleClick = (event: React.MouseEvent) => {
    if (!speech.playing || !speaker.current || (event.target as HTMLElement).closest("a")) return;
    const index = speaker.current.indexAt(event.clientX, event.clientY);
    if (index >= 0) speaker.current.play(index);
  };

  if (!request) return null;
  const minutes = Math.max(1, Math.round(words / 220));
  const canSpeak = Speaker.supported();

  return (
    <dialog ref={dialog} className={styles.reader} aria-label={t("chat.reader.title", "Reading mode")} onKeyDown={onKeyDown} onCancel={(event) => { event.preventDefault(); close(); }}>
      <header className={styles.bar}>
        <div className={styles.segmented} role="radiogroup" aria-label={t("chat.reader.version", "Version")}>
          <button type="button" role="radio" aria-checked={view === "original"} onClick={() => choose("original")}>
            {t("chat.reader.original", "Original")}
          </button>
          <button type="button" role="radio" aria-checked={view === "simple"} onClick={() => choose("simple")} disabled={!request.messageId} title={request.messageId ? undefined : t("chat.reader.simple_after_save", "Available once the answer is saved")}>
            {t("chat.reader.simple", "Simpler")}
          </button>
        </div>
        <span className={styles.meta}>{t("chat.reader.minutes", "{n} min read").replace("{n}", String(minutes))}</span>
        <span className={styles.spacer} />
        <div className={styles.group} role="group" aria-label={t("chat.reader.text_size", "Text size")}>
          <button type="button" className={styles.tool} onClick={() => resize(-1)} disabled={size <= SIZES[0]} aria-label={t("chat.reader.smaller", "Smaller text")} title={t("chat.reader.smaller", "Smaller text")}>
            <span className={styles.small}>A</span>
          </button>
          <button type="button" className={styles.tool} onClick={() => resize(1)} disabled={size >= SIZES[SIZES.length - 1]} aria-label={t("chat.reader.larger", "Larger text")} title={t("chat.reader.larger", "Larger text")}>
            <span className={styles.large}>A</span>
          </button>
        </div>
        <button type="button" className={styles.tool} aria-pressed={serif} onClick={toggleFont} aria-label={t("chat.reader.serif", "Serif font")} title={t("chat.reader.serif", "Serif font")}>
          <span className={styles.serifMark}>Aa</span>
        </button>
        <button type="button" className={styles.tool} onClick={close} aria-label={t("chat.table.close", "Close")} title={t("chat.table.close", "Close")}>
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M5 5l10 10 M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div ref={scroller} className={styles.scroll} style={{ "--gx-reader-size": `${size}px` } as React.CSSProperties}>
        {view === "simple" && !simpleMarkdown ? (
          <div className={styles.state} role="status">
            {loading ? (
              <>
                <span className={styles.spinner} aria-hidden="true" />
                {t("chat.reader.simplifying", "Writing a simpler version…")}
              </>
            ) : failure ? (
              <>
                <p>{failure}</p>
                <button type="button" className={styles.retry} onClick={() => void loadSimple()}>
                  {t("chat.retry", "Retry")}
                </button>
              </>
            ) : null}
          </div>
        ) : (
          <article
            ref={article}
            lang={language}
            className={`${styles.article}${serif ? ` ${styles.serif}` : ""}`}
            onClick={onArticleClick}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
        {view === "simple" && simpleMarkdown && <p className={styles.note}>{t("chat.reader.simple_note", "A simpler retelling of the answer. Check the original for every detail.")}</p>}
      </div>

      {canSpeak && speech.count > 0 && (
        <div className={styles.player} role="group" aria-label={t("chat.reader.read_aloud", "Read aloud")}>
          <button type="button" className={styles.playerTool} onClick={() => speaker.current?.step(-1)} aria-label={t("chat.reader.previous", "Previous sentence")} title={t("chat.reader.previous", "Previous sentence")}>
            <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 4.5v11 M15.5 4.5 8 10l7.5 5.5Z" fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>
          </button>
          <button type="button" className={styles.play} onClick={() => speaker.current?.toggle()} aria-label={speech.playing ? t("chat.reader.pause", "Pause") : t("chat.reader.read_aloud", "Read aloud")}>
            {speech.playing ? (
              <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.5h2.5v11H6.5z M11 4.5h2.5v11H11z" fill="currentColor" /></svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.2v11.6L16 10Z" fill="currentColor" /></svg>
            )}
            <span>{speech.playing ? t("chat.reader.pause", "Pause") : t("chat.reader.read_aloud", "Read aloud")}</span>
          </button>
          <button type="button" className={styles.playerTool} onClick={() => speaker.current?.step(1)} aria-label={t("chat.reader.next", "Next sentence")} title={t("chat.reader.next", "Next sentence")}>
            <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M14 4.5v11 M4.5 4.5 12 10l-7.5 5.5Z" fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>
          </button>
          <span className={styles.progress} aria-live="off">
            {speech.index + 1} / {speech.count}
          </span>
          <label className={styles.rate}>
            <span className={styles.visuallyHidden}>{t("chat.reader.speed", "Speed")}</span>
            <select value={rate} onChange={(event) => changeRate(Number(event.target.value))}>
              {RATES.map((value) => (
                <option key={value} value={value}>
                  {new Intl.NumberFormat(lang).format(value)}×
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </dialog>
  );
}
