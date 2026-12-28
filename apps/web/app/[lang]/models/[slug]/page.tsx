import { ModelPage, modelMetadata } from "@/pages/models";
import { pageLanguage } from "@/shared/lib/page-language";

type Params = Promise<{ lang: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  return modelMetadata((await params).slug, await pageLanguage(params));
}

export default async function Page({ params }: { params: Params }) {
  return <ModelPage slug={(await params).slug} language={await pageLanguage(params)} />;
}
