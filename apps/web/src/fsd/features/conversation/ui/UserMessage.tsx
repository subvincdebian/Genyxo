"use client";
import { memo, useState, type KeyboardEvent } from "react";
import { useLanguage } from "@/shared/i18n";
import { messageList, type UserRow } from "../model/message-list";
import { splitQuote } from "../model/quote";

/** Long prompts start folded so a chat stays scannable. */
function isLong(text: string) {
  return text.length > 420 || text.split("\n").length > 8;
}

/**
 * A message the user sent: attached files, the text (folded when long) and
 * its actions. Markup and class names match the chat's styles and the
 * keyboard shortcut that edits the last message.
 */
export const UserMessage = memo(function UserMessage({ row }: { row: UserRow }) {
  const { t } = useLanguage();
  // A question about part of an answer shows that part as a quote above it.
  const quoted = splitQuote(row.text);
  const text = quoted ? quoted.rest : row.text;
  const collapsible = Boolean(text) && isLong(text);
  const [collapsed, setCollapsed] = useState(collapsible);
  const handlers = () => messageList.handlers;
  const open = (index: number, imageSrc: string) => handlers()?.openAttachment(row.key, index, imageSrc);
  const onImageKey = (event: KeyboardEvent, index: number, imageSrc: string) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    open(index, imageSrc);
  };
  return (
    <div
      ref={(element) => {
        if (!element) return;
        messageList.register(row.key, element);
        return () => messageList.unregister(row.key, element);
      }}
      className={["message", "user-message", row.modelClass, row.restored ? "is-restored" : ""].filter(Boolean).join(" ")}
      data-message-id={row.messageId ?? undefined}
    >
      <div className="message-content">
        {row.attachments.length > 0 && (
          <div className="message-attachments">
            {row.attachments.map((file, index) =>
              file.imageSrc ? (
                <img
                  key={index}
                  src={file.imageSrc}
                  alt={file.name}
                  title={file.name}
                  className="chat-image-preview"
                  tabIndex={0}
                  onClick={() => open(index, file.imageSrc)}
                  onKeyDown={(event) => onImageKey(event, index, file.imageSrc)}
                />
              ) : (
                <button key={index} type="button" className="chat-file-preview" title={`Open ${file.name}`} onClick={() => open(index, "")}>
                  <i className={file.icon} aria-hidden="true"></i>
                  <span className="chat-file-info">
                    <span className="chat-file-name">{file.name}</span>
                    <span className="chat-file-kind">{file.kind}</span>
                  </span>
                  {file.size && <span className="chat-file-size">{file.size}</span>}
                </button>
              ),
            )}
          </div>
        )}
        {quoted && (
          <blockquote className="user-message-quote" aria-label={t("chat.selection.quoted", "Quoted from the answer")}>
            <svg width="12" height="12" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M8 5H4.5v5H8c0 2-1 3.5-3.5 4M16 5h-3.5v5H16c0 2-1 3.5-3.5 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{quoted.quote}</span>
          </blockquote>
        )}
        {text && (
          <div className={`message-text user-message-text${collapsed ? " is-collapsed" : ""}`}>{text}</div>
        )}
        <div className="user-message-actions">
          {collapsible && (
            <button
              type="button"
              className="message-action-btn expand-message-btn"
              aria-expanded={!collapsed}
              onClick={() => {
                setCollapsed((value) => !value);
                handlers()?.resized();
              }}
            >
              <i className={`fas fa-chevron-${collapsed ? "down" : "up"}`} aria-hidden="true"></i>
              <span>{collapsed ? t("chat.expand_text", "Expand text") : t("chat.collapse_text", "Collapse text")}</span>
            </button>
          )}
          {row.text && (
            <button
              type="button"
              className="message-action-btn edit-message-btn"
              aria-label={t("chat.edit_in_composer", "Edit in composer")}
              title={t("chat.edit_in_composer", "Edit in composer")}
              onClick={() => handlers()?.editInComposer(row.text)}
            >
              <i className="fas fa-pen" aria-hidden="true"></i>
            </button>
          )}
          <button
            type="button"
            className="message-action-btn copy-message-btn"
            aria-label={t("chat.copy_message", "Copy message")}
            title={t("chat.copy_message", "Copy message")}
            onClick={() => handlers()?.copy(row.key)}
          >
            <i className="far fa-copy" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </div>
  );
});
