"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { runJavaScript, runPython, type RunLanguage, type RunResult } from "@/features/conversation/model/code-runner";
import { useLanguage } from "@/shared/i18n";
import styles from "./CodeOutput.module.css";

export type CodeRunState = { running: boolean; result: RunResult | null; run: () => void; stop: () => void; close: () => void };

export function useCodeRun(code: string, language: RunLanguage | null): CodeRunState {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const run = useCallback(() => {
    if (active.current || !language || language === "html") return;
    const controller = new AbortController();
    active.current = controller;
    setRunning(true);
    setResult(null);
    const work =
      language === "javascript"
        ? runJavaScript(code, controller.signal)
        : runPython(code, { apiBase: "/api", token: localStorage.getItem("authToken") ?? "", signal: controller.signal });
    void work
      .catch(
        (error: unknown): RunResult => ({
          ok: controller.signal.aborted,
          lines: [controller.signal.aborted ? { stream: "info", text: "Stopped." } : { stream: "err", text: error instanceof Error ? error.message : String(error) }],
          seconds: 0,
          images: [],
        }),
      )
      .then((done) => {
        if (active.current !== controller) return;
        active.current = null;
        setRunning(false);
        setResult(done);
      });
  }, [code, language]);
  const stop = useCallback(() => active.current?.abort(), []);
  const close = useCallback(() => setResult(null), []);
  return { running, result, run, stop, close };
}

export function CodeOutput({ state }: { state: CodeRunState }) {
  const { t } = useLanguage();
  const { running, result, run, close } = state;
  if (!running && !result) return null;
  const spent = result?.seconds ?? 0;
  return (
    <section className={styles.output} data-state={running ? "running" : result?.ok ? "ok" : "error"} aria-label={t("chat.code.output", "Output")}>
      <header>
        <span className={styles.status} role="status">
          {running ? t("chat.code.running", "Running…") : result?.ok ? t("chat.code.finished", "Finished") : t("chat.code.failed", "Finished with errors")}
        </span>
        {spent > 0 && <small>{spent < 1 ? `${Math.round(spent * 1000)} ms` : `${spent.toFixed(2)} s`}</small>}
        {!running && (
          <>
            <button type="button" onClick={run}>
              {t("chat.code.again", "Run again")}
            </button>
            <button type="button" onClick={close}>
              {t("chat.code.close", "Close output")}
            </button>
          </>
        )}
      </header>
      {result && (
        <>
          <pre tabIndex={0}>
            {result.lines.length ? (
              result.lines.map((line, index) => (
                <span key={index} data-stream={line.stream}>
                  {line.text}
                </span>
              ))
            ) : result.images.length ? null : (
              <span data-stream="info">{t("chat.code.silent", "The code printed nothing.")}</span>
            )}
          </pre>
          {result.images.map((image) => (
            <img key={image.name} src={image.src} alt={image.name} />
          ))}
        </>
      )}
    </section>
  );
}
