"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { hasTranslation, isSiteLanguage, localizedPath } from "@/shared/config/site";
import { LANGUAGE_NAMES, LANGUAGES, useLanguage } from "@/shared/i18n";
import { useSitePath } from "../model/use-site-path";

export function LanguageSelect({ className }: { className?: string }) {
  const { lang, t, changeLanguage } = useLanguage();
  const { path } = useSitePath();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const choose = async (value: string) => {
    if (!isSiteLanguage(value)) return;
    setBusy(true);
    await changeLanguage(value);
    if (hasTranslation(path)) router.push(localizedPath(value, path));
    setBusy(false);
  };

  return (
    <label className={className}>
      <span>{t("menu.language", "Language")}</span>
      <span className="gx-footer-select">
        <select value={lang} disabled={busy} onChange={(event) => void choose(event.target.value)}>
          {LANGUAGES.map((language) => (
            <option key={language} value={language}>
              {LANGUAGE_NAMES[language]}
            </option>
          ))}
        </select>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="m5 7.5 5 5 5-5" />
        </svg>
      </span>
    </label>
  );
}
