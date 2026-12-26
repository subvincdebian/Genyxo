"use client";

import { useMemo, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import type { Order } from "../model/orders";
import { findPack } from "@/entities/credit-pack/model/packs";
import styles from "./checkout.module.css";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function ago(createdAt: string, lang: string): string {
  const minutes = Math.round((new Date(createdAt).getTime() - Date.now()) / 60_000);
  const format = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (!Number.isFinite(minutes)) return "";
  if (minutes > -1) return format.format(0, "minute");
  if (minutes > -60) return format.format(minutes, "minute");
  return format.format(Math.round(minutes / 60), "hour");
}

/** An unpaid NOWPayments invoice the buyer can go back to. */
export function PendingInvoice({ order, onDismiss }: { order: Order; onDismiss: () => void }) {
  const { t, lang } = useLanguage();
  const [leaving, setLeaving] = useState(false);
  const pack = order.packId ? findPack(order.packId) : undefined;
  const numbers = useMemo(() => new Intl.NumberFormat(lang), [lang]);
  const name = pack ? t(`products_data.${pack.id}.name`, pack.name) : t("checkout.line_pack", "Credit pack");
  const partial = order.status === "PARTIALLY_PAID";
  const when = ago(order.createdAt, lang);

  const text = (
    partial
      ? t("checkout.pending_partial_text", "Part of the payment for {pack} arrived. Send the rest on the invoice page to finish.")
      : t("checkout.pending_text", "You started paying for {pack} {time}. The invoice is still open - pick up where you left off.")
  )
    .replace("{pack}", name)
    .replace("{time}", when);

  return (
    <main className={styles.pending}>
      <div className={styles.pendingCard}>
        <div className={styles.hourglass} aria-hidden="true">
          <svg viewBox="0 0 64 64">
            <circle className={styles.hourglassTrack} cx="32" cy="32" r="29" />
            <circle className={styles.hourglassArc} cx="32" cy="32" r="29" />
            <g className={styles.hourglassGlass}>
              <path d="M23 18h18M23 46h18M25 18c0 7 7 9 7 14s-7 7-7 14M39 18c0 7-7 9-7 14s7 7 7 14" />
              <path className={styles.hourglassSand} d="M28.5 24h7L32 28.5zM27.5 44.5h9c-1-3-3-4.5-4.5-4.5s-3.5 1.5-4.5 4.5z" />
            </g>
          </svg>
        </div>

        <h1 className={styles.pendingTitle}>
          {partial ? t("checkout.status_partial_title", "Almost there") : t("checkout.pending_title", "Your invoice is still waiting")}
        </h1>
        <p className={styles.pendingText}>{text}</p>

        <div className={styles.pendingOrder}>
          {pack && <img className={styles.productImage} src={pack.image} width={52} height={52} alt="" />}
          <div className={styles.productText}>
            <span className={styles.productName}>{name}</span>
            <span className={styles.productMeta}>
              {numbers.format(order.credits)} {t("checkout.credits", "credits")}
            </span>
            <span className={styles.orderId}>
              {t("checkout.status_order", "Order")} #{order.id}
            </span>
          </div>
          <span className={styles.pendingAmount}>{usd.format(order.amount)}</span>
        </div>

        {order.invoiceUrl && (
          <a
            className={styles.pay}
            href={order.invoiceUrl}
            aria-busy={leaving}
            onClick={() => setLeaving(true)}
          >
            {leaving ? <span className={styles.spinner} aria-hidden="true" /> : null}
            {partial ? t("checkout.status_partial_cta", "Finish payment") : t("checkout.pending_cta", "Return to payment")}
            {!leaving && (
              <svg className={styles.arrow} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            )}
          </a>
        )}
        <button type="button" className={styles.secondary} onClick={onDismiss}>
          {t("checkout.pending_new", "Choose a different pack")}
        </button>
        <p className={styles.pendingHint}>
          {t("checkout.pending_hint", "Starting a new order is fine too - an unpaid invoice simply expires.")}
        </p>
      </div>
    </main>
  );
}
