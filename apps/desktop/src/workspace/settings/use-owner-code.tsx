import { useState } from "react";
import { api } from "../api";
import { readFailure } from "../contracts";
import { usePreferences } from "../preferences-context";
import { useFeedback } from "../ui";
import { TextDialog } from "./TextDialog";

export function useOwnerCode() {
  const { t, explain } = usePreferences();
  const { report } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState<(() => void) | null>(null);
  async function ask(run: () => void) {
    setBusy(true);
    try {
      if (await api.proveOwner()) run();
      else setNext(() => run);
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }
  async function confirm(code: string, run: () => void) {
    const refusal = t(
      "This code is wrong or has expired.",
      "Код неверный или уже не действует.",
    );
    try {
      if (!(await api.proveOwner(code))) return refusal;
    } catch (error) {
      return readFailure(error).code === "invalid" ? refusal : explain(error);
    }
    run();
    return null;
  }
  const label = t(
    "Enter the 6-digit code from your email",
    "Введите код из 6 цифр из письма",
  );
  return {
    busy,
    ask: (run: () => void) => void ask(run),
    dialog: next && (
      <TextDialog
        title={t("Confirm it is you", "Подтвердите, что это вы")}
        label={label}
        placeholder={label}
        maxLength={7}
        action={t("Confirm", "Подтвердить")}
        check={(value) =>
          /^\d{3}\s?\d{3}$/.test(value)
            ? null
            : t("The code has 6 digits.", "В коде 6 цифр.")
        }
        onSave={(code) => confirm(code, next)}
        onClose={() => setNext(null)}
      />
    ),
  };
}
