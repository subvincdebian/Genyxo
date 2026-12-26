import { useState } from "react";
import { usePreferences } from "./preferences-context";
import { Button, Dialog } from "./ui";

export function NameDialog({
  title,
  value,
  onSave,
  onClose,
}: {
  title: string;
  value: string;
  onSave: (value: string) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [name, setName] = useState(value);
  const ready = name.trim().length > 0;
  return (
    <Dialog title={title} className="is-small" onClose={onClose}>
      {(close) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            if (name.trim() !== value) onSave(name.trim());
            close();
          }}
        >
          <input
            className="gx-input"
            data-autofocus
            value={name}
            maxLength={100}
            aria-label={t("Name", "Название")}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.target.value)}
          />
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button tone="primary" type="submit" disabled={!ready}>
              {t("Save", "Сохранить")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}
