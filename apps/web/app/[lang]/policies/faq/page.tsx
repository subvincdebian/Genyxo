import { FaqPage, faqMetadata } from "@/pages/faq";
import { pageLanguage, type LanguageParams } from "@/shared/lib/page-language";

export async function generateMetadata({ params }: { params: LanguageParams }) {
  return faqMetadata(await pageLanguage(params));
}

export default async function Page({ params }: { params: LanguageParams }) {
  return <FaqPage language={await pageLanguage(params)} />;
}
