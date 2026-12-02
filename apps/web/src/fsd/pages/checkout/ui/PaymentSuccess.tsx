"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/shared/i18n";
import type { CreditPack } from "../model/packs";
import styles from "./checkout.module.css";

const REDIRECT_MS = 5600;
const CHAT_HREF = "/chat";

export function PaymentSuccess({ pack }: { pack?: CreditPack }) {
  const { t, lang } = useLanguage();
  const credits = useMemo(() => new Intl.NumberFormat(lang), [lang]);
  const router = useRouter();

  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const redirect = window.setTimeout(() => router.replace(CHAT_HREF), REDIRECT_MS);
    let burst: number | undefined;
    if (!calm) {
      burst = window.setTimeout(() => {
        void import("canvas-confetti").then(({ default: confetti }) => {
          const colors = ["#c8efd2", "#39a994", "#10e6cc", "#ffffff"];
          const base = { particleCount: 70, spread: 70, startVelocity: 42, ticks: 220, gravity: 0.9, scalar: 0.9, colors, disableForReducedMotion: true };
          confetti({ ...base, angle: 60, origin: { x: 0.18, y: 0.72 } });
          confetti({ ...base, angle: 120, origin: { x: 0.82, y: 0.72 } });
        });
      }, 900);
    }
    return () => {
      window.clearTimeout(redirect);
      if (burst) window.clearTimeout(burst);
    };
  }, [router]);

  const title = t("checkout.success_title", "Payment successful");

  return (
    <div className={`${styles.page} ${styles.successPage}`} style={{ ["--redirect" as string]: `${REDIRECT_MS}ms` }}>
      <div className={styles.successGlow} aria-hidden="true" />
      <header className={styles.topbar}>
        <a href="/" className={styles.brand} aria-label="Genyxo">
          <img src="/images/logo.svg" width={24} height={24} alt="" />
          <span>Genyxo</span>
        </a>
      </header>

      <main className={styles.success} aria-live="polite">
        <div className={styles.seal} aria-hidden="true">
          <span className={styles.ripple} />
          <span className={styles.ripple} />
          <span className={styles.ripple} />
          <svg className={styles.sealSvg} viewBox="0 0 120 120">
            <defs>
              <linearGradient id="gx-seal" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#d9f7e3" />
                <stop offset="0.55" stopColor="#5fd3b8" />
                <stop offset="1" stopColor="#2a9a85" />
              </linearGradient>
            </defs>
            <circle className={styles.sealRing} cx="60" cy="60" r="56" />
            <circle className={styles.sealDisc} cx="60" cy="60" r="46" fill="url(#gx-seal)" />
            <path className={styles.sealCheck} d="M40 61.5l13.5 13.5L81 47" />
          </svg>
        </div>

        <h1 className={styles.successTitle} aria-label={title}>
          {title.split(" ").map((word, index) => (
            <span key={index} className={styles.word} style={{ ["--w" as string]: index }} aria-hidden="true">
              {word}
            </span>
          ))}
        </h1>

        <p className={styles.successText}>
          {t("checkout.success_text", "Thank you! Your credits are added to your balance as soon as the network confirms the payment - usually within a few minutes.")}
        </p>

        {pack && (
          <div className={styles.successChip}>
            <span>+{credits.format(pack.credits)}</span> {t("checkout.credits", "credits")} · {t(`products_data.${pack.id}.name`, pack.name)}
          </div>
        )}

        <div className={styles.successActions}>
          <a className={styles.pay} href={CHAT_HREF}>
            {t("checkout.success_cta", "Start chatting")}
            <svg className={styles.arrow} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </a>
          <div className={styles.countdown}>
            <span className={styles.countdownBar} aria-hidden="true" />
            <span>{t("checkout.success_redirect", "Taking you to chat…")}</span>
          </div>
        </div>
      </main>
    </div>
  );
}
