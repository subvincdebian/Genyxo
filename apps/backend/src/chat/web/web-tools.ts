import { ADDRESS_HELD } from "../turn-trust";
import type { WebResult, WebSearchService } from "./web-search.service";

/**
 * Built-in web tools: any text model can search the web and read pages, and
 * every page it used is listed under the answer as a Sources card.
 */
interface WebTool {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, any>;
}

const TOOLS: WebTool[] = [
  {
    name: "genyxo_web_search",
    label: "Searching the web",
    description:
      "Search the web for current or specific information (news, prices, versions, events, facts you are unsure of). Returns titles, links and snippets.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Search query, as you would type it into a search engine",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "genyxo_read_page",
    label: "Reading a page",
    description:
      "Read the text of a web page (a result from genyxo_web_search or a link the user gave) to answer from its details.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "The page's full http(s) URL" },
      },
      required: ["url"],
    },
  },
];

export const isWebTool = (name: string) =>
  TOOLS.some((tool) => tool.name === name);
export const webGeminiDeclarations = () =>
  TOOLS.map(({ name, description, parameters }) => ({
    name,
    description,
    parameters,
  }));
export const webOpenAiTools = () =>
  TOOLS.map(({ name, description, parameters }) => ({
    type: "function" as const,
    function: { name, description, parameters },
  }));

/** How answers cite: the source's number as a link right after the claim. */
const CITE =
  "Cite each fact taken from a source right after its sentence with the source's number n as a Markdown link, like [1](https://example.com/page), or [2](url)[4](url) for several. Use only the n and url the tools gave you; never invent sources or numbers.";

export function webPrompt(forced: boolean) {
  return forced
    ? `Web search is on for this message: call genyxo_web_search first (several focused queries if needed), read the most relevant pages with genyxo_read_page, and answer from them. ${CITE}`
    : `You can search the web (genyxo_web_search) and read pages (genyxo_read_page). Use them only when the question needs current, local or niche facts you are not sure of. ${CITE}`;
}

/**
 * A page the answer may cite. `n` is its number across the whole answer
 * (search results and pages read share one numbering); `read` marks pages
 * the model opened, which are listed even when not cited.
 */
export type Source = {
  title: string;
  url: string;
  snippet?: string;
  n?: number;
  read?: boolean;
};
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
export const activityFor = (name: string, args: Record<string, any>) =>
  name === "genyxo_web_search" && args.query
    ? `Searching “${String(args.query).slice(0, 80)}”`
    : name === "genyxo_read_page" && args.url
      ? `Reading ${hostOf(String(args.url))}`
      : TOOLS.find((tool) => tool.name === name)?.label || "Using the web";

/** Runs a web tool; pages read and results found are added to `sources`. */
export const SITE_BLOCKED =
  "The user does not allow this site. Use other sources, or tell the user it is blocked in Settings, Capabilities.";

export async function runWebTool(
  service: WebSearchService,
  name: string,
  args: Record<string, any>,
  sources: Source[],
  language?: string,
  allowed: (url: string) => boolean = () => true,
  trusted: (url: string) => boolean = () => true,
) {
  /** Registers a page once and returns its number. */
  const add = (source: Omit<Source, "n">) => {
    const known = sources.find((item) => item.url === source.url);
    if (known) {
      if (source.read) known.read = true;
      if (!known.title && source.title) known.title = source.title;
      if (!known.snippet && source.snippet) known.snippet = source.snippet;
      known.n ??= sources.filter((item) => item.n).length + 1;
      return known.n;
    }
    const n = sources.filter((item) => item.n).length + 1;
    sources.push({ ...source, n });
    return n;
  };
  try {
    if (name === "genyxo_web_search") {
      const query = String(args.query || "").trim();
      if (!query) return { error: "Invalid arguments: query is required" };
      const results = (await service.search(query, 6, language)).filter(
        (result: WebResult) => allowed(result.url),
      );
      return results.length
        ? {
            results: results.map((result: WebResult) => ({
              n: add({
                title: result.title,
                url: result.url,
                snippet: result.snippet.slice(0, 280),
              }),
              ...result,
            })),
          }
        : { results: [], note: "No results. Try different words." };
    }
    if (name === "genyxo_read_page") {
      if (!allowed(String(args.url || ""))) return { error: SITE_BLOCKED };
      if (!trusted(String(args.url || ""))) return { error: ADDRESS_HELD };
      const page = await service.read(String(args.url || ""));
      if (!allowed(page.url)) return { error: SITE_BLOCKED };
      const n = add({
        title: page.title,
        url: page.url,
        snippet: page.text.replace(/\s+/g, " ").slice(0, 280),
        read: true,
      });
      return { n, title: page.title, url: page.url, text: page.text };
    }
    return { error: "Unknown web tool" };
  } catch (error: any) {
    return {
      error: String(error?.message || "The web is unavailable right now").slice(
        0,
        200,
      ),
    };
  }
}

/**
 * The Sources card under an answer: the pages it cites, the pages it read,
 * and any source without a number (deep research), in citation order.
 */
export function sourcesFence(sources: Source[], answer = "") {
  const shown = sources
    .filter((source) => !source.n || source.read || answer.includes(source.url))
    .sort((a, b) => (a.n ?? 999) - (b.n ?? 999))
    .slice(0, 20);
  if (!shown.length) return "";
  return `\n\n\`\`\`genyxo-sources\n${JSON.stringify({ sources: shown })}\n\`\`\`\n`;
}

const FENCE = /```genyxo-(sources|memory)\n(\{.*\})\n```/g;
/** Later turns see one line instead of the cards' data. */
export function describeWebFences(content: string) {
  if (
    !content.includes("```genyxo-sources") &&
    !content.includes("```genyxo-memory")
  )
    return content;
  return content.replace(FENCE, (_match, kind: string, json: string) => {
    try {
      const card = JSON.parse(json);
      return kind === "sources"
        ? `[Sources: ${(card.sources || []).map((source: Source) => source.url).join(", ")}]`
        : `[Memory ${card.action}: ${card.fact}]`;
    } catch {
      return "";
    }
  });
}
