"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLanguage } from "@/shared/i18n";
import {
  centerOf,
  navigateWithCircle,
  supportsCircleTransition,
  takeCircleFlag,
} from "@/shared/lib/checkout-transition";
import { CREDIT_PACKS, DEFAULT_PACK_ID, findPack, type CreditPack } from "@/entities/credit-pack/model/packs";
import { fetchOpenOrder, fetchOrder, OPEN_STATUSES, parseOrderId, readToken, safeInvoiceUrl, type Order } from "../model/orders";
import { PaymentStatus } from "./PaymentStatus";
import { PendingInvoice } from "./PendingInvoice";
import { LegalNote } from "./LegalNote";
import { AnimatedNumber } from "@/shared/ui/AnimatedNumber";
import { playSound } from "@/shared/lib/ui-sound";
import styles from "./checkout.module.css";

type Method = "crypto" | "card";
type Point = { x: number; y: number };

const CLOSE_HREF = "/#products";
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function signInHref(packId: number) {
  return `/sign-in?next=${encodeURIComponent(`/checkout?pack=${packId}`)}`;
}

const DISMISSED_KEY = "gx-checkout-dismissed-order";

function dismissedOrder(): number | null {
  try {
    return parseOrderId(sessionStorage.getItem(DISMISSED_KEY));
  } catch {
    return null;
  }
}

export function CheckoutPage() {
  const search = useSearchParams();
  const status = search.get("status");
  const order = parseOrderId(search.get("order"));
  if (status === "success") return <PaymentStatus pack={findPack(search.get("pack"))} orderId={order} />;
  return (
    <CheckoutForm
      initialPack={findPack(search.get("pack"))?.id ?? DEFAULT_PACK_ID}
      cancelled={status === "cancel"}
      returnedOrder={status === "cancel" ? order : null}
    />
  );
}

function CheckoutForm({ initialPack, cancelled, returnedOrder }: { initialPack: number; cancelled: boolean; returnedOrder: number | null }) {
  const { t, lang } = useLanguage();
  const [packId, setPackId] = useState(initialPack);
  const [method, setMethod] = useState<Method>("crypto");
  const [cardEnabled, setCardEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reveal, setReveal] = useState<Point | null>(null);
  const [closing, setClosing] = useState<Point | null>(null);
  const [openOrder, setOpenOrder] = useState<Order | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const cardPayRef = useRef<HTMLButtonElement>(null);
  const [cardPayVisible, setCardPayVisible] = useState(true);
  const router = useRouter();
  const pack = findPack(packId) ?? CREDIT_PACKS[1];
  const credits = useMemo(() => new Intl.NumberFormat(lang), [lang]);

  const packName = useCallback((item: CreditPack) => t(`products_data.${item.id}.name`, item.name), [t]);

  useEffect(() => {
    const request = new AbortController();
    fetch("/api/payment/methods", { signal: request.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { card?: boolean } | null) => {
        if (data?.card) setCardEnabled(true);
      })
      .catch(() => undefined);
    return () => request.abort();
  }, []);

  // An unpaid invoice from earlier: offer it back before opening a second one.
  useEffect(() => {
    if (!readToken()) return;
    const request = new AbortController();
    const load = async () => {
      let found: Order | null = null;
      if (returnedOrder) {
        const result = await fetchOrder(returnedOrder, request.signal);
        if (result.kind === "ok") {
          const status = result.order.status;
          // The buyer did pay after all: follow it on the status screen.
          if (status === "CONFIRMING" || status === "APPROVED") {
            router.replace(`/checkout?status=success&pack=${result.order.packId ?? initialPack}&order=${result.order.id}`);
            return;
          }
          if (OPEN_STATUSES.includes(status) && result.order.invoiceUrl) found = result.order;
        }
      }
      found ??= await fetchOpenOrder(request.signal);
      if (request.signal.aborted || !found || found.id === dismissedOrder()) return;
      setOpenOrder(found);
    };
    void load();
    return () => request.abort();
  }, [returnedOrder, initialPack, router]);

  const dismissOpenOrder = () => {
    if (openOrder) {
      try {
        sessionStorage.setItem(DISMISSED_KEY, String(openOrder.id));
      } catch {
        /* storage is optional; the screen just returns on the next visit */
      }
      if (openOrder.packId && findPack(openOrder.packId)) setPackId(openOrder.packId);
    }
    setOpenOrder(null);
  };

  // Phones and tablets: a pay bar stays at the bottom until the summary's own
  // button scrolls into view, so there are never two pay buttons on screen.
  useEffect(() => {
    const target = cardPayRef.current;
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setCardPayVisible(entry.isIntersecting), { threshold: 0.6 });
    observer.observe(target);
    return () => observer.disconnect();
  }, [openOrder]);

  // Browsers without cross-document transitions play the opening circle here.
  useEffect(() => {
    if (supportsCircleTransition()) return;
    const point = takeCircleFlag("gx-open");
    if (!point || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const frame = requestAnimationFrame(() => setReveal(point));
    return () => cancelAnimationFrame(frame);
  }, []);

  // Returning with Back from the payment page restores a live page from bfcache.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBusy(false);
      setClosing(null);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  const close = useCallback(() => {
    if (closing) return;
    const point = centerOf(closeRef.current) ?? { x: window.innerWidth - 40, y: 40 };
    if (supportsCircleTransition() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      navigateWithCircle(CLOSE_HREF, "gx-close", point);
      return;
    }
    setClosing(point);
  }, [closing]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const choose = (id: number) => {
    if (id !== packId) playSound("tick");
    setPackId(id);
    setError("");
    window.history.replaceState(null, "", `/checkout?pack=${id}`);
  };

  const pay = async () => {
    if (busy) return;
    setError("");
    const token = readToken();
    if (!token) {
      router.push(signInHref(pack.id));
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/payment/buy", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ packId: pack.id, method: cardEnabled && method === "card" ? "card" : "crypto" }),
      });
      if (response.status === 401) {
        router.push(signInHref(pack.id));
        return;
      }
      const data = (await response.json().catch(() => ({}))) as { url?: unknown; message?: unknown };
      const invoice = response.ok ? safeInvoiceUrl(data.url) : null;
      if (invoice) {
        window.location.assign(invoice);
        return;
      }
      setError(
        response.status === 429
          ? t("checkout.error_rate", "Too many attempts in a short time. Wait a minute, then try again.")
          : response.status === 409
            ? t("checkout.error_busy", "Your payment is already being prepared. Try again in a few seconds.")
            : t("checkout.error_gateway", "We couldn't open the payment page. Please try again in a moment."),
      );
    } catch {
      setError(t("checkout.error_network", "Connection lost. Check your internet and try again."));
    }
    setBusy(false);
  };

  const rootStyle = (reveal ?? closing)
    ? ({ "--gx-cx": `${(reveal ?? closing)!.x}px`, "--gx-cy": `${(reveal ?? closing)!.y}px` } as CSSProperties)
    : undefined;
  const rootClass = [styles.page, reveal && styles.revealing, closing && styles.closing].filter(Boolean).join(" ");

  return (
    <div
      className={rootClass}
      style={rootStyle}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget) return;
        // A full load lets the home page start its own scripts and scroll.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        if (closing) window.location.href = CLOSE_HREF;
        if (reveal) setReveal(null);
      }}
    >
      <div className={styles.backdrop} aria-hidden="true" />
      <header className={styles.topbar}>
        <a href="/" className={styles.brand} aria-label="Genyxo">
          <img src="/images/logo.svg" width={24} height={24} alt="" />
          <span>Genyxo</span>
        </a>
        <button
          ref={closeRef}
          type="button"
          className={styles.close}
          onClick={close}
          aria-label={t("checkout.close", "Close checkout")}
        >
          <CloseIcon />
        </button>
      </header>

      {openOrder ? (
        <PendingInvoice order={openOrder} onDismiss={dismissOpenOrder} />
      ) : (
      <main className={styles.main}>
        <section className={styles.configure} aria-labelledby="checkout-title">
          <h1 id="checkout-title" className={styles.title}>
            {t("checkout.title", "Choose your credits")}
          </h1>
          <p className={styles.subtitle}>
            {t("checkout.subtitle", "A one-time purchase for every AI model on Genyxo. No subscription, and your credits never expire.")}
          </p>

          {cancelled && (
            <div className={styles.notice} role="status">
              <InfoIcon />
              <span>{t("checkout.cancelled", "Payment cancelled. You were not charged - choose a pack to try again.")}</span>
            </div>
          )}

          <div className={styles.sectionLabel} id="pack-label">
            {t("checkout.pack_label", "Credit pack")}
          </div>
          <div className={styles.packs} role="radiogroup" aria-labelledby="pack-label">
            {CREDIT_PACKS.map((item, index) => {
              const selected = item.id === pack.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={styles.pack}
                  style={{ "--i": index } as CSSProperties}
                  onClick={() => choose(item.id)}
                >
                  {item.popular && <span className={styles.popular}>{t("checkout.popular", "Popular")}</span>}
                  <span className={styles.packRadio} aria-hidden="true">
                    <CheckIcon />
                  </span>
                  <span className={styles.packName}>{packName(item)}</span>
                  <span className={styles.packCredits}>
                    <BoltIcon /> {credits.format(item.credits)} {t("checkout.credits", "credits")}
                  </span>
                  <span className={styles.packPrice}>{usd.format(item.price)}</span>
                </button>
              );
            })}
          </div>

          <div className={styles.sectionLabel} id="method-label">
            {t("checkout.method_label", "Pay with")}
          </div>
          <div className={styles.methods} role="radiogroup" aria-labelledby="method-label">
            <MethodOption
              selected={!cardEnabled || method === "crypto"}
              onSelect={() => setMethod("crypto")}
              title={t("checkout.method_crypto", "Crypto")}
              hint={t("checkout.method_crypto_hint", "Bitcoin, Ethereum, USDT and 300+ other coins")}
              icon={<CoinStack />}
            />
            {cardEnabled && (
              <MethodOption
                selected={method === "card"}
                onSelect={() => setMethod("card")}
                title={t("checkout.method_card", "Card")}
                hint={t("checkout.method_card_hint", "Visa, Mastercard, Apple Pay or Google Pay")}
                icon={<CardIcon />}
              />
            )}
          </div>
        </section>

        <aside className={styles.summary} aria-label={t("checkout.summary", "Order summary")}>
          <div className={styles.summaryCard}>
            <div className={styles.product} key={pack.id}>
              <img className={styles.productImage} src={pack.image} width={64} height={64} alt="" />
              <div className={styles.productText}>
                <span className={styles.productName}>{packName(pack)}</span>
                <span className={styles.productMeta}>
                  <BoltIcon /> {credits.format(pack.credits)} {t("checkout.credits", "credits")}
                </span>
              </div>
            </div>

            <dl className={styles.lines}>
              <div>
                <dt>{t("checkout.line_pack", "Credit pack")}</dt>
                <dd className={styles.price}>
                  <Price value={pack.price} />
                </dd>
              </div>
              <div>
                <dt>{t("checkout.line_fee", "Processing fee")}</dt>
                <dd className={styles.free}>{t("checkout.fee_free", "Free")}</dd>
              </div>
              <div className={styles.total}>
                <dt>{t("checkout.total", "Total due today")}</dt>
                <dd className={styles.price}>
                  <Price value={pack.price} />
                </dd>
              </div>
            </dl>

            <button ref={cardPayRef} type="button" className={styles.pay} onClick={pay} disabled={busy} aria-busy={busy}>
              {busy ? (
                <>
                  <span className={styles.spinner} aria-hidden="true" />
                  {t("checkout.opening", "Opening secure payment…")}
                </>
              ) : (
                <>
                  {t("checkout.continue", "Continue to payment")}
                  <ArrowIcon />
                </>
              )}
            </button>

            <p className={styles.error} role="alert">
              {error}
            </p>

            <p className={styles.redirect}>
              <ShieldIcon />
              <span>
                {t("checkout.redirect", "You'll complete payment on the secure NOWPayments page, then come straight back here.")}
              </span>
            </p>

            <LegalNote />
          </div>

          <ul className={styles.trust}>
            <li>
              <LockIcon /> {t("checkout.trust_encrypted", "Encrypted connection")}
            </li>
            <li>
              <ShieldIcon /> {t("checkout.trust_details", "Genyxo never sees your wallet or card")}
            </li>
            <li>
              <CheckIcon /> {t("checkout.trust_once", "One-time payment, no renewals")}
            </li>
          </ul>
        </aside>
      </main>
      )}

      {!openOrder && (
        <div className={styles.mobileBar} data-hidden={cardPayVisible} aria-hidden={cardPayVisible}>
          <div className={styles.mobileTotal}>
            <span className={styles.mobileName}>{packName(pack)}</span>
            <span className={`${styles.mobilePrice} ${styles.price}`}>
              <Price value={pack.price} />
            </span>
          </div>
          <button
            type="button"
            className={`${styles.pay} ${styles.mobilePay}`}
            onClick={pay}
            disabled={busy}
            aria-busy={busy}
            tabIndex={cardPayVisible ? -1 : undefined}
          >
            {busy ? <span className={styles.spinner} aria-hidden="true" /> : null}
            {t("checkout.continue_short", "Continue")}
            {!busy && <ArrowIcon />}
          </button>
          {error && <p className={styles.mobileError}>{error}</p>}
          <LegalNote compact />
        </div>
      )}
    </div>
  );
}

/** Dollar amounts roll digit by digit from the old pack's price to the new one. */
function Price({ value }: { value: number }) {
  return <AnimatedNumber value={value} locale="en-US" currency="USD" countIn={false} animateChanges />;
}

function MethodOption({
  selected,
  onSelect,
  title,
  hint,
  icon,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  hint: string;
  icon: ReactNode;
}) {
  return (
    <button type="button" role="radio" aria-checked={selected} className={styles.method} onClick={onSelect}>
      <span className={styles.methodIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={styles.methodText}>
        <span className={styles.methodTitle}>{title}</span>
        <span className={styles.methodHint}>{hint}</span>
      </span>
      <span className={styles.packRadio} aria-hidden="true">
        <CheckIcon />
      </span>
    </button>
  );
}

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...stroke} strokeWidth={2}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
function ShieldIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6L12 3z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" {...stroke} strokeWidth={2.6}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
function BoltIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M13.2 2.5 4.8 13.4h6.1l-1.1 8.1 8.4-10.9h-6.1l1.1-8.1z" />
    </svg>
  );
}
function ArrowIcon() {
  return (
    <svg className={styles.arrow} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...stroke} strokeWidth={2.2}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
function InfoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}
function CardIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <path d="M2.5 9.5h19M6.5 15h4" />
    </svg>
  );
}
function CoinStack() {
  const glyph = { fill: "none", stroke: "#fff", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <span className={styles.coins}>
      <svg className={styles.coin} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#f7931a" />
        <g transform="rotate(14 12 12)" {...glyph}>
          <path d="M9 7h4a2.5 2.5 0 0 1 0 5H9zM9 12h4.6a2.5 2.5 0 0 1 0 5H9zM9 7v10M10.8 5.4V7M13 5.4V7M10.8 17v1.6M13 17v1.6" />
        </g>
      </svg>
      <svg className={styles.coin} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#627eea" />
        <path d="M12 4.5 7.6 12 12 14.6 16.4 12z" fill="#fff" />
        <path d="M12 4.5V14.6L16.4 12z" fill="#c1ccf7" />
        <path d="M12 15.5 7.6 12.9 12 19.5 16.4 12.9z" fill="#fff" />
        <path d="M12 15.5v4l4.4-6.6z" fill="#c1ccf7" />
      </svg>
      <svg className={styles.coin} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#26a17b" />
        <g {...glyph} strokeWidth={2}>
          <path d="M7.5 7.5h9M12 7.5V18" />
          <path d="M7 11.2c1.3.6 3 .9 5 .9s3.7-.3 5-.9" strokeWidth={1.4} />
        </g>
      </svg>
    </span>
  );
}
