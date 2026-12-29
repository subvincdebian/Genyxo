import { ModelsPage, modelsMetadata } from "@/pages/models";
import { pageLanguage, type LanguageParams } from "@/shared/lib/page-language";

export async function generateMetadata({ params }: { params: LanguageParams }) {
  return modelsMetadata(await pageLanguage(params));
}

export default async function Page({ params }: { params: LanguageParams }) {
  return <ModelsPage language={await pageLanguage(params)} />;
}
