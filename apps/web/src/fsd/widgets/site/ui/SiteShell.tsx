import type { ReactNode } from "react";
import { headers } from "next/headers";
import type { SiteLanguage } from "@/shared/config/site";
import { LocaleScope } from "@/shared/i18n";
import { clientTranslations } from "@/shared/i18n/server";
import { InitialDocumentScript } from "@/shared/ui/route-scope-marker";
import { LanguageOffer } from "./LanguageOffer";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";
import { SkipLink } from "./SkipLink";
import styles from "./site.module.css";

const THEME_SCRIPT =
  '(function(){var r=document.documentElement,t;try{t=localStorage.getItem("theme")}catch(e){}if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";r.dataset.theme=t})()';

export async function SiteShell({
  language,
  children,
}: {
  language?: SiteLanguage;
  children: ReactNode;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const page = (
    <div className={styles.page}>
      <InitialDocumentScript nonce={nonce} code={THEME_SCRIPT} />
      <SkipLink />
      <SiteHeader />
      <main id="content" className={styles.main} lang={language ?? "en"}>
        {children}
      </main>
      <SiteFooter />
      <LanguageOffer />
    </div>
  );
  if (!language) return page;
  return (
    <LocaleScope lang={language} translations={clientTranslations(language)}>
      {page}
    </LocaleScope>
  );
}
