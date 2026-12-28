import { ChangelogPage, changelogMetadata } from "@/pages/changelog";
import { pageLanguage, type LanguageParams } from "@/shared/lib/page-language";

export async function generateMetadata({ params }: { params: LanguageParams }) {
  return changelogMetadata(await pageLanguage(params));
}

export default async function Page({ params }: { params: LanguageParams }) {
  return <ChangelogPage language={await pageLanguage(params)} />;
}
