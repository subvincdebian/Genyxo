"use client";
import type { SyntheticEvent } from "react";

/**
 * Legal text. Change it only together with legal review, and move the date
 * below whenever the wording changes: receipts and checkout link here.
 */
export const REFUND_POLICY_UPDATED = "December 3, 2026";

const SECTIONS = [
  { id: "summary", label: "Summary" },
  { id: "automatic", label: "Credits returned automatically" },
  { id: "unused", label: "Refunds of unused credits" },
  { id: "payments", label: "Payment problems" },
  { id: "how", label: "How to request a refund" },
  { id: "delivery", label: "How refunds are paid" },
  { id: "exceptions", label: "What cannot be refunded" },
  { id: "rights", label: "Your legal rights" },
  { id: "changes", label: "Changes and contact" },
];

export function RefundPolicyLayout({
  dispatch,
}: {
  dispatch: (name: string, event: SyntheticEvent<Element>) => unknown;
}) {
  return (
    <div className="privacy-layout">
      <aside className="privacy-sidebar" id="sidebar">
        <nav aria-label="Refund Policy sections">
          <ul>
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  onClick={(event) => dispatch("refund-policy-section", event)}
                >
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <main className="privacy-body">
        <section id="summary">
          <h1>Refund Policy</h1>
          <p>
            <strong>Last updated:</strong> {REFUND_POLICY_UPDATED}
          </p>
          <p>
            This policy explains when you can get your money back for a
            Genyxo credit pack, how to ask for it and how the refund reaches
            you. It is part of our{" "}
            <a href="/policies/terms-of-service">Terms of Service</a>.
          </p>
          <div className="highlight-box">
            <h3>In short</h3>
            <ul>
              <li>
                <strong>Unused credits:</strong> you can ask for a refund of
                the credits still unused from a pack within 14 days of buying
                it.
              </li>
              <li>
                <strong>Used credits:</strong> credits spent on AI requests
                cannot be refunded.
              </li>
              <li>
                <strong>Failed requests:</strong> if a request fails on our
                side, its credits return to your balance automatically.
              </li>
              <li>
                <strong>Payment problems:</strong> if you paid too little, too
                much or too late, we make it right: you get the credits or
                your money back.
              </li>
            </ul>
          </div>
        </section>

        <section id="automatic">
          <h2>
            <i className="fas fa-rotate-left"></i> Credits returned
            automatically
          </h2>
          <p>
            You never pay for a request that did not work. When an AI request
            fails because of an error on our side or at the model provider,
            the credits charged for it go back to your balance straight away. You
            can see these returns as <strong>Refund</strong> entries in your
            transaction history.
          </p>
          <p className="small-note">
            An answer you do not like is not a failed request: the model still
            did the work, so those credits are not returned.
          </p>
        </section>

        <section id="unused">
          <h2>
            <i className="fas fa-coins"></i> Refunds of unused credits
          </h2>
          <p>
            Within <strong>14 days</strong> of buying a credit pack you can
            ask us to refund the credits from that pack you have not used yet.
          </p>
          <div className="info-card">
            <ul>
              <li>
                <strong>Nothing used:</strong> if none of the pack&apos;s
                credits have been spent, you get the full price back.
              </li>
              <li>
                <strong>Partly used:</strong> you get back the share of the
                price that matches the credits left from the pack. For example,
                if 1,500 of 2,000 credits from a $9.99 pack are unused, the
                refund is $7.49.
              </li>
              <li>
                <strong>Order of use:</strong> credits are counted as spent
                from your oldest purchase first.
              </li>
            </ul>
          </div>
          <p>
            When a refund is made, the refunded credits are removed from your
            balance and we issue a credit note against the invoice for that
            purchase.
          </p>
        </section>

        <section id="payments">
          <h2>
            <i className="fas fa-triangle-exclamation"></i> Payment problems
          </h2>
          <div className="relationship-grid">
            <div className="relation-block">
              <h3>You paid too little</h3>
              <p>
                If a payment arrives short (for example, because of network or
                exchange fees), the order shows as partially paid. You can
                send the rest from the same invoice, or ask us to refund what
                arrived.
              </p>
            </div>
            <div className="relation-block">
              <h3>You paid too much</h3>
              <p>
                If more than the invoice amount arrives, contact us. We refund
                the difference, or add it to your balance as credits if you
                prefer.
              </p>
            </div>
            <div className="relation-block">
              <h3>You paid after the invoice expired</h3>
              <p>
                If funds arrive after the payment window closed, we either add
                the credits you paid for or refund the payment, whichever you
                choose.
              </p>
            </div>
            <div className="relation-block">
              <h3>You were charged twice</h3>
              <p>
                If you paid two invoices for the same purchase by mistake, we
                refund the second payment in full, provided its credits are
                unused.
              </p>
            </div>
          </div>
        </section>

        <section id="how">
          <h2>
            <i className="fas fa-envelope-open-text"></i> How to request a
            refund
          </h2>
          <ol>
            <li>
              Write to{" "}
              <a href="mailto:info@genyxo.com?subject=Refund%20request">
                info@genyxo.com
              </a>{" "}
              or open a request from the <a href="/support">Help Center</a>,
              using the email address of your Genyxo account.
            </li>
            <li>
              Include the receipt or invoice number (for example GX-000123 or
              GX-2026-000045) and a short reason. You will find both in your
              receipt email and under Profile → Billing.
            </li>
            <li>
              For a cryptocurrency refund, give the wallet address and network
              where you want to receive it.
            </li>
          </ol>
          <p>
            We reply within <strong>2 business days</strong> and send an
            approved refund within <strong>10 business days</strong>. We may
            ask you to confirm the request from your account to make sure the
            money goes to the right person.
          </p>
        </section>

        <section id="delivery">
          <h2>
            <i className="fas fa-wallet"></i> How refunds are paid
          </h2>
          <ul>
            <li>
              <strong>Cryptocurrency payments:</strong> refunded in the same
              cryptocurrency, or in USDT on a network we agree on, to the
              wallet you give us. The amount is the refund in US dollars,
              converted at the exchange rate on the day we send it. The network
              fee for sending it is deducted from the amount.
            </li>
            <li>
              <strong>Card payments</strong> made through our payment
              partner&apos;s card option: refunded through that partner where
              it supports refunds, otherwise as a cryptocurrency refund as
              above.
            </li>
            <li>
              <strong>Credits instead of money:</strong> if you prefer, we can
              add the refund to your balance as credits instead.
            </li>
          </ul>
          <p className="small-note">
            Cryptocurrency transfers cannot be reversed. Check the wallet
            address and network carefully: we are not responsible for a refund
            sent to an address you gave us by mistake.
          </p>
        </section>

        <section id="exceptions">
          <h2>
            <i className="fas fa-ban"></i> What cannot be refunded
          </h2>
          <ul>
            <li>Credits already spent on AI requests.</li>
            <li>Requests made more than 14 days after the purchase.</li>
            <li>
              Bonus, referral and promotional credits, and credits added by our
              team as a goodwill gesture.
            </li>
            <li>
              Purchases on accounts closed for fraud, abuse or a breach of our
              Terms of Service.
            </li>
          </ul>
          <p>
            Before opening a dispute or chargeback with your payment provider,
            please contact us: most problems are solved faster directly.
          </p>
        </section>

        <section id="rights" className="legal-section">
          <h2>
            <i className="fas fa-scale-balanced"></i> Your legal rights
          </h2>
          <p>
            Nothing in this policy limits rights you have under the consumer
            law of the country where you live. Where that law gives you more,
            for example a longer period or a remedy when the service does not
            work as described, it applies in addition to this policy.
          </p>
        </section>

        <section id="changes" className="legal-section">
          <h2>
            <i className="fas fa-info-circle"></i> Changes and contact
          </h2>
          <p>
            We may update this policy. A purchase is covered by the version in
            force on the day you made it. When we change it, we update the
            date at the top of this page.
          </p>
          <div className="about-footer-box">
            <h3>Questions about a payment?</h3>
            <p>
              Quote your receipt or invoice number and we will look into it.
            </p>
            <div className="contact-links">
              <a href="mailto:info@genyxo.com">Email Support</a>
              <a href="/support">Help Center</a>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
