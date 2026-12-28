"use client";
import { siteIcon } from "@/shared/lib/site-icon";
import { SafeImage } from "@/shared/ui/SafeImage";
import { Component, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { TaskCard } from "./TaskPanel";
import { CodeRunCard, type CodeRunData } from "./intelligence/CodeRun";
import { WeatherCard, type WeatherData } from "./WeatherCard";
import { CitationPreview, type CitedSource } from "./CitationPreview";
import { MarketCard, type MarketData } from "./MarketCard";
import { WorldTimeCard, type WorldTimeData } from "./WorldTimeCard";
import { MermaidDiagram } from "./MermaidDiagram";
import { FileCard, readFileCard } from "./FileCard";
import { MediaCard, readMediaCard } from "./MediaCard";
import { PluginActionCard } from "./PluginActionCard";

type Source = CitedSource;
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
/** "en.cppreference.com" → "cppreference", the way ChatGPT names a citation. */
const siteName = (url: string) => {
  const parts = hostOf(url).split(".").filter((part) => !/^(www|en|m|mobile|amp)$/.test(part));
  const generic = /^(com|org|net|io|dev|gov|edu|co|ac|uk|ua|ru|de|fr|info|app)$/;
  while (parts.length > 1 && generic.test(parts[parts.length - 1])) parts.pop();
  return parts[parts.length - 1] || hostOf(url);
};

function Favicon({ url, size = 16 }: { url: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="gx-src-letter" style={{ width: size, height: size }}>{siteName(url).charAt(0).toUpperCase()}</span>;
  return <SafeImage className="gx-src-favicon" src={siteIcon(hostOf(url))} width={size} height={size} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

/**
 * The pages an answer used, like ChatGPT's Sources button: overlapping site
 * icons that open into a list. Numbered links in the answer ([1](url)) become
 * small pills with the site's name that preview the page on hover or focus.
 */
function SourcesCard({ sources, element }: { sources: Source[]; element: HTMLElement }) {
  const [open, setOpen] = useState(false);
  const message = (element.closest(".message-content, [data-answer]") as HTMLElement | null) || element.parentElement;
  useEffect(() => {
    message?.querySelectorAll<HTMLAnchorElement>("a[href^='http']").forEach((link) => {
      if (link.classList.contains("gx-cite") || !/^\[?\d{1,2}\]?$/.test(link.textContent?.trim() || "")) return;
      link.classList.add("gx-cite");
      link.dataset.index = link.textContent!.replace(/\D/g, "");
      link.textContent = siteName(link.href);
      // The preview card shows the details; screen readers get the same in the name.
      const title = sources.find((source) => source.url === link.href)?.title;
      link.setAttribute("aria-label", `${siteName(link.href)}${title ? `: ${title}` : ""}`);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    });
  }, [message, sources]);
  const shown = sources.slice(0, 3);
  return <div className="gx-src">
    <CitationPreview scope={message} sources={sources} />
    <button type="button" className="gx-src-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="gx-src-stack" aria-hidden="true">{shown.map((source) => <Favicon key={source.url} url={source.url} size={18} />)}</span>
      <span>Sources</span>
      <span className="gx-src-count">{sources.length}</span>
    </button>
    {open && <ul className="gx-src-list">
      {sources.map((source) => <li key={source.url}>
        <a href={source.url} target="_blank" rel="noopener noreferrer">
          <span className="gx-src-tile"><Favicon url={source.url} size={18} /></span>
          <span className="gx-src-copy"><strong>{source.title || siteName(source.url)}</strong><small>{hostOf(source.url)}</small></span>
        </a>
      </li>)}
    </ul>}
  </div>;
}

/** "Memory updated" under an answer, as in ChatGPT; opens Settings → Memory. */
function MemoryPill({ action, fact }: { action: "saved" | "forgotten"; fact: string }) {
  return <button type="button" className="gx-memory-pill" title={fact} onClick={() => document.dispatchEvent(new CustomEvent("genyxo:open-memory"))}>
    <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3.5h7.5L15.5 6.5V16a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5Z M7.5 9h5M7.5 12h3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
    <span>{action === "saved" ? "Memory updated" : "Memory forgotten"}</span>
    <WorkspaceIcon name="chevron" size={12} />
  </button>;
}

type CardData = { sources?: Source[]; action?: string; fact?: string; id?: number; title?: string } & Partial<WeatherData>;

type Card = { id: number; kind: string; element: HTMLElement; data: CardData };

const ACTION_ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

class CardGuard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    return this.state.broken ? null : this.props.children;
  }
}

function renderCard({ kind, element, data }: Card) {
  if (kind === "sources" && Array.isArray(data.sources)) {
    const sources = data.sources.filter((source) => typeof source?.url === "string" && /^https?:\/\//i.test(source.url));
    return sources.length ? <SourcesCard sources={sources} element={element} /> : null;
  }
  if (kind === "memory") return <MemoryPill action={data.action === "forgotten" ? "forgotten" : "saved"} fact={String(data.fact || "")} />;
  if (kind === "task" && Number.isFinite(data.id)) return <TaskCard id={Number(data.id)} title={String(data.title || "")} />;
  if (kind === "weather" && Number.isFinite(data.temperature) && Array.isArray(data.hours)) return <WeatherCard data={data as WeatherData} />;
  if (kind === "code" && typeof (data as unknown as CodeRunData).code === "string") return <CodeRunCard data={data as unknown as CodeRunData} />;
  if (kind === "market" && Number.isFinite((data as unknown as MarketData).rate)) return <MarketCard data={data as unknown as MarketData} />;
  if (kind === "time" && Array.isArray((data as unknown as WorldTimeData).places)) return <WorldTimeCard data={data as unknown as WorldTimeData} />;
  const { id, pluginName } = data as { id?: unknown; pluginName?: unknown };
  if (kind === "action" && typeof id === "string" && ACTION_ID.test(id)) return <PluginActionCard id={id} plugin={typeof pluginName === "string" ? pluginName.slice(0, 60) : "Genyxo"} />;
  const media = kind === "media" ? readMediaCard(data) : null;
  if (media) return <MediaCard media={media} />;
  const file = kind === "file" ? readFileCard(data) : null;
  if (file) return <FileCard file={file} />;
  if (kind === "mermaid" && typeof (data as { source?: unknown }).source === "string") return <MermaidDiagram source={(data as { source: string }).source} />;
  return null;
}

/** A card written into an answer as a ```genyxo-… block; a kind this chat has no card for shows nothing. */
export function AnswerCard({ kind, source }: { kind: string; source: string }) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const data = useMemo(() => {
    try {
      return JSON.parse(source) as CardData | null;
    } catch {
      return null;
    }
  }, [source]);
  return <div ref={setElement}>{element && data ? <CardGuard key={source}>{renderCard({ id: 0, kind, element, data })}</CardGuard> : null}</div>;
}

/**
 * Renders the Sources, Memory, Task, Weather and Code cards the chat
 * controller announces, as portals from the app's own React tree so they
 * share its language, theme and other context.
 */
export function RichCardsHost() {
  const [cards, setCards] = useState<Card[]>([]);
  useEffect(() => {
    let next = 0;
    // The controller keeps each card's element and puts the same one back
    // when a message re-renders (every streamed token does), so a card stays
    // mounted for as long as its element exists, attached or not.
    const known = new WeakSet<HTMLElement>();
    const mount = (event: Event) => {
      const { kind, element, data } = (event as CustomEvent<{ kind: string; element: HTMLElement; data: CardData }>).detail;
      if (known.has(element)) return;
      const card = { id: ++next, kind, element, data };
      if (!renderCard(card)) return;
      known.add(element);
      setCards((list) => [...list, card]);
    };
    document.addEventListener("genyxo:rich-card", mount);
    return () => document.removeEventListener("genyxo:rich-card", mount);
  }, []);
  return <>{cards.map((card) => createPortal(<CardGuard>{renderCard(card)}</CardGuard>, card.element, String(card.id)))}</>;
}
