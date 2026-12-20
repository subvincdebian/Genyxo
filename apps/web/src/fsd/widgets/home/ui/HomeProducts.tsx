"use client";

import { useEffect, useState, type SyntheticEvent } from "react";
import { useLanguage } from "@/shared/i18n";
import { CREDIT_PACKS, DEFAULT_PACK_ID, type CreditPack } from "@/shared/model/credit-packs";
import { centerOf, navigateWithCircle } from "@/shared/lib/checkout-transition";

const bestValue = CREDIT_PACKS.reduce((a, b) =>
  a.price / a.credits <= b.price / b.credits ? a : b,
);

function Arrow({ down = false }: { down?: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d={down ? "M5 8l5 5 5-5" : "M3 10h14m-6-6 6 6-6 6"}
        stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Pack({ pack }: { pack: CreditPack }) {
  const { lang, t } = useLanguage();
  const count = pack.credits.toLocaleString(lang);
  const badge = pack.popular ? t("landing.pack_pick", "Recommended") : pack === bestValue ? t("landing.pack_value", "Best value") : null;
  return (
    <a className="product-card buy-btn" data-id={pack.id} data-recommended={pack.popular}
      href={`/checkout?pack=${pack.id}`}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey ||
          event.altKey || event.shiftKey || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        event.preventDefault();
        navigateWithCircle(event.currentTarget.href, "gx-open", event.detail ? { x: event.clientX, y: event.clientY } : centerOf(event.currentTarget));
      }}>
      <span className="pack-name">{pack.name}</span>
      {badge && <span className="pack-badge">{badge}</span>}
      <span className="pack-amount"><strong>{count}</strong> {t("checkout.credits", "credits")}</span>
      <span className="pack-price">${pack.price.toFixed(2)}</span>
      <span className="pack-cta">{t("landing.pack_cta", "Get credits")} <Arrow /></span>
      <span className="pack-next"><Arrow /></span>
    </a>
  );
}

type Rate = { type: "text" | "image" | "video"; name: string; cost: number };

function Usage() {
  const { lang, t } = useLanguage();
  const [id, setId] = useState(DEFAULT_PACK_ID);
  const pack = CREDIT_PACKS.find((item) => item.id === id)!;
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
        if (active) setRates(Array.isArray(items) ? items.filter((item) =>
          typeof item?.name === "string" && ["text", "image", "video"].includes(item.type) &&
          Number.isFinite(item.cost) && item.cost > 0) : []);
      })
      .catch(() => { if (active) setRates([]); })
      .finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); request.abort(); };
  }, [attempt]);

  return (
    <div className="pack-estimates">
      <div className="pack-choice">
        <select aria-label={t("checkout.pack_label", "Credit pack")} value={id} onChange={(event) => setId(Number(event.target.value))}>
          {CREDIT_PACKS.map((item) => <option key={item.id} value={item.id}>
            {item.name} · {item.credits.toLocaleString(lang)} {t("checkout.credits", "credits")}
          </option>)}
        </select>
        <span>${(pack.price * 1000 / pack.credits).toFixed(2)} {t("landing.pack_cost", "per 1,000 credits")}</span>
      </div>
      <div aria-live="polite">
        {!rates ? t("landing.pack_loading", "Loading rates…") : !rates.length ? (
          <p>{t("landing.pack_failed", "Rates are currently unavailable.")} <button type="button" onClick={() => { setRates(null); setAttempt(attempt + 1); }}>{t("landing.pack_retry", "Try again")}</button></p>
        ) : (
          <>
            <p>{t("landing.pack_note", "Each estimate uses the full pack on one model at its standard rate.")}</p>
            {rates.map((rate) => (
              <div className="pack-rate" key={rate.name}>
                <span>{rate.name}</span>
                <span>{t(`landing.pack_${rate.type}`, { text: "Messages", image: "Images", video: "Videos" }[rate.type])}</span>
                <strong>≈ {Math.floor(pack.credits / rate.cost).toLocaleString(lang)}</strong>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function reveal(element: HTMLElement | null) {
  element?.scrollIntoView({
    block: "start",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

export function HomeProducts({}: {
  dispatch: (name: string, event: SyntheticEvent<Element>) => unknown;
  ready: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [usage, setUsage] = useState<boolean | null>(null);
  const { t } = useLanguage();
  return (
    <section id="products" aria-labelledby="packs-heading">
      <h2 id="packs-heading">{t("landing.pack_title", "Choose your credits")}</h2>
      <p className="pack-intro">{t("landing.pack_intro", "One balance for all AI models. No subscription. No expiration.")}</p>
      <div id="productsGrid">
        <div className="pack-row">{CREDIT_PACKS.slice(0, 3).map((pack) => <Pack key={pack.id} pack={pack} />)}</div>
        <div className="pack-fold" id="more-packs" inert={!expanded} data-open={expanded}>
          <div><div className="pack-row">{CREDIT_PACKS.slice(3).map((pack) => <Pack key={pack.id} pack={pack} />)}</div></div>
        </div>
      </div>
      <button className="gx-view-packs" type="button" aria-expanded={expanded} aria-controls="more-packs"
        onClick={() => {
          setExpanded(!expanded);
          const target = document.getElementById(expanded ? "products" : "productsGrid");
          if (!expanded || (target && target.getBoundingClientRect().top < 0)) reveal(target);
        }}>
        {expanded ? t("landing.fewer_packs", "Show fewer packs") : t("landing.all_packs", "View all 6 packs")} <Arrow down />
      </button>
      <div className="pack-guide">
        <button type="button" aria-expanded={!!usage} aria-controls="pack-usage" onClick={(event) => {
          if (!usage && event.currentTarget.getBoundingClientRect().bottom + 410 > window.innerHeight) {
            reveal(event.currentTarget);
          }
          setUsage(!usage);
        }}>
          {t("landing.pack_usage", "What can I do with my credits?")} <Arrow down />
        </button>
        <div id="pack-usage" className="pack-fold" data-open={!!usage} inert={!usage}>
          <div>{usage !== null && <Usage />}</div>
        </div>
      </div>
    </section>
  );
}
