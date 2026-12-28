import Link from "next/link";
import { localizedPath, type SiteLanguage } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";
import { pageGraph, pageMetadata } from "@/shared/lib/page-metadata";
import { GenyxoIcon } from "@/shared/ui/genyxo-icons";
import { JsonLd, PageIntro, PolicyTabs, SiteShell } from "@/widgets/site/server";
import styles from "./policies.module.css";

const PATH = "/policies/policies";
const DOCUMENTS = [
  { key: "privacy", href: "/policies/privacy-policy" },
  { key: "terms", href: "/policies/terms-of-service" },
  { key: "refund", href: "/policies/refund-policy" },
  { key: "faq", href: "/policies/faq" },
  { key: "security", href: "/policies/privacy-policy#security" },
  { key: "account", href: "/profile" },
] as const;

export function policiesMetadata(language: SiteLanguage = "en") {
  const t = translator(language);
  return pageMetadata({
    path: PATH,
    language,
    title: t("pages.legal.title"),
    description: t("pages.legal.description"),
  });
}

export function PoliciesPage({ language = "en" }: { language?: SiteLanguage }) {
  const t = translator(language);
  return (
    <SiteShell language={language}>
      <JsonLd
        data={pageGraph({
          path: PATH,
          language,
          title: t("pages.legal.title"),
          description: t("pages.legal.description"),
          trail: [{ name: t("site.policies"), path: PATH }],
        })}
      />
      <PolicyTabs />
      <PageIntro
        title={t("pages.legal.title")}
        text={
          language === "en"
            ? t("pages.legal.description")
            : `${t("pages.legal.description")} ${t("pages.legal.language_note")}`
        }
      />
      <ul className={styles.documents}>
        {DOCUMENTS.map((item) => (
          <li key={item.key}>
            <Link href={localizedPath(language, item.href)}>
              <span>
                <strong>{t(`pages.legal.${item.key}`)}</strong>
                <span>{t(`pages.legal.${item.key}_body`)}</span>
              </span>
              <GenyxoIcon name="chevron" size={18} />
            </Link>
          </li>
        ))}
      </ul>
    </SiteShell>
  );
}
