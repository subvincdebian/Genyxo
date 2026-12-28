import { SITE_URL } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";
import { CHANGELOG, entryAnchor, entryItems } from "./entries";

const escapeXml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export function changelogFeed(): string {
  const t = translator("en");
  const items = CHANGELOG.map((entry) => {
    const link = `${SITE_URL}/changelog#${entryAnchor(entry)}`;
    const source = entry.version
      ? t("pages.changelog.desktop", { version: entry.version })
      : t("pages.changelog.site");
    return `<item><title>${escapeXml(`${source}: ${t(`pages.changelog.entries.${entry.key}.title`)}`)}</title><link>${link}</link><guid>${link}</guid><pubDate>${new Date(entry.date).toUTCString()}</pubDate><description>${escapeXml(entryItems(entry).map((key) => t(key)).join(" "))}</description></item>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${escapeXml(t("pages.changelog.title"))}</title><link>${SITE_URL}/changelog</link><description>${escapeXml(t("pages.changelog.description"))}</description><language>en</language><atom:link href="${SITE_URL}/changelog/feed.xml" rel="self" type="application/rss+xml"/>${items}</channel></rss>`;
}
