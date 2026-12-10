"use client";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import { messageList, type AnswerMenuAction, type AssistantRow } from "../model/message-list";
import { AnswerOutline } from "./AnswerOutline";
import { ReasoningBlock } from "./ReasoningBlock";
import { RevisionBar } from "./RevisionBar";
import { ROUTINE_STEPS } from "../model/thinking";

const MENU: { action: AnswerMenuAction; icon: string; key: string; label: string }[] = [
  { action: "reader", icon: "fas fa-book-open", key: "chat.answer_reader", label: "Reading mode" },
  { action: "canvas", icon: "fas fa-up-right-from-square", key: "chat.answer_canvas", label: "Open in canvas" },
  { action: "listen", icon: "fas fa-volume-high", key: "chat.answer_listen", label: "Read aloud" },
  { action: "download", icon: "fas fa-download", key: "chat.answer_download", label: "Download as Markdown" },
  { action: "report", icon: "far fa-flag", key: "chat.answer_report", label: "Report a problem" },
  { action: "sources", icon: "fas fa-link", key: "chat.answer_sources", label: "View sources" },
  { action: "reasoning", icon: "fas fa-timeline", key: "chat.answer_activity", label: "Response activity" },
];

function ActionButton({ icon, label, onClick, pressed, disabled }: { icon: string; label: string; onClick: () => void; pressed?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      className={`bot-action-btn${pressed ? " selected" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={pressed === undefined ? undefined : pressed}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
    >
      <i className={icon} aria-hidden="true"></i>
    </button>
  );
}

/** The "More" menu under an answer; closes on an outside click or Escape. */
function AnswerMenu({ rowKey }: { rowKey: string }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [below, setBelow] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  // Opens upward; below the button when the chat has no room above it (a short first answer).
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const menu = wrap.current.querySelector<HTMLElement>(".bot-more-menu");
    const box = wrap.current.closest("#chatBox")?.getBoundingClientRect() || { top: 0 };
    const room = wrap.current.getBoundingClientRect().top - Math.max(0, box.top);
    setBelow(Boolean(menu && menu.offsetHeight + 16 > room));
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div className="bot-more-wrap" ref={wrap}>
      <button
        type="button"
        className="bot-action-btn"
        title={t("chat.answer_more", "More")}
        aria-label={t("chat.answer_more", "More")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <i className="fas fa-ellipsis" aria-hidden="true"></i>
      </button>
      <div className={`bot-more-menu${open ? " show" : ""}`} role="menu" data-side={below ? "below" : undefined}>
        {MENU.map((item) => (
          <button
            key={item.action}
            type="button"
            role="menuitem"
            data-action={item.action}
            onClick={(event) => {
              messageList.assistantHandlers?.menu(rowKey, item.action, event.currentTarget);
              setOpen(false);
            }}
          >
            <i className={item.icon} aria-hidden="true"></i>
            <span>{t(item.key, item.label)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * An assistant answer. React draws its frame: state classes, the alternative
 * label, the slots IntelligenceHost fills (route, plan, fact check), the
 * error with Retry, the waiting loader, the actions and the model. The
 * answer's rendered markdown inside .message-content still comes from the
 * chat controller, so React gives that element no children.
 */
export const AssistantMessage = memo(function AssistantMessage({
  row,
  latest,
  canCompare,
}: {
  row: AssistantRow;
  latest: boolean;
  canCompare: boolean;
}) {
  const { t } = useLanguage();
  const handlers = () => messageList.assistantHandlers;
  const content = useRef<HTMLDivElement>(null);
  const failed = row.status === "failed";
  // The reasoning block shows the steps; the old one-line activity label would repeat them.
  const reasoningShown = Boolean(row.reasoning && (row.reasoning.thoughts.trim() || row.reasoning.steps.some((step) => !ROUTINE_STEPS.has(step.title))));
  const pending = row.status === "pending";
  const className = [
    "message",
    "bot-message",
    row.modelClass,
    row.restored && "is-restored",
    latest && "latest-bot-message",
    row.status === "streaming" && "streaming",
    pending && "gx-pending-reply",
    failed && "gx-turn-failed",
    row.voice && "gx-voice-reply",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      ref={(element) => {
        if (!element) return;
        messageList.register(row.key, element);
        return () => messageList.unregister(row.key, element);
      }}
      className={className}
      data-message-id={row.messageId ?? undefined}
      data-alternative-to={row.alternativeTo ?? undefined}
      data-activity={reasoningShown ? undefined : (row.activity ?? undefined)}
      data-rated={row.rated ? "true" : undefined}
    >
      <AnswerOutline content={content} ready={row.status === "idle"} />
      {row.alternativeTo && <span className="variant-label">{t("chat.alternative_answer", "Alternative answer")}</span>}
      {row.slots.route && <div className="gx-route-slot" />}
      {row.slots.plan && <div className="gx-plan-slot" />}
      {row.reasoning && !failed && <ReasoningBlock reasoning={row.reasoning} />}
      {/* Filled by the controller (markdown, code blocks, cards). */}
      <div ref={content} className="message-content" hidden={failed || pending} />
      {pending && (
        <div className="message-content">
          <div className="chat-loader" aria-label={t("chat.still_answering", "AI is still answering")}></div>
        </div>
      )}
      {failed && row.error && (
        <div className="message-content">
          <div className="gx-turn-error" role="alert">
            <span className="gx-turn-error-icon" aria-hidden="true">
              <i className="fas fa-triangle-exclamation"></i>
            </span>
            <div className="gx-turn-error-copy">
              <strong>{row.error.title}</strong>
              <small>{row.error.detail}</small>
            </div>
            <div className="gx-turn-error-actions">
              <button type="button" className="gx-retry-btn" onClick={() => handlers()?.retry(row.key)}>
                <i className="fas fa-rotate-right" aria-hidden="true"></i>
                <span>{t("chat.retry", "Retry")}</span>
              </button>
              <button type="button" className="gx-edit-btn" onClick={() => handlers()?.edit(row.key)}>
                <span>{t("chat.edit", "Edit")}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {row.revision && !failed && !pending && <RevisionBar rowKey={row.key} revision={row.revision} />}
      {row.slots.factCheck && <div className="gx-factcheck-slot" />}
      {!failed && !pending && (
        <div className="bot-message-actions">
          <ActionButton icon="far fa-thumbs-up" label={t("chat.answer_like", "Like")} pressed={row.rated === "like"} disabled={row.rated === "dislike"} onClick={() => handlers()?.rate(row.key, "like")} />
          <ActionButton icon="far fa-thumbs-down" label={t("chat.answer_dislike", "Dislike")} pressed={row.rated === "dislike"} disabled={row.rated === "like"} onClick={() => handlers()?.rate(row.key, "dislike")} />
          <ActionButton icon="fas fa-wand-magic-sparkles" label={t("chat.answer_alternative", "Answer with another model")} onClick={() => handlers()?.alternative(row.key)} />
          <ActionButton icon="fas fa-shield-halved" label={t("chat.answer_factcheck", "Check facts")} onClick={() => handlers()?.factCheck(row.key)} />
          {canCompare && <ActionButton icon="fas fa-columns" label={t("chat.answer_compare", "Compare answers")} onClick={() => handlers()?.compare(row.key)} />}
          <ActionButton icon="far fa-bookmark" label={t("chat.answer_save", "Save as document")} onClick={() => handlers()?.save(row.key)} />
          <ActionButton icon="far fa-copy" label={t("chat.answer_copy", "Copy response")} onClick={() => handlers()?.copy(row.key)} />
          <AnswerMenu rowKey={row.key} />
          {row.model && (
            <span className="message-meta">
              {row.modelIcon && <img src={row.modelIcon} alt="" width={14} height={14} />}
              {row.model}
            </span>
          )}
        </div>
      )}
    </div>
  );
});
