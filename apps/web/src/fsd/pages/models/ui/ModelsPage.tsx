import Link from "next/link";
import { SITE_URL, localizedPath, type SiteLanguage } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";
import { pageGraph, pageMetadata } from "@/shared/lib/page-metadata";
import { ModelLogo } from "@/shared/ui/ModelLogo";
import { JsonLd, PUBLIC_MODELS, PageIntro, SiteShell, content, modelsByProvider } from "@/widgets/site/server";
import styles from "./models.module.css";

const PATH = "/models";
const KINDS = [
  { mode: "chat", title: "pages.models.chat_title" },
  { mode: "image", title: "pages.models.image_title" },
  { mode: "video", title: "pages.models.video_title" },
] as const;

export function modelsMetadata(language: SiteLanguage = "en") {
  const t = translator(language);
  return pageMetadata({
    path: PATH,
    language,
    title: t("pages.models.title"),
    description: t("pages.models.description"),
    image: `/og/${language}/models`,
  });
}

export function ModelsPage({ language = "en" }: { language?: SiteLanguage }) {
  const t = translator(language);
  return (
    <SiteShell language={language}>
      <JsonLd
        data={pageGraph({
          path: PATH,
          language,
          title: t("pages.models.title"),
          description: t("pages.models.description"),
          trail: [{ name: t("site.models"), path: PATH }],
          extra: [
            {
              "@type": "ItemList",
              itemListElement: PUBLIC_MODELS.map((model, index) => ({
                "@type": "ListItem",
                position: index + 1,
                name: model.label,
                url: `${SITE_URL}${localizedPath(language, `/models/${model.slug}`)}`,
              })),
            },
          ],
        })}
      />
      <PageIntro title={t("pages.models.heading")} text={t("pages.models.intro")}>
        <div className={content.actions}>
          <Link className={content.primary} href="/chat">
            {t("pages.models.open")}
          </Link>
          <Link className={content.secondary} href={localizedPath(language, "/pricing")}>
            {t("site.pricing")}
          </Link>
        </div>
      </PageIntro>
      {KINDS.map(({ mode, title }) => {
        const models = PUBLIC_MODELS.filter((model) => model.mode === mode);
        if (!models.length) return null;
        return (
          <section key={mode} className={content.section} aria-labelledby={`models-${mode}`}>
            <h2 id={`models-${mode}`}>{t(title)}</h2>
            <div className={styles.providers}>
              {modelsByProvider(models).map(([provider, items]) => (
                <section key={provider} className={styles.provider} aria-labelledby={`models-${mode}-${items[0].slug}`}>
                  <h3 id={`models-${mode}-${items[0].slug}`}>
                    <ModelLogo model={items[0].id} />
                    {provider}
                  </h3>
                  <ul>
                    {items.map((model) => (
                      <li key={model.id}>
                        <Link href={localizedPath(language, `/models/${model.slug}`)}>
                          <span>{model.label}</span>
                          <span className={model.cost ? styles.cost : styles.free}>
                            {model.cost
                              ? t("pages.models.price", { credits: model.cost })
                              : t("pages.models.free")}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </section>
        );
      })}
    </SiteShell>
  );
}
