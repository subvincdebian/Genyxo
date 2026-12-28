import { DownloadPage, downloadMetadata } from "@/pages/download";
import { pageLanguage, type LanguageParams } from "@/shared/lib/page-language";

export async function generateMetadata({ params }: { params: LanguageParams }) {
  return downloadMetadata(await pageLanguage(params));
}

export default async function Page({ params }: { params: LanguageParams }) {
  return <DownloadPage language={await pageLanguage(params)} />;
}
