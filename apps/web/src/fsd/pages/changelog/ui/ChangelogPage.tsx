import { type SiteLanguage } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";
import { pageGraph, pageMetadata } from "@/shared/lib/page-metadata";
import { JsonLd, PageIntro, SiteShell, content } from "@/widgets/site/server";
import { CHANGELOG, entryAnchor, entryItems } from "../model/entries";
import styles from "./changelog.module.css";

const PATH = "/changelog";

export function changelogMetadata(language: SiteLanguage = "en") {
  const t = translator(language);
  return pageMetadata({
    path: PATH,
    language,
    title: t("pages.changelog.title"),
    description: t("pages.changelog.description"),
    absoluteTitle: true,
    image: `/og/${language}/changelog`,
    rss: true,
  });
}

export function ChangelogPage({ language = "en" }: { language?: SiteLanguage }) {
  const t = translator(language);
  const date = new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" });
  return (
    <SiteShell language={language}>
      <JsonLd
        data={pageGraph({
          path: PATH,
          language,
          title: t("pages.changelog.title"),
          description: t("pages.changelog.description"),
          trail: [{ name: t("site.changelog"), path: PATH }],
        })}
      />
      <PageIntro title={t("pages.changelog.heading")} text={t("pages.changelog.intro")}>
        <p className={styles.rss}>
          <a className={content.link} href="/changelog/feed.xml">
            {t("pages.changelog.rss")}
          </a>
        </p>
      </PageIntro>
      <ol className={styles.entries}>
        {CHANGELOG.map((entry) => (
          <li key={entry.key} id={entryAnchor(entry)}>
            <div className={styles.when}>
              <time dateTime={entry.date}>{date.format(new Date(entry.date))}</time>
              <span>
                {entry.version
                  ? t("pages.changelog.desktop", { version: entry.version })
                  : t("pages.changelog.site")}
              </span>
            </div>
            <div>
              <h2>{t(`pages.changelog.entries.${entry.key}.title`)}</h2>
              <ul>
                {entryItems(entry).map((key) => (
                  <li key={key}>{t(key)}</li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ol>
    </SiteShell>
  );
}
