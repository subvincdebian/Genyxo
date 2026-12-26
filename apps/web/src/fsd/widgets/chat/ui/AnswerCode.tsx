"use client";
import { memo, useEffect, useMemo, useState } from "react";
import type { ThemedToken } from "shiki";
import { useLanguage } from "@/shared/i18n";
import { usePlatformStore } from "@/shared/model/platform-store";
import { highlight } from "../lib/highlight";
import styles from "./AnswerContent.module.css";

const PREVIEWABLE = new Set(["html", "svg", "jsx", "tsx"]);
const PLAIN = new Set(["", "text", "txt", "plain", "plaintext", "output", "log", "logs"]);
const TERMINAL = new Set(["bash", "sh", "shell", "zsh", "console", "shellsession", "powershell", "ps1", "cmd", "bat"]);
const NAMES: Readonly<Record<string, string>> = {
  bash: "Bash", sh: "Shell", shell: "Shell", powershell: "PowerShell", ps1: "PowerShell", js: "JavaScript", javascript: "JavaScript",
  ts: "TypeScript", typescript: "TypeScript", tsx: "TSX", jsx: "JSX", py: "Python", python: "Python", json: "JSON", html: "HTML",
  css: "CSS", scss: "SCSS", sql: "SQL", yaml: "YAML", yml: "YAML", go: "Go", rust: "Rust", rs: "Rust", java: "Java", kotlin: "Kotlin",
  swift: "Swift", php: "PHP", ruby: "Ruby", rb: "Ruby", c: "C", cpp: "C++", "c++": "C++", csharp: "C#", cs: "C#", diff: "Diff",
  xml: "XML", toml: "TOML", markdown: "Markdown", md: "Markdown", dockerfile: "Dockerfile", graphql: "GraphQL", latex: "LaTeX",
};
const EXTENSIONS: Readonly<Record<string, string>> = {
  javascript: "js", typescript: "ts", python: "py", markdown: "md", rust: "rs", ruby: "rb", kotlin: "kt", csharp: "cs", "c#": "cs",
  "c++": "cpp", bash: "sh", shell: "sh", powershell: "ps1", yaml: "yml", latex: "tex", mermaid: "mmd",
};
const LONG = 32;
const PROMPT = /^\s*(?:\$|PS(?: [^>\n]*)?>|❯)\s+/;

const ICONS = {
  copy: "M7.5 7.5h8v8h-8z M12.5 7.5V4.5h-8v8h3",
  check: "M4.5 10.5l3.5 3.5 7.5-8",
  download: "M10 3.5v9 M6 9l4 4 4-4 M4 16.5h12",
  wrap: "M3.5 5h13 M3.5 10h10.5a2.5 2.5 0 0 1 0 5H10 M12 13l-2 2 2 2 M3.5 15h3",
  open: "M4 4.5h12v11H4z M11.5 4.5v11",
  down: "M6 8l4 4 4-4",
};
export const AnswerIcon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
    <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** What a terminal block copies: its commands, without the prompt and their output. */
function copyable(code: string, language: string) {
  const lines = code.split("\n");
  if (!TERMINAL.has(language) || !lines.some((line) => PROMPT.test(line))) return code;
  return lines
    .filter((line, index) => PROMPT.test(line) || (index > 0 && /[\\`]$/.test(lines[index - 1])))
    .map((line) => line.replace(PROMPT, ""))
    .join("\n");
}

function tidy(code: string, language: string) {
  if (language !== "json" || code.length < 60 || code.trim().includes("\n")) return code;
  try {
    return JSON.stringify(JSON.parse(code), null, 2);
  } catch {
    return code;
  }
}

const diffKind = (line: string) =>
  /^(?:\+\+\+|---|diff |index )/.test(line) ? "meta" : line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : undefined;

const CodeLine = memo(function CodeLine({ tokens, source, diff }: { tokens: ThemedToken[] | undefined; source: string; diff: boolean }) {
  return (
    <span className={styles.line} data-kind={diff ? diffKind(source) : undefined}>
      {!diff && tokens ? tokens.map((token, index) => <span key={index} className={styles.token} style={token.htmlStyle}>{token.content}</span>) : source}
      {"\n"}
    </span>
  );
});

/** A code block: highlighting for both themes, copy, save, line wrapping, numbers and folding of long code. */
export const AnswerCode = memo(function AnswerCode({ language: raw, code: written, name = "", writing = false }: { language: string; code: string; name?: string; writing?: boolean }) {
  const { t } = useLanguage();
  const language = raw.toLowerCase();
  const code = useMemo(() => (writing ? written : tidy(written, language)).replace(/\n+$/, ""), [language, writing, written]);
  const plain = PLAIN.has(language);
  const [painted, setPainted] = useState<{ code: string; tokens: ThemedToken[][] } | null>(null);
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(plain);
  const [open, setOpen] = useState(false);
  const openCanvasArtifact = usePlatformStore((state) => state.openCanvasArtifact);

  useEffect(() => {
    if (plain || language === "diff" || code.length > 40_000) return;
    let live = true;
    highlight(code, language).then(
      (tokens) => live && tokens && setPainted({ code, tokens }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [code, language, plain]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const lines = code.split("\n");
  const known = painted && code.startsWith(painted.code.slice(0, painted.code.lastIndexOf("\n") + 1)) ? painted : null;
  const colored = known ? (known.code === code ? lines.length : known.tokens.length - 1) : 0;
  const long = lines.length > LONG;
  const label = name || (plain ? t("chat.code.text", "Text") : NAMES[language] ?? raw);
  const save = () => {
    const extension = plain ? "txt" : (EXTENSIONS[language] ?? (/^\w{1,6}$/.test(language) ? language : "txt"));
    const url = URL.createObjectURL(new Blob([code], { type: "text/plain;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: name.split("/").at(-1) || `genyxo.${extension}` }).click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copy = () =>
    void navigator.clipboard.writeText(copyable(code, language)).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  const wrapLabel = t("chat.code.wrap", "Wrap lines");
  const saveLabel = t("chat.code.save", "Save as a file");
  const previewLabel = t("chat.code.preview", "Preview");
  const copyLabel = copied ? t("chat.code.copied", "Copied") : t("chat.code.copy", "Copy code");

  return (
    <figure className={styles.code} data-folded={(long && !open) || undefined} data-writing={writing || undefined}>
      <figcaption>
        <span>{label}</span>
        {PREVIEWABLE.has(language) && !writing && (
          <button
            type="button"
            className={styles.tool}
            aria-label={previewLabel}
            title={previewLabel}
            onClick={() => openCanvasArtifact({ id: `artifact-${Date.now()}`, title: name || label, language, code })}
          >
            <AnswerIcon name="open" />
          </button>
        )}
        <button type="button" className={styles.tool} aria-pressed={wrap} aria-label={wrapLabel} title={wrapLabel} onClick={() => setWrap(!wrap)}>
          <AnswerIcon name="wrap" />
        </button>
        <button type="button" className={styles.tool} aria-label={saveLabel} title={saveLabel} onClick={save}>
          <AnswerIcon name="download" />
        </button>
        <button type="button" className={styles.tool} aria-label={copyLabel} title={copyLabel} data-copied={copied || undefined} onClick={copy}>
          <AnswerIcon name={copied ? "check" : "copy"} />
        </button>
      </figcaption>
      <pre tabIndex={0} data-wrap={wrap || undefined} data-numbers={(!plain && language !== "diff" && !TERMINAL.has(language) && lines.length > 2) || undefined}>
        <code>
          {lines.map((line, index) => (
            <CodeLine key={index} source={line} tokens={index < colored ? known?.tokens[index] : undefined} diff={language === "diff"} />
          ))}
        </code>
      </pre>
      {long && !writing && (
        <button type="button" className={styles.more} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t("chat.code.less", "Show less") : t("chat.code.more", "Show all {count} lines").replace("{count}", String(lines.length))}
          <AnswerIcon name="down" />
        </button>
      )}
    </figure>
  );
});
