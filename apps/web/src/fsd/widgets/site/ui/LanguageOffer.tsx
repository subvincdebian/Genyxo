"use client";

import { useState, useSyncExternalStore } from "react";
import { hasTranslation, localizedPath } from "@/shared/config/site";
import { useLanguage, useLanguageOffer } from "@/shared/i18n";
import { GenyxoIcon } from "@/shared/ui/genyxo-icons";
import { useSitePath } from "../model/use-site-path";
import styles from "./site.module.css";

const CLOSED_KEY = "genyxo.language-offer";
const subscribeNever = () => () => {};
const readClosed = () => {
  try {
    return localStorage.getItem(CLOSED_KEY) === "closed";
  } catch {
    return false;
  }
};

export function LanguageOffer() {
  const { lang, t, changeLanguage } = useLanguage();
  const { path } = useSitePath();
  const offer = useLanguageOffer();
  const closedBefore = useSyncExternalStore(subscribeNever, readClosed, () => true);
  const [closed, setClosed] = useState(false);
  if (!offer || offer === lang || closed || closedBefore || !hasTranslation(path)) return null;

  const close = () => {
    setClosed(true);
    try {
      localStorage.setItem(CLOSED_KEY, "closed");
    } catch {
      setClosed(true);
    }
  };

  return (
    <div className={styles.offer}>
      <a href={localizedPath(offer, path)} hrefLang={offer} lang={offer} onClick={() => void changeLanguage(offer)}>
        {t(`site.offer.${offer}`)}
      </a>
      <button type="button" aria-label={t("site.offer_close", "Hide the language offer")} onClick={close}>
        <GenyxoIcon name="close" size={16} />
      </button>
    </div>
  );
}
