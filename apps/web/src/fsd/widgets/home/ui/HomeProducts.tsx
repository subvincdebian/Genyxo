"use client";

import {
  useEffect,
  useState,
  type MouseEvent,
  type SyntheticEvent,
} from "react";
import { useLanguage } from "@/shared/i18n";
import {
  CREDIT_PACKS,
  DEFAULT_PACK_ID,
  type CreditPack,
} from "@/entities/credit-pack/model/packs";
import { centerOf, navigateWithCircle } from "@/shared/lib/checkout-transition";

import { PackPicker } from "./PackPicker";
import { track } from "@/shared/lib/funnel";
import { prefersReducedMotion } from "@/shared/lib/motion";

const bestValue = CREDIT_PACKS.reduce((a, b) =>
  a.price / a.credits <= b.price / b.credits ? a : b,
);

function Arrow({ down = false }: { down?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d={down ? "M5 8l5 5 5-5" : "M3 10h14m-6-6 6 6-6 6"}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function checkout(event: MouseEvent<HTMLAnchorElement>) {
  track("pack_checkout", event.currentTarget.dataset.id);
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    prefersReducedMotion()
  )
    return;
  event.preventDefault();
  navigateWithCircle(
    event.currentTarget.href,
    "gx-open",
    event.detail
      ? { x: event.clientX, y: event.clientY }
      : centerOf(event.currentTarget),
  );
}

function Pack({ pack }: { pack: CreditPack }) {
  const { lang, t } = useLanguage();
  const count = pack.credits.toLocaleString(lang);
  const badge = pack.popular
    ? t("landing.pack_pick", "Recommended")
    : pack === bestValue
      ? t("landing.pack_value", "Best value")
      : null;
  return (
    <a
      className="product-card buy-btn"
      data-id={pack.id}
      data-recommended={pack.popular}
      href={`/checkout?pack=${pack.id}`}
      onClick={checkout}
    >
      <span className="pack-name">{pack.name}</span>
      {badge && <span className="pack-badge">{badge}</span>}
      <span className="pack-amount">
        <strong>{count}</strong> {t("checkout.credits", "credits")}
      </span>
      <span className="pack-price">${pack.price.toFixed(2)}</span>
      <span className="pack-audience">
        {t("landing.pack_for_" + pack.id, "")}
      </span>
      <span className="pack-cta">
        {t("landing.pack_cta", "Get credits")} <Arrow />
      </span>
      <span className="pack-next">
        <Arrow />
      </span>
    </a>
  );
}

type Rate = { type: "text" | "image" | "video"; name: string; cost: number };

function Usage({ id, select }: { id: number; select: (id: number) => void }) {
  const { lang, t } = useLanguage();

  const pack = CREDIT_PACKS.find((item) => item.id === id)!;
  const priceCents = Math.round(pack.price * 100);
  const unitPrice = Math.round((priceCents * 1000) / pack.credits) / 100;
  const plural = new Intl.PluralRules(lang);
  const [rates, setRates] = useState<Rate[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), 8000);
    let active = true;
    void fetch("/api/chat/credit-examples", { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Pricing unavailable");
        const items = await response.json();
        if (active)
          setRates(
            Array.isArray(items)
              ? items.filter(
                  (item) =>
                    typeof item?.name === "string" &&
                    ["text", "image", "video"].includes(item.type) &&
                    Number.isFinite(item.cost) &&
                    item.cost > 0,
                )
              : [],
          );
      })
      .catch(() => {
        if (active) setRates([]);
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      request.abort();
    };
  }, [attempt]);

  return (
    <div className="pack-estimates">
      <PackPicker pack={pack} select={select} />
      <div className="pack-unit">
        ${unitPrice.toFixed(2)} {t("landing.pack_cost", "per 1,000 credits")}
      </div>
      <div aria-live="polite" className="pack-results">
        {!rates ? (
          <div
            className="pack-skeleton"
            role="status"
            aria-label={t("landing.pack_loading", "Loading rates…")}
          >
            {[1, 2, 3, 4].map((row) => (
              <div key={row} />
            ))}
          </div>
        ) : !rates.length ? (
          <div className="pack-unavailable">
            <svg
              aria-hidden="true"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.6"
              fill="none"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v6m0 2v2" />
            </svg>
            {t("landing.pack_failed", "Couldn't load estimates")}{" "}
            <button
              type="button"
              onClick={() => {
                setRates(null);
                setAttempt(attempt + 1);
              }}
            >
              {t("landing.pack_retry", "Try again")}
            </button>
          </div>
        ) : (
          <>
            {rates.map((rate) => {
              const count = Math.floor(pack.credits / rate.cost);
              const form = plural.select(count);
              const single =
                form === "one" || (lang === "uk" && form === "few");
              return (
                <div className="pack-rate" key={rate.name}>
                  {rate.type === "image" ? (
                    <svg
                      aria-hidden="true"
                      width="21"
                      height="21"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      viewBox="0 0 24 24"
                      fill="none"
                    >
                      <rect x="3" y="3" width="18" height="18" rx="4" />
                      <circle cx="9" cy="9" r="1.7" />
                      <path d="m4 18 4-4 3 3 5-6 5 5" />
                    </svg>
                  ) : (
                    <i
                      aria-hidden="true"
                      className={
                        rate.name.startsWith("Claude")
                          ? "brand-claude"
                          : rate.type === "video"
                            ? "brand-kling"
                            : "brand-openai"
                      }
                    />
                  )}
                  <span>
                    {rate.name}
                    <small>
                      {t(
                        "landing.pack_per_" + rate.type,
                        "{n} credits",
                      ).replace("{n}", rate.cost.toLocaleString(lang))}
                    </small>
                  </span>
                  <span>
                    <strong key={id}>{count.toLocaleString(lang)}</strong>
                    <small>
                      {t(
                        "landing.pack_" + rate.type + (single ? "_one" : ""),
                        rate.type,
                      )}
                    </small>
                  </span>
                </div>
              );
            })}
            <p>
              {t(
                "landing.pack_note",
                "Each estimate uses the whole pack on one model.",
              )}
            </p>
          </>
        )}
      </div>
      <a
        className="pack-purchase buy-btn"
        data-id={id}
        href={"/checkout?pack=" + id}
        onClick={checkout}
      >
        <span key={id}>
          {t("landing.pack_get", "Get {n} credits").replace(
            "{n}",
            pack.credits.toLocaleString(lang),
          )}{" "}
          · ${pack.price.toFixed(2)}
        </span>{" "}
        <Arrow />
      </a>
      <small className="pack-expiry">
        {t("landing.pack_expiry", "Credits never expire.")}
      </small>
    </div>
  );
}

let activeReveal: AbortController | undefined;

function reveal(
  element: HTMLElement | null,
  height?: number,
  alignStart = false,
) {
  activeReveal?.abort();
  if (!element) return;
  const rect = element.getBoundingClientRect();
  const inset =
    (document.querySelector(".navbar")?.getBoundingClientRect().bottom ?? 80) +
    24;
  const bottom = rect.top + (height ?? rect.height);
  if (rect.top >= inset && bottom <= innerHeight - 16) return;
  const delta =
    alignStart || rect.top < inset
      ? rect.top - inset
      : Math.min(rect.top - inset, bottom - innerHeight + 16);
  if (prefersReducedMotion()) {
    window.scrollBy({ top: delta, behavior: "instant" });
    return;
  }
  // Keep the reveal in sync with the fold even if a layout refresh interrupts
  // native smooth scrolling. Yield immediately to manual navigation.
  const controller = new AbortController();
  activeReveal = controller;
  const stop = () => controller.abort();
  for (const event of [
    "wheel",
    "touchstart",
    "pointerdown",
    "keydown",
    "pagehide",
  ]) {
    window.addEventListener(event, stop, {
      signal: controller.signal,
      passive: true,
    });
  }
  const from = window.scrollY;
  const start = performance.now();
  const step = (now: number) => {
    if (controller.signal.aborted) return;
    const progress = Math.min(1, Math.max(0, now - start) / 340);
    window.scrollTo({
      top: from + delta * (1 - (1 - progress) ** 3),
      behavior: "instant",
    });
    if (progress < 1) requestAnimationFrame(step);
    else stop();
  };
  requestAnimationFrame(step);
}

export function HomeProducts({}: {
  dispatch: (name: string, event: SyntheticEvent<Element>) => unknown;
  ready: boolean;
}) {
  const [id, setId] = useState(DEFAULT_PACK_ID);
  const [expanded, setExpanded] = useState(false);
  const [usage, setUsage] = useState<boolean | null>(null);
  const { t } = useLanguage();
  return (
    <section id="products" aria-labelledby="packs-heading">
      <h2 id="packs-heading">
        {t("landing.pack_title", "Choose your credits")}
      </h2>
      <p className="pack-intro">
        {t(
          "landing.pack_intro",
          "One balance. Every AI model. No subscription.",
        )}
      </p>
      <div id="productsGrid">
        <div className="pack-row">
          {CREDIT_PACKS.slice(0, 3).map((pack) => (
            <Pack key={pack.id} pack={pack} />
          ))}
        </div>
        <div
          className="pack-fold"
          id="more-packs"
          inert={!expanded}
          data-open={expanded}
        >
          <div>
            <div className="pack-row">
              {CREDIT_PACKS.slice(3).map((pack) => (
                <Pack key={pack.id} pack={pack} />
              ))}
            </div>
          </div>
        </div>
      </div>
      <button
        className="gx-view-packs"
        type="button"
        aria-expanded={expanded}
        aria-controls="more-packs"
        onClick={() => {
          setExpanded(!expanded);
          const grid = document.getElementById("productsGrid")!;
          if (expanded) reveal(grid, grid.firstElementChild!.clientHeight);
          else
            reveal(
              grid,
              grid.firstElementChild!.clientHeight +
                document.querySelector("#more-packs .pack-row")!.clientHeight +
                58,
            );
        }}
      >
        {expanded
          ? t("landing.fewer_packs", "Show fewer packs")
          : t("landing.all_packs", "All packages")}{" "}
        <Arrow down />
      </button>
      <div className="pack-guide">
        <button
          type="button"
          aria-expanded={!!usage}
          aria-controls="pack-usage"
          onClick={(event) => {
            if (!usage) {
              track("pack_open");
              reveal(
                event.currentTarget,
                Math.max(
                  630,
                  document.querySelector("#pack-usage > div")!.scrollHeight +
                    event.currentTarget.offsetHeight,
                ),
                true,
              );
            } else {
              if (id > 3) setExpanded(true);
              const link = document.querySelector<HTMLElement>(
                '.product-card[data-id="' + id + '"]',
              );
              requestAnimationFrame(() => reveal(link));
            }
            setUsage(!usage);
          }}
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <rect x="4" y="2" width="16" height="20" rx="4" />
            <path d="M8 7h8M8 12h1m2 0h2m2 0h1M8 16h1m2 0h2m2 0h1" />
          </svg>
          <span>{t("landing.pack_usage", "What can I create?")}</span>{" "}
          <Arrow down />
        </button>
        <div
          id="pack-usage"
          className="pack-fold"
          data-open={!!usage}
          inert={!usage}
        >
          <div>
            {usage !== null && (
              <Usage
                id={id}
                select={(next) => {
                  track("pack_select", String(next));
                  setId(next);
                }}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
