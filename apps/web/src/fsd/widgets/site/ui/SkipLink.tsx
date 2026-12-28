"use client";

import { useLanguage } from "@/shared/i18n";
import styles from "./site.module.css";

export function SkipLink() {
  const { t } = useLanguage();
  return (
    <a className={styles.skip} href="#content">
      {t("site.skip", "Skip to content")}
    </a>
  );
}
