import type { ReactNode } from "react";
import { pageGraph } from "@/shared/lib/page-metadata";
import { DocumentContents, type DocumentSection } from "./DocumentContents";
import { JsonLd } from "./JsonLd";
import { PolicyTabs } from "./PolicyTabs";
import { SiteShell } from "./SiteShell";
import styles from "./document.module.css";

export function LegalDocument({
  path,
  title,
  description,
  updated,
  sections,
  children,
}: {
  path: string;
  title: string;
  description: string;
  updated: string;
  sections: readonly DocumentSection[];
  children: ReactNode;
}) {
  return (
    <SiteShell>
      <JsonLd
        data={pageGraph({
          path,
          title,
          description,
          trail: [
            { name: "Policies", path: "/policies/policies" },
            { name: title, path },
          ],
        })}
      />
      <PolicyTabs />
      <div className={styles.layout}>
        <DocumentContents title="On this page" sections={sections} />
        <article className={styles.article}>
          <h1>{title}</h1>
          <p className={styles.updated}>Last updated: {updated}</p>
          {children}
        </article>
      </div>
    </SiteShell>
  );
}
