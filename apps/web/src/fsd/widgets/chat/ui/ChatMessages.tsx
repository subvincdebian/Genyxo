"use client";
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { savedMessageId, type ChatMessageItem } from "@/features/conversation/model/conversation-store";
import { offersPlan, planAsList } from "@/features/conversation/model/plan";
import { splitQuote } from "@/features/conversation/model/quote";
import { Speaker, collectSentences } from "@/features/conversation/model/read-aloud";
import { ROUTINE_STEPS } from "@/features/conversation/model/thinking";
import { AnswerOutline } from "@/features/conversation/ui/AnswerOutline";
import { ReasoningBlock } from "@/features/conversation/ui/ReasoningBlock";
import { RevisionBar } from "@/features/conversation/ui/RevisionBar";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { canvasDocument, openCanvas } from "../lib/canvas";
import { answerLanguage, type AnswerActions } from "../model/use-answer-actions";
import { CanvasCard } from "./AnswerFile";
import styles from "./ChatMessages.module.css";
import { FactCheckCard } from "./intelligence/FactCheck";
import { PlanCard } from "./intelligence/PlanCard";
import { FollowedPlan, PlanOffer } from "./intelligence/PlanOffer";
import { RouteBadge } from "./intelligence/RouteBadge";
import type { FactCheckResult } from "./intelligence/shared";
import { StreamingMessageRenderer } from "./StreamingMessageRenderer";

export interface MessageActions extends AnswerActions {
  edit: (text: string) => void;
  retry: (id: string) => void;
  editFailed: (id: string) => void;
  canRetry: (id: string) => boolean;
  alternative: (message: ChatMessageItem) => void;
  compare: (message: ChatMessageItem) => void;
  startPlan: (text: string) => void;
}

const PATHS = {
  like: "M7 9.2 10 3.5c1.2 0 2 .9 2 2v2.7h3.3c1 0 1.7.9 1.5 1.9l-1 5c-.1.8-.8 1.4-1.6 1.4H7z M7 9.2H4v7.3h3",
  dislike: "M13 10.8 10 16.5c-1.2 0-2-.9-2-2v-2.7H4.7c-1 0-1.7-.9-1.5-1.9l1-5c.1-.8.8-1.4 1.6-1.4H13z M13 10.8h3V3.5h-3",
  compare: "M3.5 4.5h5v11h-5z M11.5 4.5h5v11h-5z",
  save: "M6 3.5h8v13l-4-3-4 3z",
  retry: "M15.5 10a5.5 5.5 0 1 1-1.7-4 M15.5 3.5v3h-3",
  flag: "M5 17V3.5 M5 4.5h9.5l-2 3 2 3H5",
  book: "M10 5.5c-1.5-1.2-3.5-1.5-6-1.5v10.5c2.5 0 4.5.3 6 1.5 1.5-1.2 3.5-1.5 6-1.5V4c-2.5 0-4.5.3-6 1.5z M10 5.5V16",
  alert: "M10 3.5 17.5 16.5h-15z M10 8.5V12 M10 14.2v.1",
} as const;
const Glyph = ({ name }: { name: keyof typeof PATHS }) => (
  <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
    <path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function Action({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`bot-action-btn${pressed ? " selected" : ""}`} title={label} aria-label={label} aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

function MoreMenu({ items }: { items: readonly { id: string; label: string; icon: ReactNode; run: () => void }[] }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [below, setBelow] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const menu = wrap.current?.querySelector<HTMLElement>(".bot-more-menu");
    if (!open || !menu || !wrap.current) return;
    const top = wrap.current.closest("[role=log]")?.getBoundingClientRect().top ?? 0;
    setBelow(menu.offsetHeight + 16 > wrap.current.getBoundingClientRect().top - Math.max(0, top));
    menu.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const label = t("chat.answer_more", "More");
  return (
    <div
      className="bot-more-wrap"
      ref={wrap}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
        const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]")];
        rows[(rows.indexOf(document.activeElement as HTMLElement) + step + rows.length) % rows.length]?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        className="bot-action-btn"
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <WorkspaceIcon name="more" size={16} />
      </button>
      <div className={`bot-more-menu${open ? " show" : ""}`} role="menu" aria-label={label} data-side={below ? "below" : undefined}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            data-action={item.id}
            onClick={() => {
              setOpen(false);
              item.run();
            }}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const siteName = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export const AnswerMessage = memo(function AnswerMessage({
  message,
  latest,
  still,
  canCompare,
  model,
  actions,
}: {
  message: ChatMessageItem;
  latest: boolean;
  still?: boolean;
  canCompare: boolean;
  model: { label: string; icon: string } | null;
  actions: MessageActions;
}) {
  const { t } = useLanguage();
  const bubble = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [speaker, setSpeaker] = useState<Speaker | null>(null);
  const [showSources, setShowSources] = useState(false);
  const sourcesId = useId();
  const id = savedMessageId(message);
  const streaming = Boolean(message.isStreaming);
  const waiting = streaming && !message.content;
  const reasoned = Boolean(message.reasoning && (message.reasoning.thoughts.trim() || message.reasoning.steps.some((step) => !ROUTINE_STEPS.has(step.title))));

  useEffect(() => () => speaker?.stop(), [speaker]);
  useEffect(() => {
    const revision = message.revision;
    const root = content.current?.querySelector("[data-answer]");
    if (!root || !revision || revision.status === "failed") return;
    const flat = (text: string) => text.replace(/[\s*_`#>-]+/g, " ").trim();
    const target = flat(revision.status === "done" ? (revision.after ?? "") : revision.selection);
    const mark = revision.status === "done" ? "gx-revised" : "gx-revising";
    const blocks = [...root.children].filter((block) => {
      const text = flat(block.textContent ?? "");
      return text && target && (text.includes(target) || target.includes(text));
    });
    blocks.forEach((block) => block.classList.add(mark));
    return () => blocks.forEach((block) => block.classList.remove(mark));
  }, [message.revision, message.content]);
  const page = useMemo(() => (streaming || message.failed ? null : canvasDocument(message.content)), [message.content, message.failed, streaming]);
  const wrote = useRef(streaming);
  useEffect(() => {
    if (streaming) wrote.current = true;
    else if (wrote.current) {
      wrote.current = false;
      if (page && !message.stopped && !message.error) openCanvas(page);
    }
  }, [message.error, message.stopped, page, streaming]);
  const listen = () => {
    if (speaker) {
      setSpeaker(null);
      return;
    }
    const root = content.current?.querySelector("[data-answer]");
    if (!root || !Speaker.supported()) return;
    const language = answerLanguage(message);
    let started = false;
    const next = new Speaker(collectSentences(root, language), language, (state) => {
      if (state.playing) started = true;
      else if (started) setSpeaker((current) => (current === next ? null : current));
    });
    setSpeaker(next);
    next.play(0);
  };
  const listenRef = useRef(listen);
  useEffect(() => {
    listenRef.current = listen;
  });
  useEffect(() => {
    if (!latest) return;
    const command = (event: Event) => {
      if ((event as CustomEvent<{ action: string }>).detail.action === "read-aloud") listenRef.current();
    };
    document.addEventListener("genyxo:chat-command", command);
    return () => document.removeEventListener("genyxo:chat-command", command);
  }, [latest]);

  const className = [
    "message",
    "bot-message",
    latest && "latest-bot-message",
    streaming && "streaming",
    waiting && "gx-pending-reply",
    message.failed && "gx-turn-failed",
    still && styles.still,
  ]
    .filter(Boolean)
    .join(" ");
  const sources = message.sources ?? [];
  return (
    <div
      ref={(node) => {
        bubble.current = node;
        setElement(node);
      }}
      className={className}
      data-message-id={id ?? undefined}
      data-alternative-to={message.alternativeTo}
      data-activity={reasoned ? undefined : message.activity}
    >
      <AnswerOutline content={content} ready={!streaming && !message.failed} />
      {message.alternativeTo && <span className="variant-label">{t("chat.alternative_answer", "Alternative answer")}</span>}
      {!message.failed && (message.route || reasoned) && (
        <div className={styles.progress}>
          {message.route && <RouteBadge route={message.route} answerWith={(next) => actions.answerWith(message, next)} />}
          {message.reasoning && reasoned && <ReasoningBlock reasoning={message.reasoning} />}
        </div>
      )}
      {message.plan && <PlanCard plan={message.plan} />}
      {!message.plan && <FollowedPlan id={message.id} content={message.content} live={streaming} />}
      {message.failed ? (
        <div className="message-content">
          <div className="gx-turn-error" role="alert">
            <span className="gx-turn-error-icon">
              <Glyph name="alert" />
            </span>
            <div className="gx-turn-error-copy">
              <strong>{message.failed.title}</strong>
              {message.failed.detail && <small title={message.failed.detail}>{message.failed.detail}</small>}
            </div>
            <div className="gx-turn-error-actions">
              {message.failed.needsCredits && (
                <a className={styles.topUp} href="/#products">
                  {t("account.top_up", "Add credits")}
                </a>
              )}
              {actions.canRetry(message.id) && (
                <>
                  <button type="button" className="gx-retry-btn" onClick={() => actions.retry(message.id)}>
                    <Glyph name="retry" />
                    <span>{t("chat.retry", "Retry")}</span>
                  </button>
                  <button type="button" className="gx-edit-btn" onClick={() => actions.editFailed(message.id)}>
                    {t("chat.edit", "Edit")}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div ref={content} className="message-content">
          {waiting && !reasoned ? <div className="chat-loader" aria-label={t("chat.still_answering", "AI is still answering")} /> : null}
          {message.content ? <StreamingMessageRenderer content={message.content} isStreaming={streaming} /> : null}
          {page && !page.named && <CanvasCard content={page.content} language={page.language} lines={page.lines} />}
        </div>
      )}
      {message.stopped && (
        <p className={`gx-stopped ${styles.stopped}`} role="status">
          {t("chat.stopped", "Response stopped.")}
        </p>
      )}
      {message.error && (
        <p className={styles.problem} role="alert">
          {message.error}
        </p>
      )}
      {message.revision && !streaming && (
        <RevisionBar revision={message.revision} onUndo={() => actions.undoRevision(message)} onDismiss={() => actions.dismissRevision(message)} />
      )}
      {message.factCheck && id && element && !streaming ? (
        <FactCheckCard
          detail={{
            bubble: element,
            messageId: id,
            answerModel: message.model ?? "",
            result: message.factCheck as FactCheckResult,
            api: "/api",
            token: () => localStorage.getItem("authToken") ?? "",
            onBalance: (balance) => document.dispatchEvent(new CustomEvent("genyxo:balance", { detail: balance })),
          }}
        />
      ) : null}
      {latest && !streaming && !message.failed && !message.stopped && offersPlan(message.content) && (
        <PlanOffer onStart={actions.startPlan} onChange={actions.edit} />
      )}
      {!streaming && !message.failed && message.content && (
        <div className="bot-message-actions">
          <Action label={t("chat.answer_copy", "Copy response")} onClick={() => actions.copy(planAsList(message.content))}>
            <WorkspaceIcon name="copy" size={16} />
          </Action>
          <Action label={t("chat.answer_like", "Like")} pressed={message.rated === "like"} onClick={() => actions.rate(message, "like")}>
            <Glyph name="like" />
          </Action>
          <Action label={t("chat.answer_dislike", "Dislike")} pressed={message.rated === "dislike"} onClick={() => actions.rate(message, "dislike")}>
            <Glyph name="dislike" />
          </Action>
          <Action label={t("chat.answer_alternative", "Answer with another model")} onClick={() => actions.alternative(message)}>
            <WorkspaceIcon name="sparkles" size={16} />
          </Action>
          {canCompare && (
            <Action label={t("chat.answer_compare", "Compare answers")} onClick={() => actions.compare(message)}>
              <Glyph name="compare" />
            </Action>
          )}
          {speaker && (
            <Action label={t("chat.actions.stop_reading", "Stop reading")} pressed onClick={listen}>
              <WorkspaceIcon name="stop" size={16} />
            </Action>
          )}
          <MoreMenu
            items={[
              {
                id: "reader",
                label: t("chat.answer_reader", "Reading mode"),
                icon: <Glyph name="book" />,
                run: () => actions.read(message, content.current?.querySelector("[data-answer]")?.cloneNode(true) ?? ""),
              },
              { id: "listen", label: t("chat.answer_listen", "Read aloud"), icon: <WorkspaceIcon name="volume" size={16} />, run: listen },
              {
                id: "canvas",
                label: t("chat.answer_canvas", "Open in canvas"),
                icon: <WorkspaceIcon name="canvas" size={16} />,
                run: () => actions.canvas(message),
              },
              { id: "save", label: t("chat.answer_save", "Save as document"), icon: <Glyph name="save" />, run: () => actions.save(message) },
              {
                id: "download",
                label: t("chat.answer_download", "Download as Markdown"),
                icon: <WorkspaceIcon name="download" size={16} />,
                run: () => actions.download(message),
              },
              {
                id: "report",
                label: t("chat.answer_report", "Report a problem"),
                icon: <Glyph name="flag" />,
                run: () => window.open("/support", "_blank", "noopener"),
              },
            ]}
          />
          {sources.length > 0 && (
            <button
              type="button"
              className={styles.sourcesToggle}
              aria-expanded={showSources}
              aria-controls={sourcesId}
              onClick={() => setShowSources(!showSources)}
            >
              <WorkspaceIcon name="link" size={14} />
              {t("chat.sources_count", "Sources: {n}").replace("{n}", String(sources.length))}
            </button>
          )}
          {model && (
            <span className="message-meta">
              <img src={model.icon} alt="" width={14} height={14} />
              {model.label}
            </span>
          )}
        </div>
      )}
      {showSources && (
        <ul id={sourcesId} className={styles.sources}>
          {sources.map((source) => (
            <li key={source}>
              {/^https?:\/\//i.test(source) ? (
                <a href={source} target="_blank" rel="noopener noreferrer" title={source}>
                  {siteName(source)}
                </a>
              ) : (
                source
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

const isLong = (text: string) => text.length > 420 || text.split("\n").length > 8;

const taskRun = (content: string) => {
  const source = /^\s*```genyxo-task-run\s*\n([\s\S]*?)\n```\s*$/.exec(content)?.[1];
  if (!source) return null;
  try {
    const { title, prompt } = JSON.parse(source) as { title?: unknown; prompt?: unknown };
    return { title: typeof title === "string" ? title : "", prompt: typeof prompt === "string" ? prompt : "" };
  } catch {
    return null;
  }
};

function TaskRunMessage({ message, run }: { message: ChatMessageItem; run: { title: string; prompt: string } }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const promptId = useId();
  return (
    <div className="message task-run-message" data-message-id={savedMessageId(message) ?? undefined}>
      <button type="button" className="gx-task-run" aria-expanded={open} aria-controls={promptId} onClick={() => setOpen(!open)}>
        <WorkspaceIcon name="clock" size={15} />
        <span>{run.title || t("chat.task_run", "Scheduled task")}</span>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M4.5 3 7.5 6l-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <p id={promptId} className="gx-task-run-prompt">
          {run.prompt}
        </p>
      )}
    </div>
  );
}

export const QuestionMessage = memo(function QuestionMessage({
  message,
  still,
  actions,
}: {
  message: ChatMessageItem;
  still?: boolean;
  actions: MessageActions;
}) {
  const { t } = useLanguage();
  const run = useMemo(() => taskRun(message.content), [message.content]);
  const quoted = splitQuote(message.content);
  const text = quoted ? quoted.rest : message.content;
  const long = isLong(text);
  const [collapsed, setCollapsed] = useState(long);
  const editLabel = t("chat.edit_in_composer", "Edit in composer");
  const copyLabel = t("chat.copy_message", "Copy message");
  if (run) return <TaskRunMessage message={message} run={run} />;
  return (
    <div className={`message user-message${still ? ` ${styles.still}` : ""}`} data-message-id={savedMessageId(message) ?? undefined}>
      <div className="message-content">
        {message.files?.length ? (
          <div className="message-attachments">
            {message.files.map((file, index) =>
              file.src ? (
                <img key={index} src={file.src} alt={file.name} title={file.name} className="chat-image-preview" />
              ) : (
                <span key={index} className={styles.file}>
                  <WorkspaceIcon name="file" size={16} />
                  <span>{file.name}</span>
                </span>
              ),
            )}
          </div>
        ) : null}
        {quoted && (
          <blockquote className="user-message-quote" aria-label={t("chat.selection.quoted", "Quoted from the answer")}>
            <span>{quoted.quote}</span>
          </blockquote>
        )}
        {text && <div className={`message-text user-message-text${collapsed ? " is-collapsed" : ""}`}>{text}</div>}
        <div className="user-message-actions">
          {long && (
            <button type="button" className="message-action-btn" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
              {collapsed ? t("chat.expand_text", "Expand text") : t("chat.collapse_text", "Collapse text")}
            </button>
          )}
          {message.content && (
            <>
              <button
                type="button"
                className="message-action-btn edit-message-btn"
                aria-label={editLabel}
                title={editLabel}
                onClick={() => actions.edit(message.content)}
              >
                <WorkspaceIcon name="edit" size={15} />
              </button>
              <button type="button" className="message-action-btn" aria-label={copyLabel} title={copyLabel} onClick={() => actions.copy(message.content)}>
                <WorkspaceIcon name="copy" size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
});
