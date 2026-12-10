"use client";

const TABS = [
  { href: "/policies/policies", label: "Review" },
  { href: "/policies/privacy-policy", label: "Privacy Policy" },
  { href: "/policies/terms-of-service", label: "Terms of Service" },
  { href: "/policies/refund-policy", label: "Refund Policy", active: true },
  { href: "/policies/faq", label: "Frequently Asked Questions" },
];

export function RefundPolicyLegalNavWrapper({ ready }: { ready: boolean }) {
  return (
    <div className="legal-nav-wrapper">
      <nav className="legal-tabs-container" aria-label="Legal documents">
        {TABS.map((tab) =>
          tab.active ? (
            <button
              key={tab.href}
              type="button"
              className="tab-link active"
              aria-current="page"
              disabled={!ready}
            >
              {tab.label}
            </button>
          ) : (
            <a key={tab.href} href={tab.href}>
              <button type="button" className="tab-link" disabled={!ready}>
                {tab.label}
              </button>
            </a>
          ),
        )}
      </nav>
    </div>
  );
}
