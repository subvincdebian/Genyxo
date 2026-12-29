import { notFound } from "next/navigation";
import { isSiteLanguage, type SiteLanguage } from "@/shared/config/site";

export type LanguageParams = Promise<{ lang: string }>;

export async function pageLanguage(params: LanguageParams): Promise<SiteLanguage> {
  const { lang } = await params;
  if (lang === "en" || !isSiteLanguage(lang)) notFound();
  return lang;
}
