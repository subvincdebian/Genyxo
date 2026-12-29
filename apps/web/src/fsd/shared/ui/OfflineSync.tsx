"use client";

import { useEffect } from "react";
import { useLanguage } from "@/shared/i18n";

const SETTLE_MS = 4000;

export function OfflineSync() {
  const { lang } = useLanguage();
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const timer = window.setTimeout(() => {
      navigator.serviceWorker.register(`/sw.js?lang=${lang}`).catch(() => undefined);
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [lang]);
  return null;
}
