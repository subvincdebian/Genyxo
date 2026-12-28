import { ModelPage, modelMetadata } from "@/pages/models";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  return modelMetadata((await params).slug);
}

export default async function Page({ params }: { params: Params }) {
  return <ModelPage slug={(await params).slug} />;
}
