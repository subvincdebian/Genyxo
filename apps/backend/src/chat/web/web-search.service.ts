import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateAddress, publicGet } from "./public-fetch";

export { isPrivateAddress };

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
}
export interface WebPage {
  title: string;
  url: string;
  text: string;
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36 Genyxo/1.0";
const CACHE_TTL = 15 * 60 * 1000;
const PAGE_LIMIT = 2_000_000;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
  "#x27": "'",
  "#x2F": "/",
};
const decode = (text: string) =>
  text
    .replace(/&(#\d+|#x[\da-f]+|[a-z]+\d*);/gi, (match, name: string) => {
      if (ENTITIES[name] !== undefined) return ENTITIES[name];
      if (name.startsWith("#x"))
        return String.fromCodePoint(parseInt(name.slice(2), 16));
      if (name.startsWith("#"))
        return String.fromCodePoint(Number(name.slice(1)));
      return match;
    })
    .replace(/\s+/g, " ")
    .trim();
const stripTags = (html: string) => decode(html.replace(/<[^>]+>/g, " "));

/** Linear-time removal of block tags like <script>...</script> without backtracking regexes. */
function removeBlocks(html: string, tags: string[]): string {
  let out = html;
  for (const tag of tags) {
    const openPrefix = `<${tag}`;
    const closeToken = `</${tag}`;
    const lower = out.toLowerCase();
    let result = "";
    let cursor = 0;
    while (cursor < out.length) {
      const start = lower.indexOf(openPrefix, cursor);
      if (start === -1) {
        result += out.slice(cursor);
        break;
      }
      const nextCh = lower[start + openPrefix.length];
      if (nextCh && !/[\s/>]/.test(nextCh)) {
        result += out.slice(cursor, start + openPrefix.length);
        cursor = start + openPrefix.length;
        continue;
      }
      result += out.slice(cursor, start) + " ";
      const end = lower.indexOf(closeToken, start + openPrefix.length);
      if (end === -1) {
        cursor = out.length;
        break;
      }
      const closeGt = lower.indexOf(">", end + closeToken.length);
      cursor = closeGt === -1 ? out.length : closeGt + 1;
    }
    out = result;
  }
  return out;
}

/** Linear-time removal of HTML comments <!-- ... -->. */
function removeComments(html: string): string {
  let result = "";
  let cursor = 0;
  while (cursor < html.length) {
    const start = html.indexOf("<!--", cursor);
    if (start === -1) {
      result += html.slice(cursor);
      break;
    }
    result += html.slice(cursor, start) + " ";
    const end = html.indexOf("-->", start + 4);
    cursor = end === -1 ? html.length : end + 3;
  }
  return result;
}

/** Linear-time extraction of the first <tag>...</tag> inner HTML. */
function extractTag(html: string, tag: string): string {
  const lower = html.toLowerCase();
  const start = lower.indexOf(`<${tag}`);
  if (start === -1) return "";
  const openEnd = lower.indexOf(">", start + tag.length + 1);
  if (openEnd === -1) return "";
  const close = lower.indexOf(`</${tag}`, openEnd + 1);
  if (close === -1) return "";
  return html.slice(openEnd + 1, close);
}

/** Readable text of an HTML page: the article or main part when there is one. */
export function htmlToText(html: string) {
  const title = stripTags(extractTag(html, "title"));
  let body = removeComments(
    removeBlocks(html, [
      "script",
      "style",
      "noscript",
      "svg",
      "template",
      "iframe",
      "form",
    ]),
  );
  const article = extractTag(body, "article");
  const main = article.length > 800 ? article : extractTag(body, "main");
  if (main && main.length > 800) body = main;
  else body = removeBlocks(body, ["nav", "header", "footer", "aside"]);
  const text = decode(
    body
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section)[^>]*>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n• ")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t]+\n/g, "\n"),
  );
  return { title, text };
}

/**
 * Web search and page reading for the chat's web tools and Deep research.
 * Results come from Brave Search or Tavily when their key is configured, else
 * from DuckDuckGo's lite page with Wikipedia as a fallback, so it works with
 * no key at all. Pages are fetched directly (never private addresses), with
 * the Jina reader as a fallback for pages that need a browser.
 */
@Injectable()
export class WebSearchService {
  private readonly logger = new Logger(WebSearchService.name);
  private readonly cache = new Map<string, { at: number; value: unknown }>();

  constructor(private readonly config: ConfigService) {}

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL) return hit.value as T;
    const value = await load();
    if (this.cache.size > 300)
      this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  private key(name: string) {
    const value = this.config.get<string>(name);
    return value && !value.startsWith("your_") ? value : "";
  }

  async search(
    query: string,
    limit = 6,
    language?: string,
  ): Promise<WebResult[]> {
    const text = query.trim().slice(0, 300);
    if (!text) return [];
    return this.cached(
      `search:${language || ""}:${limit}:${text.toLowerCase()}`,
      async () => {
        const providers: [string, () => Promise<WebResult[]>][] = [];
        if (this.key("BRAVE_SEARCH_API_KEY"))
          providers.push(["Brave", () => this.brave(text, limit, language)]);
        if (this.key("TAVILY_API_KEY"))
          providers.push(["Tavily", () => this.tavily(text, limit)]);
        providers.push(
          ["DuckDuckGo", () => this.duckDuckGo(text, limit, language)],
          ["Wikipedia", () => this.wikipedia(text, limit, language)],
        );
        for (const [name, run] of providers) {
          try {
            const results = (await run()).filter((result) =>
              /^https?:\/\//.test(result.url),
            );
            if (results.length) return results.slice(0, limit);
          } catch (error: any) {
            this.logger.warn(`${name} search failed: ${error.message}`);
          }
        }
        return [];
      },
    );
  }

  private async brave(query: string, limit: number, language?: string) {
    const params = new URLSearchParams({
      q: query,
      count: String(limit),
      ...(language ? { search_lang: language } : {}),
    });
    const response = await fetch(
      `https://api.search.brave.com/res/v1/web/search?${params}`,
      {
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": this.key("BRAVE_SEARCH_API_KEY"),
        },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) throw new Error(`status ${response.status}`);
    const data: any = await response.json();
    return (data.web?.results || []).map((item: any) => ({
      title: stripTags(item.title || ""),
      url: item.url,
      snippet: stripTags(item.description || ""),
    }));
  }

  private async tavily(query: string, limit: number) {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: this.key("TAVILY_API_KEY"),
        query,
        max_results: limit,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const data: any = await response.json();
    return (data.results || []).map((item: any) => ({
      title: item.title || item.url,
      url: item.url,
      snippet: String(item.content || "").slice(0, 400),
    }));
  }

  private async duckDuckGo(query: string, limit: number, language?: string) {
    const region =
      language === "uk"
        ? "ua-uk"
        : language === "ru"
          ? "ru-ru"
          : language === "de"
            ? "de-de"
            : "wt-wt";
    const response = await fetch(
      `https://lite.duckduckgo.com/lite/?${new URLSearchParams({ q: query, kl: region })}`,
      {
        headers: {
          "User-Agent": BROWSER_UA,
          "Accept-Language": language || "en",
        },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) throw new Error(`status ${response.status}`);
    const html = await response.text();
    const results: WebResult[] = [];
    const link =
      /<a[^>]+href="([^"]*uddg=([^"&]+)[^"]*)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/gi;
    const snippets = [
      ...html.matchAll(
        /<td[^>]*class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi,
      ),
    ].map((match) => stripTags(match[1]));
    let index = 0;
    for (const match of html.matchAll(link)) {
      const url = decodeURIComponent(match[2]);
      if (
        !/duckduckgo\.com\/y\.js|ad_domain/.test(match[1]) &&
        !results.some((result) => result.url === url)
      )
        results.push({
          title: stripTags(match[3]),
          url,
          snippet: snippets[index] || "",
        });
      index++;
      if (results.length >= limit) break;
    }
    return results;
  }

  private async wikipedia(query: string, limit: number, language?: string) {
    const host = `${language && /^[a-z]{2}$/.test(language) ? language : "en"}.wikipedia.org`;
    const response = await fetch(
      `https://${host}/w/rest.php/v1/search/page?${new URLSearchParams({ q: query, limit: String(Math.min(limit, 5)) })}`,
      {
        headers: { "User-Agent": "Genyxo/1.0 (info@genyxo.com)" },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) throw new Error(`status ${response.status}`);
    const data: any = await response.json();
    return (data.pages || []).map((page: any) => ({
      title: page.title,
      url: `https://${host}/wiki/${encodeURIComponent(page.key)}`,
      snippet: stripTags(page.excerpt || page.description || ""),
    }));
  }

  /** Fetches a public page and returns its readable text (at most `max` characters). */
  async read(rawUrl: string, max = 9000): Promise<WebPage> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error("Only http and https pages can be read");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
      throw new Error("Only http and https pages can be read");
    const host = parsed.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && isPrivateAddress(host))
      throw new Error("This address is not allowed");
    if (!isIP(host)) {
      const resolved = await dnsLookup(host, { all: true }).catch(() => []);
      if (resolved.some((entry) => isPrivateAddress(entry.address)))
        throw new Error("This address is not allowed");
    }
    const normalizedUrl = parsed.toString();
    return this.cached(`read:${max}:${normalizedUrl}`, async () => {
      try {
        return await this.readDirect(normalizedUrl, max);
      } catch (error: any) {
        if (/not allowed|Only http/.test(error.message)) throw error;
        // Pages that need a browser or block plain fetches: the Jina reader renders them.
        const response = await fetch(`https://r.jina.ai/${normalizedUrl}`, {
          headers: { Accept: "text/plain", "User-Agent": BROWSER_UA },
          redirect: "error",
          signal: AbortSignal.timeout(20_000),
        });
        if (!response.ok)
          throw new Error(`Could not read the page (${response.status})`);
        const reader = response.body?.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        if (reader) {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                chunks.push(value);
                total += value.byteLength;
                if (total >= PAGE_LIMIT) {
                  await reader.cancel().catch(() => undefined);
                  break;
                }
              }
            }
          } finally {
            reader.releaseLock();
          }
        }
        const text = Buffer.concat(chunks)
          .subarray(0, PAGE_LIMIT)
          .toString("utf8");
        const title =
          /^Title:\s*(.+)$/m.exec(text)?.[1]?.trim() || normalizedUrl;
        const body = text.split(/Markdown Content:\s*/)[1] || text;
        return {
          title,
          url: normalizedUrl,
          text: body.replace(/\n{3,}/g, "\n\n").slice(0, max),
        };
      }
    });
  }

  private async readDirect(rawUrl: string, max: number): Promise<WebPage> {
    let url = new URL(rawUrl);
    for (let hop = 0; hop < 4; hop++) {
      // publicGet checks the address the socket actually connects to.
      const response = await publicGet(
        url,
        {
          "User-Agent": BROWSER_UA,
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.8",
        },
        12_000,
        PAGE_LIMIT,
      );
      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.location
      ) {
        url = new URL(response.location, url);
        continue;
      }
      if (response.status < 200 || response.status >= 300)
        throw new Error(`The page answered ${response.status}`);
      const type = response.contentType;
      if (!/html|text\/plain|xml/.test(type))
        throw new Error("Not a readable page");
      const raw = response.body;
      const { title, text } = /html|xml/.test(type)
        ? htmlToText(raw)
        : { title: url.hostname, text: raw };
      if (text.length < 200) throw new Error("The page has too little text");
      return {
        title: title || url.hostname,
        url: url.toString(),
        text: text.slice(0, max),
      };
    }
    throw new Error("Too many redirects");
  }
}
