"use client";
import { useState } from "react";
import { useWords } from "../model/words";
import { Button } from "./Button";
import styles from "./staff.module.css";

export function RecoveryCodes({
  codes,
  onDone,
}: {
  codes: string[];
  onDone: () => void;
}) {
  const w = useWords();
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.stack}>
      <p>{w("recovery_text")}</p>
      <ul className={styles.codes}>
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className={styles.codeActions}>
        <Button tone="main" onClick={onDone}>
          {w("recovery_saved")}
        </Button>
        <Button
          onClick={() =>
            void navigator.clipboard
              .writeText(codes.join("\n"))
              .then(() => setCopied(true), () => setCopied(false))
          }
        >
          {w(copied ? "copied" : "copy")}
        </Button>
      </div>
    </div>
  );
}
