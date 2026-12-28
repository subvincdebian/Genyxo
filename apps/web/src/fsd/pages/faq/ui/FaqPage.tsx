import Link from "next/link";
import type { SiteLanguage } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";
import { pageGraph, pageMetadata } from "@/shared/lib/page-metadata";
import {
  DocumentContents,
  JsonLd,
  PolicyTabs,
  SiteShell,
  content,
  documentStyles,
} from "@/widgets/site/server";
import { FAQ_TOPICS } from "../model/faq-topics";

const PATH = "/policies/faq";

export function faqMetadata(language: SiteLanguage = "en") {
  const t = translator(language);
  return pageMetadata({
    path: PATH,
    language,
    title: t("pages.faq.title"),
    description: t("pages.faq.description"),
    image: `/og/${language}/faq`,
  });
}

export function FaqPage({ language = "en" }: { language?: SiteLanguage }) {
  const t = translator(language);
  const entry = (question: string) => ({
    question: t(`pages.faq.${question}_q`),
    answer: t(`pages.faq.${question}_a`),
  });
  return (
    <SiteShell language={language}>
      <JsonLd
        data={pageGraph({
          path: PATH,
          language,
          title: t("pages.faq.title"),
          description: t("pages.faq.description"),
          trail: [
            { name: t("site.policies"), path: "/policies/policies" },
            { name: t("pages.faq.heading"), path: PATH },
          ],
          extra: [
            {
              "@type": "FAQPage",
              mainEntity: FAQ_TOPICS.flatMap((topic) => topic.questions)
                .map(entry)
                .map(({ question, answer }) => ({
                  "@type": "Question",
                  name: question,
                  acceptedAnswer: { "@type": "Answer", text: answer },
                })),
            },
          ],
        })}
      />
      <PolicyTabs />
      <div className={documentStyles.layout}>
        <DocumentContents
          title={t("site.contents")}
          sections={FAQ_TOPICS.map((topic) => ({ id: topic.id, label: t(`pages.faq.${topic.id}`) }))}
        />
        <div className={`${documentStyles.article} ${documentStyles.questions}`}>
          <h1>{t("pages.faq.heading")}</h1>
          {FAQ_TOPICS.map((topic) => (
            <section key={topic.id} id={topic.id}>
              <h2>{t(`pages.faq.${topic.id}`)}</h2>
              {topic.questions.map((question) => {
                const item = entry(question);
                return (
                  <details key={question} id={question}>
                    <summary>{item.question}</summary>
                    <p>{item.answer}</p>
                  </details>
                );
              })}
            </section>
          ))}
          <section>
            <h2>{t("pages.faq.more")}</h2>
            <Link className={content.link} href="/support">
              {t("pages.faq.write")}
            </Link>
          </section>
        </div>
      </div>
    </SiteShell>
  );
}
