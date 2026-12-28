const ADDRESS = /https?:\/\/[^\s<>"'`\\|]+/gi;
const TYPED = /\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"'`|]*)?/gi;
const OPEN_HOSTS =
  /(?:^|\.)(?:wikipedia\.org|wikidata\.org|github\.com|developer\.mozilla\.org|docs\.python\.org|npmjs\.com|stackoverflow\.com|arxiv\.org)$/;
const SERVICE_HOSTS =
  /(?:^|\.)(?:notion\.so|notion\.site|atlassian\.net|linear\.app|github\.com|gitlab\.com|slack\.com|figma\.com|dropbox\.com|canva\.com|airtable\.com|asana\.com|vercel\.com|hubspot\.com|zoom\.us|spotify\.com|sharepoint\.com|office\.com|google\.com|googleapis\.com|stripe\.com|supabase\.co)$/;
const MAX_KNOWN = 5_000;
const LONG_PASTE = 2_000;

export const ADDRESS_HELD =
  "This address did not come from the user or from search results, so it was not opened: it could carry the user's data to another site. Search for the page instead, or show the user the full address and ask them to send it to you.";

function keyOf(raw: string): { key: string; host: string; url: URL } | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "");
    return { key: `${host}${path}${url.search}`, host, url };
  } catch {
    return null;
  }
}

const CLOSING = ").,;:!?]}*_";
const trimmed = (address: string) => {
  let end = address.length;
  while (end && CLOSING.includes(address[end - 1])) end -= 1;
  return address.slice(0, end);
};

export class TurnTrust {
  private readonly known = new Set<string>();
  private readonly named = new Set<string>();
  private outside: boolean;
  private personal: boolean;
  tookOutside = false;

  constructor(
    texts: readonly string[],
    start: { outside: boolean; personal: boolean },
  ) {
    this.outside =
      start.outside || texts.some((text) => text.length > LONG_PASTE);
    this.personal = start.personal;
    for (const text of texts) {
      this.remember(text);
      if (text.length > LONG_PASTE) continue;
      for (const [address] of text.matchAll(TYPED)) {
        const found = keyOf(`https://${trimmed(address)}`);
        if (!found) continue;
        this.named.add(found.host);
        this.known.add(found.key);
      }
    }
  }

  learn(output: unknown, personal = false) {
    this.outside = true;
    this.tookOutside = true;
    this.personal ||= personal;
    this.remember(
      typeof output === "string" ? output : (JSON.stringify(output) ?? ""),
    );
  }

  mayOpen(address: unknown): boolean {
    const found = keyOf(typeof address === "string" ? address.trim() : "");
    if (!found) return true;
    if (this.known.has(found.key) || this.named.has(found.host)) return true;
    if (!this.outside) return true;
    if (found.url.username || found.url.password) return false;
    if (OPEN_HOSTS.test(found.host)) return found.url.href.length <= 300;
    return (
      !this.personal &&
      !found.url.search &&
      !found.url.hash &&
      found.url.pathname.length <= 80
    );
  }

  mayType(address: unknown): boolean {
    const found = keyOf(typeof address === "string" ? address : "");
    return Boolean(found && this.named.has(found.host));
  }

  mayPass(args: unknown): boolean {
    const text = JSON.stringify(args) ?? "";
    for (const [address] of text.matchAll(ADDRESS)) {
      const found = keyOf(trimmed(address));
      if (found && SERVICE_HOSTS.test(found.host)) continue;
      if (!this.mayOpen(trimmed(address))) return false;
    }
    return true;
  }

  private remember(text: string) {
    for (const [address] of text.matchAll(ADDRESS)) {
      if (this.known.size >= MAX_KNOWN) return;
      const found = keyOf(trimmed(address));
      if (found) this.known.add(found.key);
    }
  }
}
