"use client";

import { Fragment, type ReactNode } from "react";
import { useLanguage } from "@/shared/i18n";
import styles from "./checkout.module.css";

const TERMS_HREF = "/policies/terms-of-service";
/** When and how purchases are refunded. */
const REFUND_HREF = "/policies/refund-policy";

/** Replaces {name} placeholders in a translated sentence with links. */
function fill(template: string, links: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/g).map((part, index) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    return (
      <Fragment key={index}>{key && key in links ? links[key] : part}</Fragment>
    );
  });
}

export function LegalNote({ compact = false }: { compact?: boolean }) {
  const { t } = useLanguage();
  const link = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener">
      {label}
    </a>
  );
  const terms = link(TERMS_HREF, t("checkout.legal_terms", "Terms of Service"));
  const refunds = link(
    REFUND_HREF,
    t("checkout.legal_refunds", "Refund Policy"),
  );
  return (
    <p className={compact ? styles.legalCompact : styles.legal}>
      {fill(
        t(
          "checkout.legal_short",
          "By continuing, you accept the {terms} and {refunds}.",
        ),
        { terms, refunds },
      )}
    </p>
  );
}
