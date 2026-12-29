import { PoliciesPage, policiesMetadata } from "@/pages/policies";
import { pageLanguage, type LanguageParams } from "@/shared/lib/page-language";

export async function generateMetadata({ params }: { params: LanguageParams }) {
  return policiesMetadata(await pageLanguage(params));
}

export default async function Page({ params }: { params: LanguageParams }) {
  return <PoliciesPage language={await pageLanguage(params)} />;
}
