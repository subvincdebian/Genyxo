"use client";
import { useState } from "react";

import { CREDIT_PACKS } from "@/entities/credit-pack/model/packs";
import { openCheckoutPage } from "@/shared/lib/checkout-transition";
import { Localized, useLanguage } from "@/shared/i18n";

export function HomeProducts() {
  const [expanded, setExpanded] = useState(false);
  const { lang, t } = useLanguage();
  return (
    <section className="products" id="products">
      <div className="container">
        <Localized
          as="h2"
          translationKey="products_title"
          className="section-title"
          data-i18n="products_title"
        >
          {"Credits packages"}
        </Localized>
        <div
          className={`products-grid${expanded ? " gx-packs-expanded" : ""}`}
          id="productsGrid"
        >
          {CREDIT_PACKS.map((pack) => (
            <article
              key={pack.id}
              className={`product-card${pack.popular ? " product-card-popular" : ""}`}
            >
              <div className="product-info">
                <h3 className="product-name">{pack.name}</h3>
                <p className="product-price">
                  ${pack.price.toFixed(2)}
                </p>
                <p className="product-features">
                  {pack.credits.toLocaleString(lang)}{" "}
                  {t("workspace.credits", "credits")}
                </p>
                <a
                  href={`/checkout?pack=${pack.id}`}
                  className="buy-btn"
                  onClick={(event) => {
                    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    openCheckoutPage(pack.id, event.currentTarget);
                  }}
                >
                  {t("buy_now", "Get credits")}
                </a>
              </div>
            </article>
          ))}
        </div>
        <button
          className="gx-view-packs"
          type="button"
          aria-expanded={expanded}
          aria-controls="productsGrid"
          onClick={() => setExpanded((value) => !value)}
        >
          {t(expanded ? "landing.fewer_packs" : "landing.all_packs")}
          <span aria-hidden="true">{expanded ? "−" : "+"}</span>
        </button>
      </div>
    </section>
  );
}
