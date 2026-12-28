import Link from "next/link";
import { CREDIT_PACKS } from "@/entities/credit-pack/model/packs";
import { SITE_URL, localizedPath, type SiteLanguage } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";
import { pageGraph, pageMetadata } from "@/shared/lib/page-metadata";
import { ModelLogo } from "@/shared/ui/ModelLogo";
import { JsonLd, PUBLIC_MODELS, PageIntro, SMALLEST_PACK, SiteShell, content } from "@/widgets/site/server";
import styles from "./pricing.module.css";

const PATH = "/pricing";

export function pricingMetadata(language: SiteLanguage = "en") {
  const t = translator(language);
  return pageMetadata({
    path: PATH,
    language,
    title: t("pages.pricing.title"),
    description: t("pages.pricing.description"),
    image: `/og/${language}/pricing`,
  });
}

export function PricingPage({ language = "en" }: { language?: SiteLanguage }) {
  const t = translator(language);
  const money = new Intl.NumberFormat(language, { style: "currency", currency: "USD" });
  const number = new Intl.NumberFormat(language);
  const free = PUBLIC_MODELS.filter((model) => model.cost === 0);
  const paid = PUBLIC_MODELS.filter((model) => model.cost > 0).toSorted((a, b) => a.cost - b.cost);
  const modelLink = (slug: string) => localizedPath(language, `/models/${slug}`);

  return (
    <SiteShell language={language}>
      <JsonLd
        data={pageGraph({
          path: PATH,
          language,
          title: t("pages.pricing.title"),
          description: t("pages.pricing.description"),
          trail: [{ name: t("site.pricing"), path: PATH }],
          extra: [
            {
              "@type": "OfferCatalog",
              name: t("pages.pricing.packs_title"),
              itemListElement: CREDIT_PACKS.map((pack) => ({
                "@type": "Offer",
                name: `${pack.name}: ${t("pages.pricing.credits", { count: number.format(pack.credits) })}`,
                price: pack.price.toFixed(2),
                priceCurrency: "USD",
                url: `${SITE_URL}${localizedPath(language, PATH)}`,
              })),
            },
          ],
        })}
      />
      <PageIntro title={t("pages.pricing.heading")} text={t("pages.pricing.intro")} />

      <section aria-labelledby="packs">
        <div className={content.section}>
          <h2 id="packs">{t("pages.pricing.packs_title")}</h2>
        </div>
        <ul className={styles.packs}>
          {CREDIT_PACKS.map((pack) => (
            <li key={pack.id} className={styles.pack}>
              <h3>
                {pack.name}
                {pack.popular && <span className={styles.badge}>{t("pages.pricing.popular")}</span>}
              </h3>
              <p className={styles.price}>{money.format(pack.price)}</p>
              <p className={styles.credits}>
                {t("pages.pricing.credits", { count: number.format(pack.credits) })}
              </p>
              <p className={styles.rate}>
                {t("pages.pricing.per_hundred", { price: money.format((pack.price / pack.credits) * 100) })}
              </p>
              <Link
                className={pack.popular ? content.primary : content.secondary}
                href={`/checkout?pack=${pack.id}`}
                aria-label={t("pages.pricing.get_label", { name: pack.name })}
              >
                {t("pages.pricing.get")}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className={content.section} aria-labelledby="free">
        <h2 id="free">{t("pages.pricing.free_title")}</h2>
        <p>{t("pages.pricing.free_body")}</p>
        <ul className={styles.free}>
          {free.map((model) => (
            <li key={model.id}>
              <Link href={modelLink(model.slug)}>
                <ModelLogo model={model.id} />
                {model.label}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className={content.section} aria-labelledby="messages">
        <h2 id="messages">{t("pages.pricing.cost_title")}</h2>
        <p>{t("pages.pricing.cost_body")}</p>
        <div className={content.tableWrap} role="region" aria-labelledby="messages" tabIndex={0}>
          <table className={content.table}>
            <thead>
              <tr>
                <th scope="col">{t("pages.pricing.col_model")}</th>
                <th scope="col">{t("pages.pricing.col_price")}</th>
                <th scope="col">{t("pages.pricing.col_messages", { pack: SMALLEST_PACK.name })}</th>
              </tr>
            </thead>
            <tbody>
              {paid.map((model) => (
                <tr key={model.id}>
                  <th scope="row">
                    <Link className={styles.model} href={modelLink(model.slug)}>
                      <ModelLogo model={model.id} />
                      {model.label}
                    </Link>
                  </th>
                  <td>{number.format(model.cost)}</td>
                  <td>{number.format(Math.floor(SMALLEST_PACK.credits / model.cost))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={content.section} aria-labelledby="refunds">
        <h2 id="refunds">{t("pages.pricing.refund_title")}</h2>
        <p>{t("pages.pricing.refund_body")}</p>
        <Link className={content.link} href="/policies/refund-policy">
          {t("pages.pricing.refund_link")}
        </Link>
      </section>
    </SiteShell>
  );
}
