"use client";

import Link from "next/link";
import { useLanguage } from "@/shared/i18n";
import { Folds } from "./Folds";
import styles from "./StatusPage.module.css";

const MARK =
  "M35 0L38 1L50 9L62 1L65 0L88 10L89 12L89 29L100 39L100 61L89 71L88 89L65 100L62 99L50 91L38 99L35 100L12 90L11 88L11 71L0 61L0 39L11 29L12 11ZM35 10L21 17L21 30L23 31L24 35L22 37L18 36L9 43L9 47L14 47L16 49L16 51L14 53L9 53L9 57L18 64L22 63L24 66L24 69L21 71L21 83L36 90L47 82L47 53L42 53L40 51L40 49L41 47L47 47L47 18ZM64 10L53 18L53 47L58 47L60 49L60 51L59 53L53 53L53 82L65 90L79 83L79 70L77 69L76 65L78 63L82 64L91 57L91 53L86 53L84 51L84 49L86 47L91 47L91 43L82 36L79 37L76 34L77 31L79 29L79 17ZM29 17L32 18L40 26L40 38L31 47L31 53L40 62L40 74L31 83L27 82L26 79L33 71L33 65L24 56L24 44L33 35L33 29L26 21L27 18ZM70 17L73 18L74 21L73 23L67 29L67 35L76 44L76 56L67 65L67 71L73 77L74 79L73 82L71 83L68 82L60 74L60 62L69 53L69 47L60 38L60 26L68 18Z";

export function StatusPage({
  kind,
  onRetry,
  standalone = false,
}: {
  kind: "notFound" | "error";
  onRetry?: () => void;
  standalone?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <main
      className={
        standalone ? `${styles.page} ${styles.standalone}` : styles.page
      }
    >
      <Folds className={styles.folds} />
      <div className={styles.content}>
        <svg
          className={styles.mark}
          viewBox="0 0 100 100"
          role="img"
          aria-label="Genyxo"
        >
          <path d={MARK} />
        </svg>
        <h1>
          {kind === "notFound"
            ? t("statusPage.notFoundTitle", "This page does not exist")
            : t("statusPage.errorTitle", "This page did not load")}
        </h1>
        <p>
          {kind === "notFound"
            ? t(
                "statusPage.notFoundText",
                "The address may be mistyped, or the page was moved.",
              )
            : t(
                "statusPage.errorText",
                "The problem is on our side. Try again, it often helps.",
              )}
        </p>
        <div className={styles.actions}>
          {onRetry ? (
            <button type="button" className={styles.primary} onClick={onRetry}>
              {t("statusPage.retry", "Try again")}
            </button>
          ) : (
            <Link href="/chat" className={styles.primary}>
              {t("statusPage.chat", "Open chats")}
            </Link>
          )}
          <Link href="/">{t("statusPage.home", "Go to the home page")}</Link>
        </div>
      </div>
    </main>
  );
}
