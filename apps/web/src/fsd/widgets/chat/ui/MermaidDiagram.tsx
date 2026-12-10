"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import DOMPurify from "dompurify";
import { useLanguage } from "@/shared/i18n";
import { FullScreen } from "./DataTable";
import styles from "./DataTable.module.css";

type Theme = "light" | "dark";
const currentTheme = (): Theme => (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
const watchTheme = (change: () => void) => {
  const observer = new MutationObserver(change);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
};

// Mermaid derives its shades from these, so they are plain hex (not CSS variables).
const THEMES: Record<Theme, Record<string, string | boolean>> = {
  dark: {
    darkMode: true,
    background: "#141414",
    primaryColor: "#17302a",
    primaryBorderColor: "#3cc8a0",
    primaryTextColor: "#ececec",
    secondaryColor: "#23232b",
    secondaryBorderColor: "#5b5b66",
    tertiaryColor: "#1b1b1b",
    tertiaryBorderColor: "#3a3a3a",
    lineColor: "#8b9099",
    textColor: "#e4e4e4",
    edgeLabelBackground: "#141414",
    clusterBkg: "#181818",
    clusterBorder: "#363636",
    noteBkgColor: "#2a2618",
    noteBorderColor: "#7a6a2f",
    noteTextColor: "#ececec",
  },
  light: {
    darkMode: false,
    background: "#ffffff",
    primaryColor: "#e8f6f1",
    primaryBorderColor: "#1d8b6f",
    primaryTextColor: "#17201d",
    secondaryColor: "#f1f1f5",
    secondaryBorderColor: "#a1a1aa",
    tertiaryColor: "#fafafa",
    tertiaryBorderColor: "#d4d4d8",
    lineColor: "#6b7280",
    textColor: "#1f1f1f",
    edgeLabelBackground: "#ffffff",
    clusterBkg: "#f7f7f8",
    clusterBorder: "#d4d4d8",
    noteBkgColor: "#fff8db",
    noteBorderColor: "#d9b54a",
    noteTextColor: "#1f1f1f",
  },
};

// Mermaid renders through one shared document node: one diagram at a time.
let queue: Promise<unknown> = Promise.resolve();
let sequence = 0;

async function draw(source: string, theme: Theme) {
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize({
    startOnLoad: false,
    // Text in diagrams is plain text: no HTML, scripts or click handlers.
    securityLevel: "strict",
    htmlLabels: false,
    flowchart: { htmlLabels: false, curve: "basis", padding: 14 },
    theme: "base",
    themeVariables: { ...THEMES[theme], fontFamily: getComputedStyle(document.body).fontFamily, fontSize: "14px" },
    maxTextSize: 60000,
  });
  const id = `gx-mermaid-${++sequence}`;
  try {
    await mermaid.parse(source);
    const { svg } = await mermaid.render(id, source);
    return DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ["style"] });
  } finally {
    // A failed render leaves its scratch node behind.
    document.getElementById(id)?.remove();
    document.getElementById(`d${id}`)?.remove();
  }
}

function render(source: string, theme: Theme) {
  const next = queue.then(() => draw(source, theme));
  queue = next.catch(() => undefined);
  return next;
}

/** A Mermaid diagram from an answer: drawn in the app's theme, with its source, copy, download and a zoomable full-screen view. */
export function MermaidDiagram({ source }: { source: string }) {
  const { t } = useLanguage();
  const theme = useSyncExternalStore(watchTheme, currentTheme, () => "dark" as Theme);
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"diagram" | "code">("diagram");
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    render(source, theme).then(
      (markup) => live && (setSvg(markup), setError(null)),
      (reason: unknown) => live && (setSvg(null), setError(reason instanceof Error ? reason.message.split("\n").slice(0, 3).join(" ") : String(reason))),
    );
    return () => {
      live = false;
    };
  }, [source, theme]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* Clipboard blocked. */
    }
  };
  const save = (blob: Blob, extension: string) => {
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: url, download: `genyxo-diagram-${new Date().toISOString().slice(0, 10)}.${extension}` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const downloadSvg = () => svg && save(new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${svg}`], { type: "image/svg+xml" }), "svg");
  const downloadPng = async () => {
    if (!svg) return;
    const holder = document.createElement("div");
    holder.innerHTML = svg;
    const element = holder.querySelector("svg");
    if (!element) return;
    const box = element.viewBox.baseVal;
    const width = Math.ceil(box?.width || 800);
    const height = Math.ceil(box?.height || 600);
    element.setAttribute("width", String(width));
    element.setAttribute("height", String(height));
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(element))}`;
    await image.decode();
    const scale = 2;
    const canvas = Object.assign(document.createElement("canvas"), { width: (width + 48) * scale, height: (height + 48) * scale });
    const context = canvas.getContext("2d")!;
    context.fillStyle = String(THEMES[theme].background);
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 24 * scale, 24 * scale, width * scale, height * scale);
    canvas.toBlob((blob) => blob && save(blob, "png"), "image/png");
  };

  const tools = (inDialog: boolean) => (
    <div className={styles.toolbar}>
      <div className={styles.segmented} role="radiogroup" aria-label={t("chat.table.view", "View")}>
        <button type="button" role="radio" aria-checked={view === "diagram"} onClick={() => setView("diagram")}>{t("chat.diagram.diagram", "Diagram")}</button>
        <button type="button" role="radio" aria-checked={view === "code"} onClick={() => setView("code")}>{t("chat.diagram.code", "Code")}</button>
      </div>
      <span className={styles.spacer} />
      <button type="button" className={styles.tool} onClick={copy} aria-label={copied ? t("chat.table.copied", "Copied") : t("chat.diagram.copy", "Copy Mermaid code")} title={t("chat.diagram.copy", "Copy Mermaid code")}>
        <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true"><path d={copied ? "M4.5 10.5l3.5 3.5 7.5-8" : "M7.5 7.5h8v8h-8z M12.5 7.5V4.5h-8v8h3"} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <button type="button" className={styles.toolText} onClick={downloadSvg} disabled={!svg} title={t("chat.diagram.download_svg", "Download SVG")}>SVG</button>
      <button type="button" className={styles.toolText} onClick={() => void downloadPng()} disabled={!svg} title={t("chat.diagram.download_png", "Download PNG")}>PNG</button>
      {inDialog ? (
        <button type="button" className={styles.tool} onClick={() => setExpanded(false)} aria-label={t("chat.table.close", "Close")} title={t("chat.table.close", "Close")}>
          <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10 M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </button>
      ) : (
        <button type="button" className={styles.tool} onClick={() => setExpanded(true)} disabled={!svg} aria-label={t("chat.table.expand", "Full screen")} title={t("chat.table.expand", "Full screen")}>
          <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true"><path d="M12 3.5h4.5V8 M8 16.5H3.5V12 M16.5 3.5l-5 5 M3.5 16.5l5-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      )}
    </div>
  );

  const code = <pre className={styles.code}><code>{source}</code></pre>;
  let content;
  if (view === "code") content = code;
  else if (error)
    content = (
      <div className={styles.diagramError} role="note">
        <p>{t("chat.diagram.failed", "This diagram could not be drawn. Its code is below.")}</p>
        <small>{error}</small>
        {code}
      </div>
    );
  else if (!svg) content = <div className={styles.diagramLoading} aria-busy="true">{t("chat.diagram.drawing", "Drawing the diagram…")}</div>;
  else content = <div className={styles.diagram} role="img" aria-label={t("chat.diagram.label", "Diagram")} dangerouslySetInnerHTML={{ __html: svg }} />;

  return (
    <section className={styles.card} aria-label={t("chat.diagram.label", "Diagram")}>
      {tools(false)}
      {content}
      <span className={styles.status} role="status">{copied ? t("chat.table.copied", "Copied") : ""}</span>
      {expanded && svg && (
        <FullScreen label={t("chat.diagram.label", "Diagram")} onClose={() => setExpanded(false)} className={styles.dialogWide}>
          {tools(true)}
          {view === "code" ? code : <ZoomPan svg={svg} />}
        </FullScreen>
      )}
    </section>
  );
}

/** The diagram full size: drag to move, wheel or the buttons to zoom. */
function ZoomPan({ svg }: { svg: string }) {
  const { t } = useLanguage();
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const zoom = useCallback((factor: number) => setView((current) => ({ ...current, scale: Math.min(6, Math.max(0.25, current.scale * factor)) })), []);
  const onWheel = (event: ReactWheelEvent) => zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12);
  const onDown = (event: ReactPointerEvent) => {
    drag.current = { x: event.clientX - view.x, y: event.clientY - view.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMove = (event: ReactPointerEvent) => drag.current && setView((current) => ({ ...current, x: event.clientX - drag.current!.x, y: event.clientY - drag.current!.y }));
  return (
    <div className={styles.stage}>
      <div className={styles.stageArea} onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
        <div className={styles.stageDiagram} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
      <div className={styles.zoom}>
        <button type="button" onClick={() => zoom(1 / 1.25)} aria-label={t("chat.diagram.zoom_out", "Zoom out")}>−</button>
        <button type="button" onClick={() => setView({ scale: 1, x: 0, y: 0 })} aria-label={t("chat.diagram.zoom_reset", "Fit")}>{Math.round(view.scale * 100)}%</button>
        <button type="button" onClick={() => zoom(1.25)} aria-label={t("chat.diagram.zoom_in", "Zoom in")}>+</button>
      </div>
    </div>
  );
}
