"use client";
import { useId, useState, type FormEvent } from "react";
import { explain, useWords } from "../model/words";
import { Button } from "./Button";
import styles from "./staff.module.css";

export function CodeForm({
  submit,
  send,
  recovery = true,
}: {
  submit: string;
  send: (code: string) => Promise<void>;
  recovery?: boolean;
}) {
  const w = useWords();
  const id = useId();
  const [code, setCode] = useState("");
  const [byRecovery, setByRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = byRecovery
    ? code.replace(/[^a-z0-9]/gi, "").length === 16
    : /^\d{6}$/.test(code);

  async function enter(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      await send(code.trim());
    } catch (cause) {
      setError(explain(cause, w));
      setCode("");
      setBusy(false);
    }
  }

  return (
    <form className={styles.codeForm} onSubmit={(event) => void enter(event)}>
      <label htmlFor={id}>{w(byRecovery ? "code_recovery" : "code_label")}</label>
      <input
        id={id}
        key={String(byRecovery)}
        autoFocus
        value={code}
        autoComplete="one-time-code"
        inputMode={byRecovery ? "text" : "numeric"}
        maxLength={byRecovery ? 24 : 6}
        spellCheck={false}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        data-recovery={byRecovery || undefined}
        onChange={(event) => {
          setError("");
          setCode(
            byRecovery
              ? event.target.value.toUpperCase()
              : event.target.value.replace(/\D/g, ""),
          );
        }}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.codeActions}>
        <Button type="submit" tone="main" busy={busy} disabled={!ready}>
          {submit}
        </Button>
        {recovery && (
          <Button
            tone="quiet"
            onClick={() => {
              setByRecovery(!byRecovery);
              setCode("");
              setError("");
            }}
          >
            {w(byRecovery ? "code_use_app" : "code_use_recovery")}
          </Button>
        )}
      </div>
    </form>
  );
}
