import Link from "next/link";
import { SITE_URL, localizedPath, type SiteLanguage } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";
import { pageGraph, pageMetadata } from "@/shared/lib/page-metadata";
import { JsonLd, PageIntro, SiteShell, content } from "@/widgets/site/server";
import { RELEASES_URL, latestDesktopRelease } from "../model/desktop-release";
import styles from "./download.module.css";

const PATH = "/download";
const STEPS = [1, 2, 3] as const;
const FEATURES = [1, 2, 3, 4] as const;

export function downloadMetadata(language: SiteLanguage = "en") {
  const t = translator(language);
  return pageMetadata({
    path: PATH,
    language,
    title: t("pages.download.title"),
    description: t("pages.download.description"),
    image: `/og/${language}/download`,
  });
}

export async function DownloadPage({ language = "en" }: { language?: SiteLanguage }) {
  const t = translator(language);
  const release = await latestDesktopRelease();
  const systems = [
    { key: "windows", name: "Windows", url: release?.windowsUrl },
    { key: "mac", name: "Mac", url: release?.macUrl },
  ] as const;

  return (
    <SiteShell language={language}>
      <JsonLd
        data={pageGraph({
          path: PATH,
          language,
          title: t("pages.download.title"),
          description: t("pages.download.description"),
          trail: [{ name: t("site.download"), path: PATH }],
          extra: [
            {
              "@type": "SoftwareApplication",
              name: "Genyxo Desktop",
              applicationCategory: "ProductivityApplication",
              operatingSystem: "Windows, macOS 14",
              url: `${SITE_URL}${localizedPath(language, PATH)}`,
              ...(release ? { softwareVersion: release.version, downloadUrl: release.windowsUrl } : {}),
              offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
            },
          ],
        })}
      />
      <PageIntro title={t("pages.download.heading")} text={t("pages.download.intro")}>
        <p className={styles.version}>
          {release ? (
            <>
              {t("pages.download.version", { version: release.version })}
              {release.publishedAt && (
                <>
                  {", "}
                  <time dateTime={release.publishedAt}>
                    {new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" }).format(
                      new Date(release.publishedAt),
                    )}
                  </time>
                </>
              )}
            </>
          ) : (
            t("pages.download.unknown")
          )}
        </p>
      </PageIntro>
      <div className={styles.systems}>
        {systems.map((system) => (
          <section key={system.key} className={styles.system} aria-labelledby={system.key}>
            <h2 id={system.key}>{system.name}</h2>
            <p>{t(`pages.download.${system.key}_need`)}</p>
            <a className={content.primary} href={system.url ?? RELEASES_URL}>
              {system.url ? t(`pages.download.${system.key}_get`) : t("pages.download.releases")}
            </a>
            <ol>
              {STEPS.map((step) => (
                <li key={step}>{t(`pages.download.${system.key}_${step}`)}</li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <section className={content.section} aria-labelledby="can">
        <h2 id="can">{t("pages.download.can_title")}</h2>
        <ul className={styles.features}>
          {FEATURES.map((feature) => (
            <li key={feature}>{t(`pages.download.can_${feature}`)}</li>
          ))}
        </ul>
        <Link className={content.link} href={localizedPath(language, "/changelog")}>
          {t("pages.download.notes")}
        </Link>
      </section>
    </SiteShell>
  );
}
