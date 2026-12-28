"use client";
import { useState, type FormEvent } from "react";
import { useLanguage } from "@/shared/i18n";
import { Spinner } from "@/shared/ui/Spinner";
import {
  AttachButton,
  AttachedFiles,
  readUploads,
} from "@/shared/ui/SupportFiles";
import {
  createTicket,
  SupportError,
  type NewTicket,
} from "../model/support-api";
import { notify, PRIORITIES } from "./ticket-parts";
import styles from "./support-content.module.css";

type Problem = "validation" | "request" | "limit" | "files";

const emptyForm: Required<NewTicket> = {
  subject: "",
  message: "",
  priority: "MEDIUM",
  files: [],
};

export function NewTicketForm({ onCreated }: { onCreated: () => void }) {
  const { t } = useLanguage();
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const change = (patch: Partial<NewTicket>) =>
    setForm((current) => ({ ...current, ...patch }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const subject = form.subject.trim();
    const message = form.message.trim();
    if (
      subject.length < 5 ||
      subject.length > 100 ||
      message.length < 10 ||
      message.length > 2000
    ) {
      setProblem("validation");
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await createTicket({
        subject,
        message,
        priority: form.priority,
        ...(form.files.length ? { files: form.files } : {}),
      });
      setForm((current) => (current === form ? emptyForm : current));
      notify(t("support.toast_success", "Ticket created successfully!"));
      onCreated();
    } catch (error) {
      setProblem(
        error instanceof SupportError && [409, 429].includes(error.status)
          ? "limit"
          : "request",
      );
    } finally {
      setBusy(false);
    }
  }

  const problems: Record<Problem, string> = {
    validation: t(
      "support.validation_error",
      "Subject must contain 5–100 characters and message 10–2000 characters.",
    ),
    request: t("support.toast_error", "Error creating ticket."),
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
    <section className={styles.card} aria-labelledby="supportCreateTitle">
      <h2 id="supportCreateTitle" className={styles.sectionTitle}>
        {t("support.create_title", "Create new ticket")}
      </h2>
      <form
        id="createTicketForm"
        className={styles.form}
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ticketSubject">
            {t("support.form_subject", "Subject")}
          </label>
          <input
            className={styles.input}
            type="text"
            id="ticketSubject"
            placeholder={t(
              "support.form_subject_placeholder",
              "e.g., Payment issue",
            )}
            required
            minLength={5}
            maxLength={100}
            value={form.subject}
            onChange={(event) => change({ subject: event.target.value })}
          />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ticketMessage">
            {t("support.form_message", "Message")}
          </label>
          <textarea
            className={`${styles.input} ${styles.textarea}`}
            id="ticketMessage"
            rows={5}
            placeholder={t(
              "support.form_message_placeholder",
              "Describe your problem...",
            )}
            required
            minLength={10}
            maxLength={2000}
            value={form.message}
            onChange={(event) => change({ message: event.target.value })}
          />
        </div>
        <AttachedFiles
          files={form.files}
          remove={(name) =>
            change({ files: form.files.filter((file) => file.name !== name) })
          }
        />
        <div className={styles.formFooter}>
          <fieldset className={styles.priority}>
            <legend className={styles.label}>
              {t("support.label_priority", "Priority:")}
            </legend>
            <div className={styles.segmented}>
              {PRIORITIES.map(({ value, label }) => (
                <label key={value} className={styles.segment}>
                  <input
                    type="radio"
                    name="ticketPriority"
                    value={value}
                    checked={form.priority === value}
                    onChange={() => change({ priority: value })}
                  />
                  <span>
                    {t(`support.priority_${value.toLowerCase()}`, label)}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className={styles.actions}>
            <AttachButton
              onPick={(list) =>
                void readUploads(form.files, list).then(
                  (files) => {
                    setProblem(null);
                    change({ files });
                  },
                  () => setProblem("files"),
                )
              }
            />
            <button
              type="submit"
              className={styles.submit}
              disabled={busy}
              aria-busy={busy}
            >
              {busy && <Spinner size="sm" />}
              {busy
                ? t("support.submitting", "Sending…")
                : t("support.submit_btn", "Submit Ticket")}
            </button>
          </div>
        </div>
        {problem && (
          <p role="alert" className={styles.error}>
            {problems[problem]}
          </p>
        )}
      </form>
    </section>
  );
}
