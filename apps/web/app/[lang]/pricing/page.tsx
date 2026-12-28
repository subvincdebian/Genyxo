import { PricingPage, pricingMetadata } from "@/pages/pricing";
import { pageLanguage, type LanguageParams } from "@/shared/lib/page-language";

export async function generateMetadata({ params }: { params: LanguageParams }) {
  return pricingMetadata(await pageLanguage(params));
}

export default async function Page({ params }: { params: LanguageParams }) {
  return <PricingPage language={await pageLanguage(params)} />;
}
