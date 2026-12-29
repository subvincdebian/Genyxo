import { headers } from "next/headers";
import type { SiteLanguage } from "@/shared/config/site";
import { LocaleScope } from "@/shared/i18n";
import { clientTranslations, translator } from "@/shared/i18n/server";
import { pageMetadata } from "@/shared/lib/page-metadata";
import { RouteScope } from "@/shared/ui/route-scope";
import { JsonLd } from "@/widgets/site/server";
import { homeStructuredData } from "../model/structured-data";
import { HomePage } from "./HomePage";

const LITE_SCRIPT =
  "(function(){var n=navigator,m=window.matchMedia;if(m('(pointer:coarse)').matches||m('(max-width:850px)').matches||(n.hardwareConcurrency||8)<=4||(n.deviceMemory||8)<=4)document.documentElement.classList.add('gx-lite')})()";

export function homeMetadata(language: SiteLanguage = "en") {
  const t = translator(language);
  return pageMetadata({
    path: "/",
    language,
    title: t("landing.meta_title"),
    description: t("landing.meta_description"),
    absoluteTitle: true,
  });
}

export async function HomeRoute({ language }: { language?: SiteLanguage }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const page = <HomePage />;
  return (
    <RouteScope name="home">
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: LITE_SCRIPT }} />
      <JsonLd data={homeStructuredData(translator(language ?? "en")("landing.meta_description"))} />
      {language ? (
        <LocaleScope lang={language} translations={clientTranslations(language)}>
          {page}
        </LocaleScope>
      ) : (
        page
      )}
    </RouteScope>
  );
}
