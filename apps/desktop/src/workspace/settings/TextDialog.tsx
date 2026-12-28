import { useState } from "react";
import { usePreferences } from "../preferences-context";
import { Button, Dialog } from "../ui";

export function TextDialog({
  title,
  label,
  value: first = "",
  maxLength = 60,
  rows,
  placeholder,
  action,
  optional = false,
  check,
  onSave,
  onClose,
}: {
  title: string;
  label: string;
  value?: string;
  maxLength?: number;
  rows?: number;
  placeholder?: string;
  action?: string;
  optional?: boolean;
  check?: (value: string) => string | null;
  onSave: (value: string) => void | Promise<string | null>;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [value, setValue] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shared = {
    className: "gx-input",
    "data-autofocus": true,
    "aria-label": label,
    "aria-invalid": problem !== null || undefined,
    maxLength,
    placeholder,
    value,
    onChange: (event: { target: { value: string } }) => {
      setValue(event.target.value);
      setProblem(null);
    },
  };
  return (
    <Dialog title={title} className="is-small" onClose={onClose}>
      {(close) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const next = value.trim();
            const wrong = check?.(next) ?? null;
            setProblem(wrong);
            if (wrong) return;
            const answer = onSave(next);
            if (!answer) return close();
            setBusy(true);
            void answer.then((refusal) => {
              setBusy(false);
              if (refusal === null) close();
              else setProblem(refusal);
            });
          }}
        >
          {rows ? <textarea rows={rows} {...shared} /> : <input {...shared} />}
          {problem && (
            <p className="gx-field-error" role="alert">
              {problem}
            </p>
          )}
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button
              tone="primary"
              type="submit"
              busy={busy}
              disabled={!optional && !value.trim()}
            >
              {action ?? t("Save", "Сохранить")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}
