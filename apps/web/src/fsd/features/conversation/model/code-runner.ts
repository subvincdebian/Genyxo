// Runs a code block from an answer. JavaScript runs in the browser inside a
// sandboxed frame with an opaque origin (no access to the app, its cookies or
// storage) and is stopped after a few seconds; Python runs on the server in
// the isolated sandbox without network.

import { PREVIEW_FRAME, fillPreview } from "@/shared/lib/preview-frame";

export type RunLanguage = "python" | "javascript" | "html";
export type RunLine = { stream: "out" | "err" | "info"; text: string };
export type RunResult = { ok: boolean; lines: RunLine[]; seconds: number; images: { src: string; name: string }[] };

const RUNNABLE: Record<string, RunLanguage> = { python: "python", py: "python", python3: "python", javascript: "javascript", js: "javascript", node: "javascript", html: "html" };
export const runLanguageOf = (language: string): RunLanguage | null => RUNNABLE[language.toLowerCase()] || null;

const MAX_LINES = 2000;
const JS_TIMEOUT_MS = 8000;

// In a worker (its own thread, so an endless loop never freezes the chat):
// console and errors become lines of text, then the code runs.
const WORKER_SCRIPT = `
const send = (message) => postMessage(message);
const seen = new WeakSet();
const show = (value, depth = 0) => {
  if (typeof value === "string") return depth ? JSON.stringify(value) : value;
  if (value instanceof Error) return value.stack || String(value);
  if (typeof value === "function") return "[Function " + (value.name || "anonymous") + "]";
  if (typeof value === "bigint") return value + "n";
  if (typeof value === "symbol" || value === undefined || value === null || typeof value !== "object") return String(value);
  if (seen.has(value)) return "[Circular]";
  if (depth > 3) return Array.isArray(value) ? "[Array]" : "[Object]";
  seen.add(value);
  try {
    if (Array.isArray(value)) return "[" + value.slice(0, 100).map((item) => show(item, depth + 1)).join(", ") + (value.length > 100 ? ", …" : "") + "]";
    if (value instanceof Map) return "Map(" + value.size + ") {" + [...value].slice(0, 50).map(([k, v]) => show(k, depth + 1) + " => " + show(v, depth + 1)).join(", ") + "}";
    if (value instanceof Set) return "Set(" + value.size + ") {" + [...value].slice(0, 50).map((item) => show(item, depth + 1)).join(", ") + "}";
    if (value instanceof Date) return value.toISOString();
    const entries = Object.entries(value).slice(0, 50).map(([key, item]) => key + ": " + show(item, depth + 1));
    const name = value.constructor && value.constructor !== Object ? value.constructor.name + " " : "";
    return name + "{ " + entries.join(", ") + " }";
  } finally { seen.delete(value); }
};
const format = (args) => args.map((arg) => show(arg)).join(" ");
for (const [method, stream] of [["log", "out"], ["info", "out"], ["debug", "out"], ["table", "out"], ["dir", "out"], ["warn", "err"], ["error", "err"]])
  console[method] = (...args) => send({ type: "line", stream, text: format(args) });
self.addEventListener("unhandledrejection", (event) => send({ type: "line", stream: "err", text: "Uncaught (in promise) " + show(event.reason) }));
// The code is part of this script, not evaluated from a string, so the
// page's Content Security Policy needs no 'unsafe-eval'. A syntax error
// reaches the frame as the worker's error event.
(async () => {
__CODE__
})().then(
  () => send({ type: "settled", ok: true }),
  (error) => { send({ type: "line", stream: "err", text: "Uncaught " + show(error) }); send({ type: "settled", ok: false }); },
);
`;

// The frame only starts the worker and passes its messages to the page.
const FRAME_SCRIPT = `
const id = __ID__;
const relay = (message) => parent.postMessage({ gx: id, ...message }, "*");
try {
  const worker = new Worker(URL.createObjectURL(new Blob([__WORKER__], { type: "text/javascript" })));
  worker.onmessage = (event) => relay(event.data);
  worker.onerror = (event) => { event.preventDefault(); relay({ type: "line", stream: "err", text: event.message || "Error" }); relay({ type: "settled", ok: false }); };
} catch (error) {
  relay({ type: "line", stream: "err", text: String(error) });
  relay({ type: "settled", ok: false });
}
`;

/** A JSON string literal that is safe inside a <script> element. */
const scriptLiteral = (value: string) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

export function runJavaScript(code: string, signal?: AbortSignal): Promise<RunResult> {
  return new Promise((resolve) => {
    const id = Math.floor(Math.random() * 2 ** 31);
    const started = performance.now();
    const lines: RunLine[] = [];
    let ok = true;
    let settleTimer = 0;
    const frame = document.createElement("iframe");
    // Scripts only: no same-origin, forms, popups, top navigation or modals.
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none";
    const page = `<!doctype html><meta charset="utf-8"><script>${FRAME_SCRIPT.replace("__ID__", String(id)).replace("__WORKER__", () => scriptLiteral(WORKER_SCRIPT.replace("__CODE__", () => code)))}</script>`;
    frame.src = PREVIEW_FRAME;
    frame.addEventListener("load", () => fillPreview(frame, page), { once: true });
    const finish = (note?: string) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timeout);
      clearTimeout(settleTimer);
      signal?.removeEventListener("abort", onAbort);
      frame.remove();
      if (note) lines.push({ stream: "info", text: note });
      resolve({ ok, lines: lines.slice(0, MAX_LINES), seconds: (performance.now() - started) / 1000, images: [] });
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.data?.gx !== id) return;
      if (event.data.type === "line" && lines.length < MAX_LINES) {
        lines.push({ stream: event.data.stream === "err" ? "err" : "out", text: String(event.data.text) });
        if (event.data.stream === "err") ok = false;
      }
      // Timers started by the code get a moment to print after it returns.
      if (event.data.type === "settled") {
        if (event.data.ok === false) ok = false;
        settleTimer = window.setTimeout(() => finish(), 400);
      }
    };
    const onAbort = () => finish("Stopped.");
    const timeout = window.setTimeout(() => {
      ok = false;
      finish(`Stopped after ${JS_TIMEOUT_MS / 1000} s.`);
    }, JS_TIMEOUT_MS);
    window.addEventListener("message", onMessage);
    signal?.addEventListener("abort", onAbort, { once: true });
    document.body.append(frame);
  });
}

export async function runPython(code: string, options: { apiBase: string; token: string; signal?: AbortSignal }): Promise<RunResult> {
  const started = performance.now();
  const response = await fetch(`${options.apiBase}/chat/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${options.token}` },
    body: JSON.stringify({ language: "python", code }),
    signal: options.signal,
  });
  const body = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    stdout?: string;
    stderr?: string;
    error?: string | null;
    seconds?: number;
    message?: string | string[];
    files?: { name: string; mime: string; data: string }[];
  };
  if (!response.ok) {
    const message = Array.isArray(body.message) ? body.message.join(" ") : body.message;
    const text = response.status === 429 ? "Too many runs in a minute. Wait a moment and run it again." : message || `The sandbox answered ${response.status}.`;
    return { ok: false, lines: [{ stream: "err", text }], seconds: (performance.now() - started) / 1000, images: [] };
  }
  const lines: RunLine[] = [];
  const push = (stream: RunLine["stream"], text?: string | null) => {
    if (!text) return;
    for (const line of text.replace(/\n$/, "").split("\n")) if (lines.length < MAX_LINES) lines.push({ stream, text: line });
  };
  push("out", body.stdout);
  push("err", body.stderr);
  if (body.error && !body.stderr?.includes(body.error)) push("err", body.error);
  return {
    ok: Boolean(body.ok),
    lines,
    seconds: Number(body.seconds) || (performance.now() - started) / 1000,
    images: (body.files || []).map((file) => ({ name: file.name, src: `data:${file.mime};base64,${file.data}` })),
  };
}
