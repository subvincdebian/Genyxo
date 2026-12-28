"use client";

import { useMemo, useState } from "react";
import { Check, Copy, Download, X } from "lucide-react";
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from "@genyxo/ui";
import { PreviewFrame } from "@/shared/ui/PreviewFrame";
import { usePlatformStore } from "@/shared/model/platform-store";

function buildSandboxedHtml(language: string, code: string): string {
  const lower = language.toLowerCase();
  if (lower === "html" || lower === "svg") {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:;" />
<style>
  html, body { margin: 0; padding: 16px; background: #0a110f; color: #f2f7f4; font-family: system-ui, sans-serif; }
</style>
</head>
<body>${code}</body>
</html>`;
  }
  const escaped = code
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
<style>
  html, body { margin: 0; padding: 16px; background: #0a110f; color: #c8efd2; font-family: ui-monospace, monospace; font-size: 13px; white-space: pre-wrap; }
</style>
</head>
<body>${escaped}</body>
</html>`;
}

export function ArtifactSandbox() {
  const artifact = usePlatformStore((s) => s.canvasArtifact);
  const closeCanvasArtifact = usePlatformStore((s) => s.closeCanvasArtifact);
  const [copied, setCopied] = useState(false);

  const srcDoc = useMemo(
    () => (artifact ? buildSandboxedHtml(artifact.language, artifact.code) : ""),
    [artifact],
  );

  if (!artifact) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(artifact.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    const ext = artifact.language.toLowerCase() || "txt";
    const blob = new Blob([artifact.code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `artifact.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      aria-label="Artifacts sandbox"
      className="gx:fixed gx:inset-y-0 gx:right-0 gx:z-40 gx:flex gx:w-[min(100vw,36rem)] gx:flex-col gx:border-l gx:border-gx-border gx:bg-gx-surface gx:shadow-2xl"
    >
      <header className="gx:flex gx:items-center gx:justify-between gx:border-b gx:border-gx-border gx:px-4 gx:py-3">
        <div className="gx:min-w-0">
          <h2 className="gx:truncate gx:text-sm gx:font-semibold gx:text-gx-text">
            {artifact.title}
          </h2>
          <p className="gx:text-xs gx:text-gx-text-2">{artifact.language}</p>
        </div>
        <div className="gx:flex gx:items-center gx:gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleCopy}
            aria-label="Copy artifact code"
          >
            {copied ? <Check className="gx:h-4 gx:w-4" /> : <Copy className="gx:h-4 gx:w-4" />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDownload}
            aria-label="Download artifact"
          >
            <Download className="gx:h-4 gx:w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={closeCanvasArtifact}
            aria-label="Close artifacts sandbox"
          >
            <X className="gx:h-4 gx:w-4" />
          </Button>
        </div>
      </header>

      <Tabs defaultValue="preview" className="gx:flex gx:flex-1 gx:flex-col gx:overflow-hidden gx:p-3">
        <TabsList>
          <TabsTrigger value="preview">Preview</TabsTrigger>
          <TabsTrigger value="code">Code</TabsTrigger>
        </TabsList>
        <TabsContent value="preview" className="gx:flex-1 gx:overflow-hidden">
          <PreviewFrame
            title={artifact.title}
            sandbox="allow-scripts"
            html={srcDoc}
            className="gx:h-full gx:w-full gx:rounded-[var(--radius-gx-sm)] gx:border gx:border-gx-border gx:bg-gx-ink"
          />
        </TabsContent>
        <TabsContent value="code" className="gx:flex-1 gx:overflow-auto">
          <pre className="gx:h-full gx:overflow-auto gx:rounded-[var(--radius-gx-sm)] gx:border gx:border-gx-border gx:bg-gx-ink gx:p-4 gx:font-mono gx:text-xs gx:leading-relaxed gx:text-gx-mint">
            <code>{artifact.code}</code>
          </pre>
        </TabsContent>
      </Tabs>
    </aside>
  );
}
