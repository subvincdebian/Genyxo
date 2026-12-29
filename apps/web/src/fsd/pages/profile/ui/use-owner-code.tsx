"use client";
import { useState } from "react";
import { AccountError } from "../model/account";
import { send } from "../model/account-data";
import { TextDialog, useFeedback } from "./AccountFeedback";
import { useAccountText } from "./account-ui";

type Proof = { confirmed: boolean };

export function useOwnerCode() {
  const { text } = useAccountText();
  const { report } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState<(() => void) | null>(null);
  const prove = (body: object) =>
    send<Proof>("profile/data/proof", "POST", body);
  async function ask(run: () => void) {
    setBusy(true);
    try {
      const { confirmed } = await prove({});
      if (confirmed) run();
      else setNext(() => run);
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }
  async function confirm(code: string, run: () => void) {
    const refusal = text(
      "owner_code_refused",
      "This code is wrong or has expired.",
    );
    try {
      if (!(await prove({ code })).confirmed) return refusal;
    } catch (error) {
      return error instanceof AccountError && error.status !== 400
        ? error.message
        : refusal;
    }
    run();
    return null;
  }
  return {
    busy,
    ask: (run: () => void) => void ask(run),
    dialog: next && (
      <TextDialog
        title={text("owner_code_title", "Confirm it is you")}
        label={text("owner_code", "Enter the 6-digit code from your email")}
        maxLength={7}
        action={text("confirm", "Confirm")}
        check={(value) =>
          /^\d{3}\s?\d{3}$/.test(value)
            ? null
            : text("owner_code_wrong", "The code has 6 digits.")
        }
        onSave={(code) => confirm(code, next)}
        onClose={() => setNext(null)}
      />
    ),
  };
}
