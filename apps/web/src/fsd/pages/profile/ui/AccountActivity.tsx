"use client";
import {
  BillingInformation,
  CreditPurchases,
  PaymentMethods,
} from "./AccountBillingDetails";
import { Select } from "@/shared/ui/Select";
import { useId, useState } from "react";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import {
  useAccountResource,
  type Account,
  type Affiliate,
} from "../model/account";
import { AnimatedNumber } from "@/shared/ui/AnimatedNumber";
import type { UsageReport } from "../model/account-data";
import { AccountTransactions } from "./AccountTransactions";
import { Action, Section, State, useAccountText } from "./account-ui";
import styles from "./ProfilePage.module.css";

export function AccountBilling({ account }: { account: Account }) {
  const { text, lang } = useAccountText();
  const number = (value: number) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(value);
  return (
    <>
      <div className={styles.balanceCard}>
        <div>
          <span className={styles.eyebrow}>
            {text("available_balance", "AVAILABLE BALANCE")}
          </span>
          <div className={styles.balanceValue}>
            {number(Number(account.credits))}
            <span>{text("credits", "credits")}</span>
          </div>
          <p>
            {text(
              "balance_help",
              "One balance. Every model. Ready when you are.",
            )}
          </p>
        </div>
        <a className={`${styles.button} ${styles.primary}`} href="/#products">
          <WorkspaceIcon name="plus" size={17} />
          {text("buy_credits", "Buy credits")}
        </a>
        <span className={styles.balanceDecoration} aria-hidden="true">
          <WorkspaceIcon name="gem" size={112} />
        </span>
      </div>
      <CreditPurchases />
      <AccountTransactions />
      <BillingInformation account={account} />
      <PaymentMethods />
      <p className={styles.footnote}>
        <WorkspaceIcon name="lock" size={16} />
        {text(
          "payment_help",
          "Payment details are handled at checkout. Genyxo doesn’t store your card details.",
        )}
      </p>
    </>
  );
}

export function UsageChart({
  usage,
}: {
  usage: Pick<UsageReport, "days" | "totalCredits">;
}) {
  const { text, lang } = useAccountText();
  const id = useId();
  const [active, setActive] = useState(usage.days.length - 1);
  const [hovering, setHovering] = useState(false);
  const [metric, setMetric] = useState<"credits" | "requests">(
    usage.totalCredits ? "credits" : "requests",
  );
  const unit =
    metric === "credits"
      ? text("credits", "credits")
      : text("requests", "requests");
  const max = Math.max(1, ...usage.days.map((day) => day[metric]));
  const x = (index: number) =>
    52 + (index / Math.max(1, usage.days.length - 1)) * 736;
  const y = (credits: number) => 184 - (credits / max) * 160;
  const line = usage.days
    .map((day, index) => `${index ? "L" : "M"} ${x(index)} ${y(day[metric])}`)
    .join(" ");
  const selected = usage.days[active];
  const date = (value: string) =>
    new Intl.DateTimeFormat(lang, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${value}T00:00:00Z`));
  return (
    <div className={styles.chart} style={{ position: "relative" }}>
      <div className={styles.chartMetric}>
        <Select
          aria-label={text("chart_metric", "Chart metric")}
          value={metric}
          onChange={(event) =>
            setMetric(event.target.value as "credits" | "requests")
          }
        >
          <option value="credits">{text("credits", "Credits")}</option>
          <option value="requests">{text("ai_requests", "AI requests")}</option>
        </Select>
      </div>
      <div className={styles.chartReadout} aria-live="polite">
        <span>{date(selected.date)}</span>
        <strong>
          {new Intl.NumberFormat(lang).format(selected[metric])}{" "}
          <small>{unit}</small>
        </strong>
      </div>
      <svg
        viewBox="0 0 800 210"
        role="group"
        tabIndex={0}
        aria-label={`${text("credit_usage", "Credit usage")}. ${date(selected.date)}: ${selected[metric]} ${unit}`}
        onFocus={() => setHovering(true)}
        onBlur={() => setHovering(false)}
        onPointerLeave={() => setHovering(false)}
        onKeyDown={(event) => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            setHovering(true);
            setActive((old) =>
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? usage.days.length - 1
                  : Math.max(
                      0,
                      Math.min(
                        usage.days.length - 1,
                        old + (event.key === "ArrowRight" ? 1 : -1),
                      ),
                    ),
            );
          }
        }}
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".22" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
          <g key={fraction}>
            <line
              x1="52"
              x2="788"
              y1={y(max * fraction)}
              y2={y(max * fraction)}
              className={styles.chartGrid}
            />
            <text
              x="42"
              y={y(max * fraction) + 4}
              textAnchor="end"
              fill="var(--gx-muted)"
              fontSize="10"
            >
              {new Intl.NumberFormat(lang, {
                maximumFractionDigits: 2,
                notation: "compact",
              }).format(max * fraction)}
            </text>
          </g>
        ))}
        <path d={`${line} L 788 184 L 52 184 Z`} fill={`url(#${id})`} />
        <path
          d={line}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          vectorEffect="non-scaling-stroke"
          className={styles.chartLine}
        />
        <line
          x1={x(active)}
          x2={x(active)}
          y1="20"
          y2="184"
          stroke="currentColor"
          strokeOpacity=".3"
          strokeDasharray="3 4"
        />
        <circle
          cx={x(active)}
          cy={y(selected[metric])}
          r="4"
          fill="currentColor"
        />
        {usage.days.map((day, index) => (
          <rect
            key={day.date}
            x={x(index) - 388 / Math.max(1, usage.days.length - 1)}
            y="0"
            width={776 / Math.max(1, usage.days.length - 1)}
            height="210"
            fill="transparent"
            onPointerEnter={() => {
              setActive(index);
              setHovering(true);
            }}
            onPointerDown={() => {
              setActive(index);
              setHovering(true);
            }}
          />
        ))}
      </svg>
      <div className={styles.chartDates}>
        <span>{date(usage.days[0].date)}</span>
        <span>{date(usage.days.at(-1)!.date)}</span>
      </div>
      {hovering && (
        <div
          role="tooltip"
          className={styles.chartTooltip}
          style={{
            left: `${Math.max(14, Math.min(86, (x(active) / 800) * 100))}%`,
          }}
        >
          {date(selected.date)}
          <strong>
            {new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(
              selected[metric],
            )}{" "}
            {unit}
          </strong>
        </div>
      )}
    </div>
  );
}

export function AccountReferrals() {
  const { text, lang } = useAccountText();
  const resource = useAccountResource<Affiliate>("profile/affiliate");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  async function copy() {
    if (!resource.data) return;
    try {
      await navigator.clipboard.writeText(resource.data.referralLink);
      setCopied(true);
      setError("");
    } catch {
      setError(text("copy_error", "Select the link and copy it manually."));
    }
  }
  return (
    <State
      loading={resource.loading}
      error={resource.error}
      retry={resource.refresh}
    >
      {resource.data && (
        <>
          <div className={styles.referralHero}>
            <span className={styles.referralArt} aria-hidden="true">
              <WorkspaceIcon name="branch" size={42} />
            </span>
            <h2>
              {text("referral_heading", "Good things are better shared.")}
            </h2>
            <p>
              {text(
                "referral_intro",
                "Invite someone to Genyxo with your personal link.",
              )}
            </p>
          </div>
          <div className={styles.referralStats}>
            <div>
              <span>{text("referral_balance", "Referral balance")}</span>
              <strong>
                <AnimatedNumber
                  value={Number(resource.data.balance)}
                  locale={lang}
                  currency="USD"
                />
              </strong>
            </div>
            <div>
              <span>{text("people_invited", "People invited")}</span>
              <strong>
                <AnimatedNumber
                  value={resource.data.invitedCount}
                  locale={lang}
                />
              </strong>
            </div>
          </div>
          <Section
            title={text("your_link", "Your invitation link")}
            description={text(
              "your_link_help",
              "People who register through this link are credited to you.",
            )}
          >
            <div className={styles.referralLink}>
              <input
                aria-label={text("your_link", "Your invitation link")}
                readOnly
                value={resource.data.referralLink}
                onFocus={(event) => event.currentTarget.select()}
              />
              <Action onClick={() => void copy()}>
                <WorkspaceIcon name={copied ? "check" : "copy"} size={17} />
                {copied
                  ? text("copied", "Copied")
                  : text("copy_link", "Copy link")}
              </Action>
            </div>
            <span className={styles.srOnly} role="status">
              {copied && text("copied", "Copied")}
            </span>
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
          </Section>
          <Section title={text("referral_rewards", "Referral rewards")}>
            <div className={styles.group}>
              <div className={styles.note}>
                <WorkspaceIcon name="info" />
                <p>
                  {text(
                    "referral_reward_help",
                    "Rewards apply to your referral’s first qualifying credit purchase. Your balance updates after payment approval.",
                  )}
                </p>
              </div>
              <div className={styles.note}>
                <WorkspaceIcon name="help" />
                <p>
                  {text(
                    "payout_help",
                    "For payout options and eligibility, contact our support team.",
                  )}{" "}
                  <a href="/support">
                    {text("contact_support", "Contact support")}
                    <WorkspaceIcon name="external" size={14} />
                  </a>
                </p>
              </div>
            </div>
          </Section>
        </>
      )}
    </State>
  );
}
