"use client";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/shared/i18n";
import { Bone, SkeletonShell } from "@/shared/ui/Skeleton";
import { Spinner } from "@/shared/ui/Spinner";
import {
  AttachButton,
  AttachedFiles,
  readUploads,
  type Upload,
} from "@/shared/ui/SupportFiles";
import {
  saveFile,
  sendReply,
  setTicketOpen,
  SupportError,
  type Conversation,
} from "../model/support-api";
import { useConversation } from "../model/use-support";
import { TicketBadges, When } from "./ticket-parts";
import styles from "./support-content.module.css";

type Problem = "reply" | "action" | "limit" | "files";

function Thread({
  ticket,
  onChange,
}: {
  ticket: Conversation;
  onChange: (next: Conversation) => void;
}) {
  const { t } = useLanguage();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Upload[]>([]);
  const [busy, setBusy] = useState<"reply" | "state" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const closed = ticket.status === "CLOSED";

  useEffect(() => title.current?.focus(), []);

  async function run(
    name: "reply" | "state",
    failed: Problem,
    action: () => Promise<Conversation>,
  ) {
    if (busy) return false;
    setBusy(name);
    setProblem(null);
    try {
      onChange(await action());
      return true;
    } catch (error) {
      setProblem(
        error instanceof SupportError && [409, 429].includes(error.status)
          ? "limit"
          : failed,
      );
      return false;
    } finally {
      setBusy(null);
    }
  }

  const problems: Record<Problem, string> = {
    reply: t("support.reply_error", "Your reply was not sent. Try again."),
    action: t("support.action_error", "This did not work. Try again."),
    limit: t(
      "support.too_many",
      "You have 10 open requests or wrote too often. Close one or wait a little.",
    ),
    files: t(
      "support.files_error",
      "Attach up to 3 pictures, PDF, office or text files, 1.4 MB together.",
    ),
  };

  return (
    <>
      <header className={styles.ticketHeader}>
        <h2 ref={title} tabIndex={-1} className={styles.threadTitle}>
          <span className={styles.ticketId}>#{ticket.id}</span>
          {ticket.subject}
        </h2>
        <TicketBadges status={ticket.status} priority={ticket.priority} />
      </header>
      <ol className={styles.thread}>
        {ticket.messages.map((message) => (
          <li
            key={message.id}
            className={message.author === "staff" ? styles.reply : styles.mine}
          >
            <p className={styles.meta}>
              <strong>
                {message.author === "staff"
                  ? t("support.team", "Genyxo support")
                  : t("support.you", "You")}
              </strong>{" "}
              <When at={message.createdAt} />
            </p>
            <p className={styles.message}>{message.body}</p>
            {message.files.length > 0 && (
              <div className={styles.files}>
                {message.files.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    className={styles.quiet}
                    onClick={() =>
                      void saveFile(file.id, file.name).catch(() =>
                        setProblem("action"),
                      )
                    }
                  >
                    {file.name}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          void run("reply", "reply", () =>
            sendReply(ticket.id, text.trim(), files),
          ).then((sent) => {
            if (!sent) return;
            setText("");
            setFiles([]);
          });
        }}
      >
        {closed && (
          <p className={styles.meta}>
            {t(
              "support.closed_text",
              "This request is closed. Write a reply to open it again.",
            )}
          </p>
        )}
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ticketReply">
            {t("support.reply", "Your reply")}
          </label>
          <textarea
            id="ticketReply"
            className={`${styles.input} ${styles.textarea}`}
            rows={4}
            maxLength={5000}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <AttachedFiles
          files={files}
          remove={(name) =>
            setFiles(files.filter((file) => file.name !== name))
          }
        />
        {problem && (
          <p role="alert" className={styles.error}>
            {problems[problem]}
          </p>
        )}
        <div className={styles.formFooter}>
          <button
            type="button"
            className={styles.quiet}
            disabled={busy !== null}
            aria-busy={busy === "state"}
            onClick={() =>
              void run("state", "action", () =>
                setTicketOpen(ticket.id, closed),
              )
            }
          >
            {closed
              ? t("support.reopen", "Open again")
              : t("support.close", "Close request")}
          </button>
          <div className={styles.actions}>
            <AttachButton
              onPick={(list) =>
                void readUploads(files, list).then(
                  (next) => {
                    setProblem(null);
                    setFiles(next);
                  },
                  () => setProblem("files"),
                )
              }
            />
            <button
              type="submit"
              className={styles.submit}
              disabled={!text.trim() || busy !== null}
              aria-busy={busy === "reply"}
            >
              {busy === "reply" && <Spinner size="sm" />}
              {t("support.send_reply", "Send")}
            </button>
          </div>
        </div>
      </form>
    </>
  );
}

export function ConversationView({
  account,
  id,
  onBack,
}: {
  account: string;
  id: number;
  onBack: () => void;
}) {
  const { t } = useLanguage();
  const client = useQueryClient();
  const ticket = useConversation(account, id);
  return (
    <section className={styles.card}>
      <div className={styles.form}>
        <button type="button" className={styles.back} onClick={onBack}>
          {t("support.back", "All requests")}
        </button>
        {ticket.data ? (
          <Thread
            key={id}
            ticket={ticket.data}
            onChange={(next) => {
              client.setQueryData(["support", account, "ticket", id], next);
              void client.invalidateQueries({
                queryKey: ["support", account, "list"],
              });
            }}
          />
        ) : ticket.isError ? (
          <div role="alert" className={styles.empty}>
            <p>{t("support.error_loading", "Your requests did not load.")}</p>
            <button
              type="button"
              className={styles.quiet}
              onClick={() => void ticket.refetch()}
            >
              {t("support.retry", "Try again")}
            </button>
          </div>
        ) : (
          <SkeletonShell label={t("support.loading", "Loading tickets...")}>
            <Bone width="60%" height={18} />
            <Bone width="100%" height={90} />
          </SkeletonShell>
        )}
      </div>
    </section>
  );
}
