"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/shared/i18n";
import { playSoundSoon } from "@/shared/lib/ui-sound";
import { fetchOrder, type Order } from "../model/orders";
import { findPack, type CreditPack } from "@/entities/credit-pack/model/packs";
import styles from "./checkout.module.css";

const REDIRECT_MS = 5600;
const CHAT_HREF = "/chat";
const FAST_POLL_MS = 3000;
const SLOW_POLL_MS = 8000;
const FAST_WINDOW_MS = 2 * 60_000;
const GIVE_UP_MS = 45 * 60_000;

/**
 * checking/confirming: waiting for the IPN; partial: underpaid;
 * approved: credits added; declined: expired or rejected;
 * legacy: no order to follow (older return link or signed out).
 */
type Phase = "checking" | "confirming" | "partial" | "approved" | "declined" | "legacy";
type StepState = "done" | "active" | "todo" | "failed";

function useOrderStatus(orderId: number | null) {
  const [phase, setPhase] = useState<Phase>(orderId ? "checking" : "legacy");
  const [order, setOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (!orderId) return;
    const request = new AbortController();
    const started = Date.now();
    let timer = 0;
    let busy = false;
    let finished = false;

    const tick = async () => {
      if (busy || finished) return;
      busy = true;
      const result = await fetchOrder(orderId, request.signal);
      busy = false;
      if (request.signal.aborted) return;
      if (result.kind === "signed-out" || result.kind === "missing") {
        finished = true;
        setPhase("legacy");
        return;
      }
      if (result.kind === "ok") {
        setOrder(result.order);
        const status = result.order.status;
        if (status === "APPROVED" || status === "DECLINED") {
          finished = true;
          setPhase(status === "APPROVED" ? "approved" : "declined");
          return;
        }
        setPhase(status === "PARTIALLY_PAID" ? "partial" : "confirming");
      } else {
        setPhase((current) => (current === "checking" ? "confirming" : current));
      }
      const elapsed = Date.now() - started;
      if (elapsed > GIVE_UP_MS) return;
      timer = window.setTimeout(tick, elapsed < FAST_WINDOW_MS ? FAST_POLL_MS : SLOW_POLL_MS);
    };

    const refresh = () => {
      if (document.visibilityState !== "visible" || finished) return;
      window.clearTimeout(timer);
      void tick();
    };
    void tick();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [orderId]);

  return { phase, order };
}

/** Counts from the balance before the purchase up to the new one. */
function useCountUp(from: number, to: number, delay: number, run: boolean) {
  // null until the count starts, so the old balance shows during the delay.
  const [value, setValue] = useState<number | null>(null);
  useEffect(() => {
    if (!run) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const frame = requestAnimationFrame(() => setValue(to));
      return () => cancelAnimationFrame(frame);
    }
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const p = Math.min(1, Math.max(0, (now - start) / 1500));
      setValue(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 4))));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    const wait = window.setTimeout(() => (frame = requestAnimationFrame(tick)), delay);
    return () => {
      window.clearTimeout(wait);
      cancelAnimationFrame(frame);
    };
  }, [from, to, delay, run]);
  return value ?? from;
}

export function PaymentStatus({ pack: requestedPack, orderId }: { pack?: CreditPack; orderId: number | null }) {
  const { t, lang } = useLanguage();
  const router = useRouter();
  const numbers = useMemo(() => new Intl.NumberFormat(lang), [lang]);
  const { phase, order } = useOrderStatus(orderId);
  const pack = (order?.packId ? findPack(order.packId) : undefined) ?? requestedPack;
  const credits = order?.credits || pack?.credits || 0;
  const celebrate = phase === "approved" || phase === "legacy";
  const fired = useRef(false);

  const balance = order?.balance ?? null;
  const shown = useCountUp(Math.max(0, (balance ?? 0) - credits), balance ?? 0, 1300, phase === "approved" && balance !== null);

  useEffect(() => {
    if (!celebrate) return;
    const redirect = window.setTimeout(() => router.replace(CHAT_HREF), REDIRECT_MS);
    let burst: number | undefined;
    if (!fired.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      fired.current = true;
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
  }, [celebrate, router]);

  // The chime confirms real money: it plays once the server reports the
  // credits added, in step with the check mark, and only with sounds on.
  const chimed = useRef(false);
  useEffect(() => {
    if (phase !== "approved" || chimed.current) return;
    let cancel = () => {};
    const wait = window.setTimeout(() => {
      chimed.current = true;
      cancel = playSoundSoon("payment");
    }, 950);
    return () => {
      window.clearTimeout(wait);
      cancel();
    };
  }, [phase]);

  const waiting = phase === "checking" || phase === "confirming";
  const title =
    phase === "approved" || phase === "legacy"
      ? t("checkout.success_title", "Payment successful")
      : phase === "partial"
        ? t("checkout.status_partial_title", "Almost there")
        : phase === "declined"
          ? t("checkout.status_declined_title", "Payment didn't go through")
          : t("checkout.status_confirming_title", "Confirming your payment");
  const text =
    phase === "approved"
      ? t("checkout.status_approved_text", "Your credits are in. Every model on Genyxo is ready for you.")
      : phase === "legacy"
        ? t("checkout.success_text", "Thank you! Your credits are added to your balance as soon as the network confirms the payment - usually within a few minutes.")
        : phase === "partial"
          ? t("checkout.status_partial_text", "Less than the full amount arrived. Send the rest on the payment page to finish your order.")
          : phase === "declined"
            ? t("checkout.status_declined_text", "The invoice expired or the payment was rejected, so no credits were added. If coins left your wallet, contact support with your order number.")
            : t("checkout.status_confirming_text", "NOWPayments has your payment. We're waiting for the network to confirm it - usually a few minutes. Stay here or go to chat; we'll notify you when the credits arrive.");

  const network: StepState = phase === "approved" ? "done" : phase === "declined" ? "failed" : "active";
  const steps: { label: string; state: StepState }[] = [
    { label: t("checkout.step_sent", "Payment sent"), state: "done" },
    { label: t("checkout.step_network", "Network confirmation"), state: network },
    { label: t("checkout.step_credits", "Credits added"), state: phase === "approved" ? "done" : "todo" },
  ];
  const sealState = celebrate ? "done" : phase === "declined" ? "failed" : phase === "partial" ? "partial" : "pending";

  return (
    <div
      className={`${styles.page} ${styles.successPage}`}
      data-phase={phase}
      style={{ ["--redirect" as string]: `${REDIRECT_MS}ms` } as CSSProperties}
    >
      <div className={styles.successGlow} data-state={sealState} aria-hidden="true" />
      <header className={styles.topbar}>
        <a href="/" className={styles.brand} aria-label="Genyxo">
          <img src="/images/logo.svg" width={24} height={24} alt="" />
          <span>Genyxo</span>
        </a>
      </header>

      <main className={styles.success} aria-live="polite" aria-busy={waiting}>
        <Seal state={sealState} />

        <h1 className={styles.successTitle} aria-label={title} key={title}>
          {title.split(" ").map((word, index) => (
            <span key={index} className={styles.word} style={{ ["--w" as string]: index } as CSSProperties} aria-hidden="true">
              {word}
            </span>
          ))}
        </h1>

        <p className={styles.successText} key={text}>
          {text}
        </p>

        {phase !== "legacy" && (
          <ol className={styles.steps} aria-label={t("checkout.steps_label", "Payment progress")}>
            {steps.map((step, index) => (
              <li key={index} className={styles.step} data-state={step.state} style={{ ["--i" as string]: index } as CSSProperties}>
                <span className={styles.stepDot} aria-hidden="true">
                  {step.state === "done" ? <Check /> : step.state === "failed" ? <Cross /> : null}
                </span>
                <span className={styles.stepLabel}>{step.label}</span>
              </li>
            ))}
          </ol>
        )}

        {phase === "approved" && balance !== null && (
          <div className={styles.balance}>
            <span className={styles.balanceLabel}>{t("checkout.balance_label", "Your balance")}</span>
            <span className={styles.balanceValue} role="img" aria-label={numbers.format(balance)}>
              {numbers.format(shown)}
            </span>
          </div>
        )}

        {pack && phase !== "declined" && (
          <div className={styles.successChip}>
            <span>+{numbers.format(credits)}</span> {t("checkout.credits", "credits")} · {t(`products_data.${pack.id}.name`, pack.name)}
          </div>
        )}

        <div className={styles.successActions} key={waiting ? "waiting" : phase}>
          {celebrate && (
            <>
              <a className={styles.pay} href={CHAT_HREF}>
                {t("checkout.success_cta", "Start chatting")}
                <Arrow />
              </a>
              <div className={styles.countdown}>
                <span className={styles.countdownBar} aria-hidden="true" />
                <span>{t("checkout.success_redirect", "Taking you to chat…")}</span>
              </div>
              {phase === "approved" && order && (
                <p className={styles.receiptNote}>
                  {t("checkout.receipt_sent", "We've emailed your receipt.")}{" "}
                  <a href={`/profile?receipt=${order.id}#billing`}>{t("checkout.receipt_view", "View receipt")}</a>
                </p>
              )}
            </>
          )}
          {waiting && (
            <a className={styles.secondary} href={CHAT_HREF}>
              {t("checkout.status_chat_later", "Go to chat")}
            </a>
          )}
          {phase === "partial" && order?.invoiceUrl && (
            <>
              <a className={styles.pay} href={order.invoiceUrl}>
                {t("checkout.status_partial_cta", "Finish payment")}
                <Arrow />
              </a>
              <a className={styles.secondary} href={CHAT_HREF}>
                {t("checkout.status_chat_later", "Go to chat")}
              </a>
            </>
          )}
          {phase === "declined" && (
            <>
              <a className={styles.pay} href={`/checkout?pack=${pack?.id ?? 2}`}>
                {t("checkout.status_retry", "Try again")}
                <Arrow />
              </a>
              <a className={styles.secondary} href="/support">
                {t("checkout.status_support", "Contact support")}
              </a>
            </>
          )}
          {order && phase !== "approved" && (
            <span className={styles.orderId}>
              {t("checkout.status_order", "Order")} #{order.id}
            </span>
          )}
        </div>
      </main>
    </div>
  );
}

function Seal({ state }: { state: "pending" | "partial" | "done" | "failed" }) {
  return (
    <div className={styles.seal} data-state={state} aria-hidden="true">
      {state === "done" && (
        <>
          <span className={styles.ripple} />
          <span className={styles.ripple} />
          <span className={styles.ripple} />
        </>
      )}
      <svg className={styles.sealSvg} viewBox="0 0 120 120" key={state}>
        <defs>
          <linearGradient id="gx-seal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#d9f7e3" />
            <stop offset="0.55" stopColor="#5fd3b8" />
            <stop offset="1" stopColor="#2a9a85" />
          </linearGradient>
          <linearGradient id="gx-seal-fail" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffd9cf" />
            <stop offset="1" stopColor="#e0735c" />
          </linearGradient>
        </defs>
        {state === "pending" || state === "partial" ? (
          <>
            <circle className={styles.sealTrack} cx="60" cy="60" r="56" />
            <circle className={styles.sealArc} cx="60" cy="60" r="56" />
            <circle className={styles.sealCore} cx="60" cy="60" r="30" />
            <circle className={styles.sealDot} cx="60" cy="60" r="9" />
          </>
        ) : (
          <>
            <circle className={styles.sealRing} cx="60" cy="60" r="56" />
            <circle className={styles.sealDisc} cx="60" cy="60" r="46" fill={state === "failed" ? "url(#gx-seal-fail)" : "url(#gx-seal)"} />
            <path className={styles.sealCheck} d={state === "failed" ? "M45 45l30 30M75 45L45 75" : "M40 61.5l13.5 13.5L81 47"} />
          </>
        )}
      </svg>
    </div>
  );
}

const strokeProps = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;
function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" {...strokeProps} strokeWidth={3}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
function Cross() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" {...strokeProps} strokeWidth={3}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}
function Arrow() {
  return (
    <svg className={styles.arrow} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...strokeProps} strokeWidth={2.2}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
