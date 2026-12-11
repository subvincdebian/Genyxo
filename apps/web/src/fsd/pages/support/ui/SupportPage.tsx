"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  SupportNavbar,
  SupportSupportContainer,
  SupportFaqWindow,
  SupportLangModal,
} from "@/widgets/support";
import styles from "./SupportPage.module.css";
export function SupportPage() {
  useLocalizedMetadata("support.page_title", undefined);
  const { dispatch, ready } = usePlatformActions();
  return (
    <div className={styles.page}>
      <SupportNavbar dispatch={dispatch} ready={ready} />
      <SupportSupportContainer dispatch={dispatch} ready={ready} />
      <SupportFaqWindow dispatch={dispatch} ready={ready} />
      <SupportLangModal dispatch={dispatch} ready={ready} />
    </div>
  );
}
