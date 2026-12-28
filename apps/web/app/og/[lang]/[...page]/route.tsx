import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { isSiteLanguage, type SiteLanguage } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";
import { ogFont } from "@/shared/server/og-font";
import { findPublicModel } from "@/widgets/site/server";

const PAGES = {
  pricing: "pages.pricing.heading",
  models: "pages.models.heading",
  download: "pages.download.heading",
  changelog: "pages.changelog.title",
  faq: "pages.faq.heading",
} as const;

function pageText(language: SiteLanguage, page: string, slug?: string) {
  const t = translator(language);
  if (page === "models" && slug) {
    const model = findPublicModel(slug);
    if (!model) return null;
    return { title: model.label, detail: model.provider };
  }
  return Object.hasOwn(PAGES, page) && !slug
    ? { title: t(PAGES[page as keyof typeof PAGES]), detail: t("landing.footer_description") }
    : null;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ lang: string; page: string[] }> },
) {
  const { lang, page } = await params;
  if (!isSiteLanguage(lang) || page.length > 2) notFound();
  const text = pageText(lang, page[0], page[1]);
  if (!text) notFound();
  const logo = await readFile(join(process.cwd(), "public/images/logo.svg"))
    .then((file) => `data:image/svg+xml;base64,${file.toString("base64")}`)
    .catch(() => null);
  const glyphs = `${text.title}${text.detail}Genyxo`;
  const [regular, bold] = await Promise.all([ogFont(glyphs, 500), ogFont(glyphs, 700)]);
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "64px 72px",
        color: "#f5f5f7",
        background:
          "radial-gradient(circle at 85% 0%, rgba(94,224,196,0.28), transparent 46%), #0d0e10",
        fontFamily: "Inter",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        {logo && <img src={logo} width={46} height={46} alt="" />}
        <span style={{ fontSize: 30, fontWeight: 700, letterSpacing: -0.5 }}>Genyxo</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <div
          style={{ fontSize: 72, fontWeight: 700, lineHeight: 1.08, letterSpacing: -2, maxWidth: 1000 }}
        >
          {text.title}
        </div>
        <div style={{ fontSize: 30, fontWeight: 500, color: "#b4b4ba", maxWidth: 1000 }}>
          {text.detail}
        </div>
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
      headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" },
      fonts: [
        ...(regular ? [{ name: "Inter", data: regular, weight: 500 as const }] : []),
        ...(bold ? [{ name: "Inter", data: bold, weight: 700 as const }] : []),
      ],
    },
  );
}
