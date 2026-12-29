import Link from "next/link";
import { notFound } from "next/navigation";
import { CREDIT_PACKS } from "@/entities/credit-pack/model/packs";
import { SITE_URL, localizedPath, type SiteLanguage } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";
import { pageGraph, pageMetadata } from "@/shared/lib/page-metadata";
import { ModelLogo } from "@/shared/ui/ModelLogo";
import { JsonLd, PUBLIC_MODELS, PageIntro, SiteShell, content, findPublicModel, type PublicModel } from "@/widgets/site/server";
import styles from "./models.module.css";

function describe(model: PublicModel, language: SiteLanguage) {
  const t = translator(language);
  const values = {
    name: model.label,
    provider: model.provider,
    price: model.cost ? t("pages.models.price", { credits: model.cost }) : t("pages.model.zero"),
  };
  return {
    title: t("pages.model.title", values),
    description: t(
      model.mode === "image" ? "pages.model.description_image" : "pages.model.description_chat",
      values,
    ),
    price: values.price,
  };
}

export function modelMetadata(slug: string, language: SiteLanguage = "en") {
  const model = findPublicModel(slug);
  if (!model) notFound();
  const { title, description } = describe(model, language);
  return pageMetadata({
    path: `/models/${slug}`,
    language,
    title,
    description,
    image: `/og/${language}/models/${slug}`,
  });
}

export function ModelPage({ slug, language = "en" }: { slug: string; language?: SiteLanguage }) {
  const model = findPublicModel(slug);
  if (!model) notFound();
  const t = translator(language);
  const number = new Intl.NumberFormat(language);
  const { title, description, price } = describe(model, language);
  const path = `/models/${slug}`;
  const related = PUBLIC_MODELS.filter(
    (item) => item.provider === model.provider && item.id !== model.id,
  );
  const image = model.mode === "image";

  return (
    <SiteShell language={language}>
      <JsonLd
        data={pageGraph({
          path,
          language,
          title,
          description,
          trail: [
            { name: t("site.models"), path: "/models" },
            { name: model.label, path },
          ],
          extra: [
            {
              "@type": "Service",
              name: model.label,
              description,
              brand: { "@type": "Brand", name: model.provider },
              provider: { "@id": `${SITE_URL}/#organization` },
            },
          ],
        })}
      />
      <Link className={`${content.link} ${styles.back}`} href={localizedPath(language, "/models")}>
        {t("pages.models.all")}
      </Link>
      <PageIntro title={model.label} text={description}>
        <div className={content.actions}>
          <Link className={content.primary} href="/chat">
            {t("pages.models.open")}
          </Link>
        </div>
      </PageIntro>
      <dl className={styles.facts}>
        <div>
          <dt>{t("pages.model.provider")}</dt>
          <dd>
            <ModelLogo model={model.id} />
            {model.provider}
          </dd>
        </div>
        <div>
          <dt>{t("pages.model.kind")}</dt>
          <dd>{t(`pages.model.kind_${model.mode}`)}</dd>
        </div>
        <div>
          <dt>{t(image ? "pages.model.price_image" : "pages.model.price")}</dt>
          <dd>{price}</dd>
        </div>
      </dl>
      <p className={styles.note}>
        {t(model.cost ? "pages.model.paid_body" : "pages.model.free_body")}
      </p>

      <section className={content.section} aria-labelledby="how">
        <h2 id="how">{t("pages.model.how_title")}</h2>
        <ol className={styles.steps}>
          <li>{t("pages.model.how_1")}</li>
          <li>{t("pages.model.how_2", { name: model.label })}</li>
          <li>{t("pages.model.how_3")}</li>
        </ol>
      </section>

      {model.cost > 0 && (
        <section className={content.section} aria-labelledby="packs">
          <h2 id="packs">{t("pages.model.packs_title")}</h2>
          <div className={`${content.tableWrap} ${styles.table}`}>
            <table className={content.table}>
              <thead>
                <tr>
                  <th scope="col">{t("pages.model.pack")}</th>
                  <th scope="col">{t("pages.model.messages")}</th>
                </tr>
              </thead>
              <tbody>
                {CREDIT_PACKS.map((pack) => (
                  <tr key={pack.id}>
                    <th scope="row">
                      <Link href={`/checkout?pack=${pack.id}`}>{pack.name}</Link>
                    </th>
                    <td>{number.format(Math.floor(pack.credits / model.cost))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {related.length > 0 && (
        <section className={content.section} aria-labelledby="related">
          <h2 id="related">{t("pages.model.more", { provider: model.provider })}</h2>
          <div className={styles.provider}>
            <ul>
              {related.map((item) => (
                <li key={item.id}>
                  <Link href={localizedPath(language, `/models/${item.slug}`)}>
                    <span>{item.label}</span>
                    <span className={item.cost ? styles.cost : styles.free}>
                      {item.cost ? t("pages.models.price", { credits: item.cost }) : t("pages.models.free")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </SiteShell>
  );
}
