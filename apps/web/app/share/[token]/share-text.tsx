"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useLanguage } from "@/shared/i18n";

export function SharedOn({ date }: { date: string }) {
  const { lang, t } = useLanguage();
  const shown = new Date(date).toLocaleDateString(lang === "en" ? "en-GB" : lang, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return <p>{t("share.shared_on", "Shared on {date}").replace("{date}", shown)}</p>;
}

export function ShareNotice({ kind }: { kind: "missing" | "problem" }) {
  const { t } = useLanguage();
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  return (
    <main className="gx-share-main gx-share-notice">
      <h1>{t(`share.${kind}_title`)}</h1>
      <p>{t(`share.${kind}_text`)}</p>
      {kind === "problem" && (
        <button
          type="button"
          className="gx-share-cta is-large"
          disabled={busy}
          aria-busy={busy}
          onClick={() => startTransition(() => router.refresh())}
        >
          {t("share.retry", "Try again")}
        </button>
      )}
    </main>
  );
}
