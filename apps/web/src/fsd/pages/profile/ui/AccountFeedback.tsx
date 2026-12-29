"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { WorkspaceDialog, WorkspaceIcon } from "@/shared/ui/workspace";
import { Action, useAccountText } from "./account-ui";
import styles from "./ProfilePage.module.css";
import extra from "./RecordList.module.css";

type Undo = Readonly<{ label: string; run: () => void }>;
type Question = Readonly<{
  title: string;
  body: string;
  action: string;
  onConfirm: () => void;
}>;
type Feedback = Readonly<{
  notify: (message: string, action?: Undo) => void;
  report: (error: unknown) => void;
  confirm: (question: Question) => void;
}>;

const Context = createContext<Feedback | null>(null);

export function useFeedback() {
  const value = useContext(Context);
  if (!value) throw new Error("AccountFeedback is missing");
  return value;
}

export function AccountFeedback({ children }: { children: ReactNode }) {
  const { text } = useAccountText();
  const [toast, setToast] = useState<{
    id: number;
    message: string;
    action?: Undo;
    failed?: boolean;
  } | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const notify = useCallback(
    (message: string, action?: Undo) =>
      setToast({ id: Date.now(), message, action }),
    [],
  );
  const fallback = text(
    "save_error",
    "Your changes couldn’t be saved. Try again.",
  );
  const report = useCallback(
    (error: unknown) =>
      setToast({
        id: Date.now(),
        message:
          error instanceof Error && error.message ? error.message : fallback,
        failed: true,
      }),
    [fallback],
  );
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(
      () => setToast(null),
      toast.action || toast.failed ? 9000 : 4000,
    );
    return () => clearTimeout(timer);
  }, [toast]);
  const value = useMemo(
    () => ({ notify, report, confirm: setQuestion }),
    [notify, report],
  );
  return (
    <Context.Provider value={value}>
      {children}
      {toast && (
        <div
          key={toast.id}
          role={toast.failed ? "alert" : "status"}
          className={styles.toast}
        >
          <WorkspaceIcon name={toast.failed ? "info" : "check"} size={18} />
          {toast.message}
          {toast.action && (
            <span className={extra.undo}>
              <Action
                onClick={() => {
                  toast.action?.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </Action>
            </span>
          )}
          <button
            type="button"
            aria-label={text("dismiss", "Dismiss")}
            onClick={() => setToast(null)}
          >
            <WorkspaceIcon name="close" size={16} />
          </button>
        </div>
      )}
      {question && (
        <WorkspaceDialog
          title={question.title}
          className={styles.dialog}
          onClose={() => setQuestion(null)}
        >
          <p className={styles.dialogDescription}>{question.body}</p>
          <div className={styles.formFooter}>
            <Action onClick={() => setQuestion(null)}>
              {text("cancel", "Cancel")}
            </Action>
            <Action
              danger
              onClick={() => {
                setQuestion(null);
                question.onConfirm();
              }}
            >
              {question.action}
            </Action>
          </div>
        </WorkspaceDialog>
      )}
    </Context.Provider>
  );
}

export function TextDialog({
  title,
  label,
  value = "",
  rows,
  maxLength = 300,
  placeholder,
  action,
  check,
  onSave,
  onClose,
}: {
  title: string;
  label: string;
  value?: string;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  action?: string;
  check?: (value: string) => string | null;
  onSave: (value: string) => void | Promise<string | null>;
  onClose: () => void;
}) {
  const { text } = useAccountText();
  const [draft, setDraft] = useState(value);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const shared = {
    value: draft,
    maxLength,
    placeholder,
    autoFocus: true,
    "aria-invalid": problem ? true : undefined,
    onChange: (event: { target: { value: string } }) => {
      setDraft(event.target.value);
      setProblem("");
    },
  };
  return (
    <WorkspaceDialog title={title} className={styles.dialog} onClose={onClose}>
      <form
        className={styles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const ready = draft.trim();
          const wrong = check
            ? check(ready)
            : ready
              ? null
              : text("field_required", "Fill in this field.");
          if (wrong) {
            setProblem(wrong);
            return;
          }
          const answer = onSave(ready);
          if (!answer) return onClose();
          setBusy(true);
          void answer.then((refusal) => {
            setBusy(false);
            if (refusal === null) onClose();
            else setProblem(refusal);
          });
        }}
      >
        <label className={`${styles.field} ${extra.field}`}>
          {label}
          {rows ? <textarea rows={rows} {...shared} /> : <input {...shared} />}
        </label>
        {problem && (
          <p role="alert" className={styles.error}>
            {problem}
          </p>
        )}
        <div className={styles.formFooter}>
          <Action onClick={onClose}>{text("cancel", "Cancel")}</Action>
          <Action primary type="submit" disabled={busy}>
            {action ?? text("save", "Save")}
          </Action>
        </div>
      </form>
    </WorkspaceDialog>
  );
}
