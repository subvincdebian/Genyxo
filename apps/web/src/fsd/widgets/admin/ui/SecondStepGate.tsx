"use client";
import { useState } from "react";
import {
  Button,
  CodeForm,
  explain,
  RecoveryCodes,
  staffApi,
  useStaff,
  useWords,
  type StaffSession,
} from "@/features/admin";
import styles from "./portal.module.css";

function Setup() {
  const w = useWords();
  const { refresh } = useStaff();
  const [key, setKey] = useState<{ key: string; link: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function begin() {
    setBusy(true);
    setError("");
    try {
      setKey(await staffApi("second-step/setup", { method: "POST", body: {} }));
    } catch (cause) {
      setError(explain(cause, w));
    }
    setBusy(false);
  }

  if (codes)
    return (
      <>
        <h1>{w("recovery_title")}</h1>
        <RecoveryCodes codes={codes} onDone={() => void refresh()} />
      </>
    );
  if (!key)
    return (
      <>
        <h1>{w("setup_title")}</h1>
        <p>{w("setup_text")}</p>
        {error && <p role="alert">{error}</p>}
        <div>
          <Button tone="main" busy={busy} onClick={() => void begin()}>
            {w("setup_begin")}
          </Button>
        </div>
      </>
    );
  return (
    <>
      <h1>{w("setup_title")}</h1>
      <ol className={styles.steps}>
        <li>
          <p>{w("setup_key")}</p>
          <code className={styles.key}>{key.key}</code>
          <a href={key.link}>{w("setup_link")}</a>
        </li>
        <li>
          <p>{w("setup_code")}</p>
          <CodeForm
            submit={w("setup_confirm")}
            recovery={false}
            send={async (code) => {
              const { recoveryCodes } = await staffApi<{
                recoveryCodes: string[];
              }>("second-step/confirm", { method: "POST", body: { code } });
              setCodes(recoveryCodes);
            }}
          />
        </li>
      </ol>
    </>
  );
}

export function SecondStepGate() {
  const w = useWords();
  const { session, refresh } = useStaff();
  return (
    <section className={styles.gate}>
      {session.step === "setup" ? (
        <Setup />
      ) : (
        <>
          <h1>{w("enter_title")}</h1>
          <p>{w("enter_text")}</p>
          <CodeForm
            submit={w("continue")}
            send={async (code) =>
              refresh(
                await staffApi<StaffSession>("second-step/enter", {
                  method: "POST",
                  body: { code },
                }),
              )
            }
          />
        </>
      )}
    </section>
  );
}
