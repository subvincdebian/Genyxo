"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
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
import { OrderReview, openReview } from "./OrderReview";
import { LegalNote } from "./LegalNote";
import { AnimatedNumber } from "@/shared/ui/AnimatedNumber";
import { prefersReducedMotion } from "@/shared/lib/motion";
import { playSound } from "@/shared/lib/ui-sound";
import styles from "./checkout.module.css";

type Method = "crypto" | "card";
type Point = { x: number; y: number };

const CLOSE_HREF = "/#products";
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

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

function subscribeSession(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener("pageshow", update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener("pageshow", update);
  };
}

// Standard chat rates from the model picker, in credits per message.
const examples = [
  { name: "Claude Haiku 5.5", cost: 5 },
  { name: "GPT-6.2 Sol", cost: 40 },
];

function retryWindow(header: string | null, fallback: number) {
  const now = Date.now();
  const delay = !header
    ? fallback
    : /^\d+$/.test(header)
      ? Number(header)
      : Math.ceil((Date.parse(header) - now) / 1000);
  const seconds = Number.isFinite(delay * 1000) ? Math.max(0, delay) : fallback;
  return { seconds, deadline: now + seconds * 1000 };
}

export function CheckoutPage() {
  const search = useSearchParams();
  const status = search.get("status");
  const order = parseOrderId(search.get("order"));
  if (status === "success")
    return (
      <PaymentStatus pack={findPack(search.get("pack"))} orderId={order} />
    );
  return (
    <CheckoutForm
      initialPack={findPack(search.get("pack"))?.id ?? DEFAULT_PACK_ID}
      cancelled={status === "cancel"}
      returnedOrder={status === "cancel" ? order : null}
    />
  );
}

function CheckoutForm({
  initialPack,
  cancelled,
  returnedOrder,
}: {
  initialPack: number;
  cancelled: boolean;
  returnedOrder: number | null;
}) {
  const { t, lang } = useLanguage();
  const [packId, setPackId] = useState(initialPack);
  const [method, setMethod] = useState<Method>("crypto");
  const [cardEnabled, setCardEnabled] = useState<boolean | null>(null);
  const session = useSyncExternalStore(subscribeSession, readToken, () => null);
  const [failedSession, setFailedSession] = useState<string | null>(null);
  const [account, setAccount] = useState<{
    session: string;
    email: string;
    credits: number;
  } | null>(null);
  const buyer = account?.session === session ? account : null;

  useEffect(() => {
    if (!session) return;
    const request = new AbortController();
    fetch("/api/profile", {
      signal: request.signal,
      cache: "no-store",
      headers: { Authorization: `Bearer ${session}` },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (
          !request.signal.aborted &&
          typeof data?.email === "string" &&
          Number.isFinite(data.credits)
        ) {
          setAccount({ session, email: data.email, credits: data.credits });
        } else if (!request.signal.aborted) setFailedSession(session);
      })
      .catch(() => {
        if (!request.signal.aborted) setFailedSession(session);
      });
    return () => request.abort();
  }, [session]);

  const [busy, setBusy] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const retryAt = useRef(0);
  const coolingDown = remaining > 0;
  useEffect(() => {
    if (!coolingDown) return;
    const tick = () =>
      setRemaining(
        Math.max(0, Math.ceil((retryAt.current - Date.now()) / 1000)),
      );
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [coolingDown]);
  const [error, setError] = useState("");
  const [reveal, setReveal] = useState<Point | null>(null);
  const [closing, setClosing] = useState<Point | null>(null);
  const [openOrder, setOpenOrder] = useState<Order | null>(null);
  const closeRef = useRef<HTMLAnchorElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const configRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const router = useRouter();
  const pack = findPack(packId) ?? CREDIT_PACKS[1];
  const credits = useMemo(() => new Intl.NumberFormat(lang), [lang]);

  const packName = useCallback(
    (item: CreditPack) => t(`products_data.${item.id}.name`, item.name),
    [t],
  );

  useEffect(() => {
    const request = new AbortController();
    fetch("/api/payment/methods", { signal: request.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { card?: boolean } | null) => {
        if (typeof data?.card === "boolean") setCardEnabled(data.card);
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
            router.replace(
              `/checkout?status=success&pack=${result.order.packId ?? initialPack}&order=${result.order.id}`,
            );
            return;
          }
          if (OPEN_STATUSES.includes(status) && result.order.invoiceUrl)
            found = result.order;
        }
      }
      found ??= await fetchOpenOrder(request.signal);
      if (request.signal.aborted || !found || found.id === dismissedOrder())
        return;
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
      if (openOrder.packId && findPack(openOrder.packId))
        setPackId(openOrder.packId);
    }
    setOpenOrder(null);
  };

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const update = () =>
      header.toggleAttribute("data-scrolled", window.scrollY > 1);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  // Browsers without cross-document transitions play the opening circle here.
  useEffect(() => {
    if (supportsCircleTransition()) return;
    const point = takeCircleFlag("gx-open");
    if (!point || prefersReducedMotion()) return;
    const frame = requestAnimationFrame(() => setReveal(point));
    return () => cancelAnimationFrame(frame);
  }, []);

  // Returning with Back from the payment page restores a live page from bfcache.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBusy(false);
      setRedirecting(false);
      setClosing(null);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  const close = useCallback(() => {
    if (closing) return;
    const point = centerOf(closeRef.current) ?? {
      x: window.innerWidth - 40,
      y: 40,
    };
    if (supportsCircleTransition() || prefersReducedMotion()) {
      navigateWithCircle(CLOSE_HREF, "gx-close", point);
      return;
    }
    setClosing(point);
  }, [closing]);

  // Reduced motion can be enabled while the fallback circle is running.
  // A cancelled animation will not fire animationend.
  useEffect(() => {
    if (!closing) return;
    closeTimer.current = window.setTimeout(() => {
      window.location.href = CLOSE_HREF;
    }, 500);
    return () => window.clearTimeout(closeTimer.current);
  }, [closing]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !dialogRef.current?.open
      )
        close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const choose = (id: number) => {
    if (id !== packId) playSound("tick");
    setPackId(id);
    if (!coolingDown) setError("");
    window.history.replaceState(null, "", `/checkout?pack=${id}`);
  };

  const pay = async () => {
    if (busy || remaining) return;
    setError("");
    const token = readToken();
    if (!token || token !== session) {
      router.push(signInHref(pack.id));
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/payment/buy", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          packId: pack.id,
          method: cardEnabled && method === "card" ? "card" : "crypto",
        }),
      });
      if (response.status === 401) {
        router.push(signInHref(pack.id));
        return;
      }
      const data = (await response.json().catch(() => ({}))) as {
        url?: unknown;
        message?: unknown;
      };
      const invoice = response.ok ? safeInvoiceUrl(data.url) : null;
      if (invoice) {
        setRedirecting(true);
        window.location.assign(invoice);
        return;
      }
      if (
        response.status === 429 &&
        typeof data.message === "string" &&
        data.message.startsWith("Too many unpaid invoices")
      ) {
        setError(
          t(
            "checkout.error_invoices",
            "Finish an open invoice or wait for it to expire.",
          ),
        );
      } else if (response.status === 429 || response.status === 409) {
        const rateLimited = response.status === 429;
        const { seconds, deadline } = retryWindow(
          response.headers.get("Retry-After"),
          rateLimited ? 60 : 5,
        );
        retryAt.current = deadline;
        setRemaining(seconds);
        setError(
          rateLimited
            ? t("checkout.error_rate", "Too many attempts.")
            : t(
                "checkout.error_busy",
                "Payment is being prepared. Try again shortly.",
              ),
        );
      } else {
        setError(
          t(
            "checkout.error_gateway",
            "Payment page unavailable. Try again shortly.",
          ),
        );
      }
    } catch {
      setRedirecting(false);
      setError(
        t("checkout.error_network", "Check your connection and try again."),
      );
    }
    setBusy(false);
  };

  useEffect(() => {
    const bar = barRef.current;
    const content = configRef.current;
    if (!bar || !content) return;
    const update = () =>
      bar.toggleAttribute(
        "data-overlap",
        bar.offsetHeight > 0 &&
          content.getBoundingClientRect().bottom >
            bar.getBoundingClientRect().top,
      );
    const observer = new ResizeObserver(update);
    observer.observe(content);
    observer.observe(bar);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, [openOrder]);

  // Wait until the expanding answer has created enough scrollable space.
  const revealAnswer = async ({
    currentTarget,
  }: React.SyntheticEvent<HTMLDetailsElement>) => {
    const bar = barRef.current;
    if (!currentTarget.open || !bar?.offsetHeight) return;
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(
      currentTarget
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished),
    );
    if (!currentTarget.open || !bar.offsetHeight) return;
    const bounds = currentTarget.getBoundingClientRect();
    const available = window.innerHeight - bar.offsetHeight - 24;
    const distance = Math.min(bounds.bottom - available, bounds.top - 72);
    if (distance > 0)
      window.scrollBy({ top: distance, behavior: scrollBehavior() });
  };

  const quantity = (item: CreditPack) =>
    `${credits.format(item.credits)} ${t("checkout.credits", "credits")}`;
  const action = busy ? (
    <>
      <span className={styles.spinner} aria-hidden="true" />
      {redirecting
        ? t("checkout.redirecting", "Redirecting…")
        : t("checkout.opening", "Preparing checkout…")}
    </>
  ) : remaining ? (
    <>
      {t("checkout.retry_in", "Try again in {time}").replace(
        "{time}",
        Math.floor(remaining / 60) +
          ":" +
          String(remaining % 60).padStart(2, "0"),
      )}
    </>
  ) : (
    <>
      {session
        ? error
          ? t("checkout.retry", "Try again")
          : t("checkout.continue", "Continue to payment")
        : t("checkout.sign_in", "Sign in to continue")}
      <ArrowIcon />
    </>
  );
  const crypto = (
    <>
      <CoinStack />
      <span className={styles.methodText}>
        <span className={styles.methodTitle}>
          {t("checkout.method_crypto", "Pay with crypto")}
        </span>
        <span className={styles.methodHint}>
          {t("checkout.method_crypto_hint", "BTC, ETH, USDT & more")}
        </span>
      </span>
    </>
  );

  const rootStyle =
    (reveal ?? closing)
      ? ({
          "--gx-cx": `${(reveal ?? closing)!.x}px`,
          "--gx-cy": `${(reveal ?? closing)!.y}px`,
        } as CSSProperties)
      : undefined;
  const rootClass = [
    styles.page,
    reveal && styles.revealing,
    closing && styles.closing,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={rootClass}
      style={rootStyle}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget) return;
        // A full load lets the home page start its own scripts and scroll.
        if (closing) {
          window.clearTimeout(closeTimer.current);
          window.location.href = CLOSE_HREF;
        }
        if (reveal) setReveal(null);
      }}
    >
      <header ref={headerRef} className={styles.topbar}>
        <div className={styles.nav}>
          <a href="/" className={styles.brand} aria-label="Genyxo">
            <img src="/images/logo.svg" width={22} height={22} alt="" />
            <span>Genyxo</span>
          </a>
          <a
            ref={closeRef}
            href={CLOSE_HREF}
            className={styles.close}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              close();
            }}
          >
            <ArrowIcon />
            {t("checkout.close", "Back")}
          </a>
        </div>
      </header>

      {openOrder ? (
        <PendingInvoice order={openOrder} onDismiss={dismissOpenOrder} />
      ) : (
        <main className={styles.main}>
          <section
            ref={configRef}
            className={styles.configure}
            aria-labelledby="checkout-title"
          >
            <h1 id="checkout-title" className={styles.title}>
              {t("checkout.title", "Buy credits")}
            </h1>
            <p className={styles.subtitle}>
              <span>
                {t(
                  "checkout.subtitle",
                  "One purchase for all AI models. Your credits never expire.",
                )}
              </span>
              <span>
                {t(
                  "checkout.short_description",
                  "Pay once. Credits never expire.",
                )}
              </span>
              {cardEnabled === false && (
                <small>{t("checkout.crypto_only", "Crypto only")}</small>
              )}
            </p>

            {cancelled && (
              <div className={styles.notice} role="status">
                <InfoIcon />
                <span>
                  {t(
                    "checkout.cancelled",
                    "Payment cancelled. You were not charged - choose a pack to try again.",
                  )}
                </span>
              </div>
            )}

            <div
              className={styles.packs}
              role="radiogroup"
              aria-label={t("checkout.pack_label", "Credit pack")}
              onKeyDown={navigateOptions}
            >
              {CREDIT_PACKS.map((item) => {
                const selected = item.id === pack.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`${quantity(item)}, ${packName(item)}, ${usd.format(item.price)}`}
                    className={styles.pack}
                    disabled={busy}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => choose(item.id)}
                  >
                    <span className={styles.packRadio} aria-hidden="true">
                      <CheckIcon />
                    </span>
                    <span className={styles.packCredits}>
                      {credits.format(item.credits)}{" "}
                      <small>{t("checkout.credits", "credits")}</small>
                    </span>
                    <span className={styles.packName}>{packName(item)}</span>
                    <span className={styles.packPrice}>
                      {usd.format(item.price)}
                    </span>
                  </button>
                );
              })}
            </div>

            <details className={styles.details} onToggle={revealAnswer}>
              <summary>{t("checkout.usage", "How credits work")}</summary>
              <div className={styles.answer}>
                <p>
                  {t(
                    "checkout.examples",
                    "Estimated messages with {credits} at standard rates",
                  ).replace("{credits}", quantity(pack))}
                </p>
                {examples.map(({ name, cost }) => (
                  <div key={name}>
                    <span>{name}</span>
                    <strong>
                      ≈ {credits.format(Math.floor(pack.credits / cost))}
                    </strong>
                  </div>
                ))}
              </div>
            </details>
            <details className={styles.details} onToggle={revealAnswer}>
              <summary>{t("checkout.rules", "Payment & refunds")}</summary>
              <div className={styles.answer}>
                <p>
                  {t(
                    "checkout.delivery",
                    "Credits arrive after payment confirmation. Used credits are non-refundable.",
                  )}
                </p>
                <p>
                  {t(
                    "checkout.network",
                    "Your wallet may charge a network fee for crypto payments.",
                  )}
                </p>
              </div>
            </details>
          </section>

          <OrderReview
            dialogRef={dialogRef}
            footer={
              <div className={styles.links}>
                <a
                  href="/policies/privacy-policy"
                  target="_blank"
                  rel="noopener"
                >
                  {t("checkout.legal_privacy", "Privacy")}
                </a>
                <span aria-hidden="true">·</span>
                <a href="mailto:info@genyxo.com">
                  {t("checkout.help", "Help")}
                </a>
              </div>
            }
          >
            <section
              className={styles.orderDetails}
              aria-label={t("checkout.summary", "Order summary")}
            >
              <div className={styles.row} aria-live="polite">
                <div key={pack.id} className={styles.selection}>
                  {quantity(pack)}
                  <small>{packName(pack)}</small>
                </div>
              </div>
              {buyer ? (
                <div className={styles.account}>
                  <span>{t("checkout.account", "Account")}</span>
                  <span className={styles.email}>
                    <bdi>
                      {buyer.email.split("@")[0]}
                      <wbr />@{buyer.email.split("@").slice(1).join("@")}
                    </bdi>
                  </span>
                  <span>{t("checkout.balance_preview", "Balance")}</span>{" "}
                  <span>
                    {credits.format(buyer.credits)} →{" "}
                    <AnimatedNumber
                      value={buyer.credits + pack.credits}
                      locale={lang}
                      countIn={false}
                      animateChanges
                      maximumFractionDigits={0}
                    />
                  </span>
                </div>
              ) : session && failedSession !== session ? (
                <div className={styles.account} aria-busy="true">
                  <span>{t("checkout.account", "Account")}</span>
                  <span className={styles.placeholder} />
                  <span>{t("checkout.balance_preview", "Balance")}</span>
                  <span className={styles.placeholder} />
                </div>
              ) : null}
              <div className={styles.payment}>
                <h3 id="method-label">
                  {t("checkout.method_label", "Payment method")}
                </h3>
                {cardEnabled ? (
                  <div
                    className={styles.methods}
                    role="radiogroup"
                    aria-labelledby="method-label"
                    onKeyDown={navigateOptions}
                  >
                    <MethodOption
                      selected={method === "crypto"}
                      disabled={busy}
                      onSelect={() => {
                        setMethod("crypto");
                        if (!coolingDown) setError("");
                      }}
                    >
                      {crypto}
                    </MethodOption>
                    <MethodOption
                      selected={method === "card"}
                      disabled={busy}
                      onSelect={() => {
                        setMethod("card");
                        if (!coolingDown) setError("");
                      }}
                    >
                      <CardIcon />
                      <span className={styles.methodText}>
                        <span className={styles.methodTitle}>
                          {t("checkout.method_card", "Card")}
                        </span>
                        <span className={styles.methodHint}>
                          {t(
                            "checkout.method_card_hint",
                            "Visa, Mastercard, Apple Pay or Google Pay",
                          )
                            .replaceAll("Apple Pay", "Apple Pay")
                            .replaceAll("Google Pay", "Google Pay")}
                        </span>
                      </span>
                    </MethodOption>
                  </div>
                ) : (
                  <div className={styles.crypto}>{crypto}</div>
                )}
              </div>
            </section>
            <div className={styles.checkoutActions}>
              <dl className={styles.lines}>
                <div className={styles.row}>
                  <dt>
                    {t("checkout.total", "Total")}
                    <small>
                      {t("checkout.trust_once", "One-time payment")}
                    </small>
                  </dt>
                  <dd>
                    <Price value={pack.price} /> <span>USD</span>
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                className={styles.pay}
                onClick={pay}
                disabled={busy || coolingDown}
                aria-busy={busy}
              >
                <span
                  key={busy ? "loading" : "ready"}
                  className={styles.action}
                >
                  {action}
                </span>
              </button>
              <div className={styles.feedback}>
                <p className={styles.error} role="alert">
                  {error && <InfoIcon />}
                  {error}
                </p>
                {!error && (
                  <p className={styles.redirect}>
                    <LockIcon />
                    {t("checkout.redirect", "Secured by NOWPayments")}
                  </p>
                )}
              </div>
              <LegalNote />
            </div>
          </OrderReview>
        </main>
      )}

      {!openOrder && (
        <div ref={barRef} className={styles.mobileBar}>
          <div className={styles.mobileTotal}>
            <span key={pack.id} className={styles.mobileName}>
              {quantity(pack)}
            </span>
            <span className={styles.mobilePrice}>
              <Price value={pack.price} />
            </span>
          </div>
          <button
            type="button"
            className={`${styles.pay} ${styles.mobilePay}`}
            onClick={() => openReview(dialogRef.current)}
            aria-haspopup="dialog"
          >
            {t("checkout.review", "Review order")}
            <ArrowIcon />
          </button>
        </div>
      )}
    </div>
  );
}

function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "instant" : "smooth";
}

// Always display the exact pack price, including during rapid changes.
function Price({ value }: { value: number }) {
  return (
    <span key={value} className={styles.amount}>
      {usd.format(value)}
    </span>
  );
}

function navigateOptions(event: React.KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(event.key))
    return;
  event.preventDefault();
  const options = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
  );
  const delta =
    event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
  const next =
    options[
      (options.findIndex((item) => item === event.target) +
        delta +
        options.length) %
        options.length
    ];
  next.focus();
  next.click();
}

function MethodOption({
  selected,
  disabled,
  onSelect,
  children,
}: {
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={selected ? 0 : -1}
      disabled={disabled}
      className={styles.method}
      onClick={onSelect}
    >
      {children}
      <span className={styles.packRadio} aria-hidden="true">
        <CheckIcon />
      </span>
    </button>
  );
}

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function LockIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      aria-hidden="true"
      {...stroke}
    >
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      aria-hidden="true"
      {...stroke}
      strokeWidth={2.6}
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
function ArrowIcon() {
  return (
    <svg
      className={styles.arrow}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      {...stroke}
      strokeWidth={2.2}
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
function InfoIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      {...stroke}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}
function CardIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      aria-hidden="true"
      {...stroke}
    >
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <path d="M2.5 9.5h19M6.5 15h4" />
    </svg>
  );
}
function CoinStack() {
  const glyph = {
    fill: "none",
    stroke: "#fff",
    strokeWidth: 1.7,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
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
