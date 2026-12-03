"use client";

import { Fragment, type ReactNode } from "react";
import { useLanguage } from "@/shared/i18n";
import styles from "./checkout.module.css";

export const TERMS_HREF = "/policies/terms-of-service";
/** Credits, payments and refunds are covered in this section of the terms. */
export const REFUND_HREF = "/policies/terms-of-service#credits";
export const PRIVACY_HREF = "/policies/privacy-policy";

/** Replaces {name} placeholders in a translated sentence with links. */
function fill(template: string, links: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/g).map((part, index) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    return <Fragment key={index}>{key && key in links ? links[key] : part}</Fragment>;
  });
}

/**
 * Consent line shown next to every pay button: the buyer sees the terms,
 * refund rules and privacy policy before leaving for NOWPayments.
 */
export function LegalNote({ compact = false }: { compact?: boolean }) {
  const { t } = useLanguage();
  const link = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener">
      {label}
    </a>
  );
  const terms = link(TERMS_HREF, t("checkout.legal_terms", "Terms of Service"));
  const refunds = link(REFUND_HREF, t("checkout.legal_refunds", "Refund Policy"));
  const privacy = link(PRIVACY_HREF, t("checkout.legal_privacy", "Privacy Policy"));
  if (compact)
    return (
      <p className={`${styles.legal} ${styles.legalCompact}`}>
        {fill(t("checkout.legal_short", "By continuing, you accept the {terms} and {refunds}."), { terms, refunds })}
      </p>
    );
  return (
    <p className={styles.legal}>
      {fill(
        t(
          "checkout.legal",
          "By continuing, you agree to the {terms} and {refunds}. Credits are a one-time digital purchase, added to your balance once the payment is confirmed, and cannot be refunded once used. See how we handle your data in the {privacy}.",
        ),
        { terms, refunds, privacy },
      )}
    </p>
  );
}
