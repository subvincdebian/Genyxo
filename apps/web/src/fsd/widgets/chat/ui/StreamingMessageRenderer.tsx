"use client";

import { memo, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { codeToTokens, type ThemedToken } from "shiki";
import { Check, Copy, PanelRightOpen } from "lucide-react";
import { Button } from "@genyxo/ui";
import { usePlatformStore } from "@/shared/model/platform-store";

const PREVIEWABLE_LANGS = new Set(["html", "svg", "jsx", "tsx", "mermaid"]);

interface ShikiCodeBlockProps {
  language: string;
  code: string;
}

const ShikiCodeBlock = memo(function ShikiCodeBlock({
  language,
  code,
}: ShikiCodeBlockProps) {
  const [tokens, setTokens] = useState<ThemedToken[][] | null>(null);
  const [copied, setCopied] = useState(false);
  const openCanvasArtifact = usePlatformStore((s) => s.openCanvasArtifact);

  useEffect(() => {
    let cancelled = false;
    const lang = language.toLowerCase() || "text";
    codeToTokens(code, {
      lang: lang as Parameters<typeof codeToTokens>[1]["lang"],
      theme: "github-dark-default",
    })
      .then((result) => {
        if (!cancelled) setTokens(result.tokens);
      })
      .catch(() => {
        if (!cancelled) setTokens(null);
      });
    return () => {
      cancelled = true;
    };
  }, [code, language]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const canPreview = PREVIEWABLE_LANGS.has(language.toLowerCase());

  return (
    <div className="gx:my-3 gx:overflow-hidden gx:rounded-[var(--radius-gx-sm)] gx:border gx:border-gx-border gx:bg-gx-ink/90">
      <div className="gx:flex gx:items-center gx:justify-between gx:border-b gx:border-gx-border gx:bg-gx-surface/80 gx:px-3 gx:py-1.5 gx:text-xs gx:text-gx-text-2">
        <span className="gx:font-mono gx:uppercase gx:tracking-wider">
          {language || "text"}
        </span>
        <div className="gx:flex gx:items-center gx:gap-1.5">
          {canPreview ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                openCanvasArtifact({
                  id: `artifact-${Date.now()}`,
                  title: `${language.toUpperCase()} Artifact`,
                  language,
                  code,
                })
              }
              aria-label="Open in Artifacts sandbox"
            >
              <PanelRightOpen className="gx:h-3.5 gx:w-3.5" aria-hidden="true" />
              <span>Preview</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleCopy}
            aria-label={copied ? "Copied code" : "Copy code"}
          >
            {copied ? (
              <Check className="gx:h-3.5 gx:w-3.5 gx:text-gx-mint" aria-hidden="true" />
            ) : (
              <Copy className="gx:h-3.5 gx:w-3.5" aria-hidden="true" />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </Button>
        </div>
      </div>
      <pre className="gx:overflow-x-auto gx:p-3.5 gx:font-mono gx:text-[13px] gx:leading-relaxed">
        <code>
          {tokens
            ? tokens.map((line, lineIdx) => (
                <span key={lineIdx} className="gx:block">
                  {line.length === 0 ? "\n" : null}
                  {line.map((token, tokenIdx) => (
                    <span
                      key={tokenIdx}
                      style={{ color: token.color }}
                    >
                      {token.content}
                    </span>
                  ))}
                </span>
              ))
            : code}
        </code>
      </pre>
    </div>
  );
});

export interface StreamingMessageRendererProps {
  content: string;
  thinking?: string;
  isStreaming?: boolean;
}

export const StreamingMessageRenderer = memo(function StreamingMessageRenderer({
  content,
  thinking,
  isStreaming = false,
}: StreamingMessageRendererProps) {
  const remarkPlugins = useMemo(() => [remarkGfm, remarkMath], []);
  const rehypePlugins = useMemo(() => [rehypeKatex], []);

  return (
    <div className="gx:space-y-2 gx:text-[15px] gx:leading-7 gx:text-gx-text">
      {thinking ? (
        <details className="gx:rounded-[var(--radius-gx-sm)] gx:border gx:border-gx-border gx:bg-gx-surface/60 gx:px-3.5 gx:py-2 gx:text-xs gx:text-gx-text-2">
          <summary className="gx:cursor-pointer gx:select-none gx:font-medium gx:text-gx-text-2">
            {isStreaming ? "Thinking…" : "Thought process"}
          </summary>
          <p className="gx:mt-2 gx:whitespace-pre-wrap gx:leading-relaxed">{thinking}</p>
        </details>
      ) : null}

      <div className="gx:prose gx:prose-invert gx:max-w-none gx:break-words">
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          rehypePlugins={rehypePlugins}
          components={{
            code({ className, children, ...props }) {
              const match = /language-([\w-]+)/.exec(className || "");
              const raw = String(children).replace(/\n$/, "");
              if (match) {
                return <ShikiCodeBlock language={match[1]} code={raw} />;
              }
              return (
                <code
                  className="gx:rounded gx:bg-gx-elevated gx:px-1.5 gx:py-0.5 gx:font-mono gx:text-[0.875em] gx:text-gx-mint"
                  {...props}
                >
                  {children}
                </code>
              );
            },
            a({ href, children, ...props }) {
              const safeHref =
                href && /^(https?:|mailto:|\/)/i.test(href) ? href : undefined;
              return (
                <a
                  href={safeHref}
                  target={safeHref?.startsWith("http") ? "_blank" : undefined}
                  rel={safeHref?.startsWith("http") ? "noopener noreferrer" : undefined}
                  className="gx:text-gx-teal gx:underline gx:underline-offset-2 gx:hover:text-gx-mint"
                  {...props}
                >
                  {children}
                </a>
              );
            },
          }}
        >
          {content}
        </ReactMarkdown>
        {isStreaming ? (
          <span
            aria-hidden="true"
            className="gx:ml-1 gx:inline-block gx:h-4 gx:w-2 gx:animate-pulse gx:rounded-xs gx:bg-gx-teal gx:align-middle"
          />
        ) : null}
      </div>
    </div>
  );
});
