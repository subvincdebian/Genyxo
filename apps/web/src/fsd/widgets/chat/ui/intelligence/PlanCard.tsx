"use client";
import { useLanguage } from "@/shared/i18n";

export type PlanStep = { title: string; status: "pending" | "active" | "done" | "skipped" | "blocked"; note?: string };

const SIGNS: Partial<Record<PlanStep["status"], string>> = {
  done: "m6.5 12.5 3.6 3.6 7.4-8",
  skipped: "M7 12h10",
  blocked: "M9.5 8v8M14.5 8v8",
};

export function PlanCard({ plan }: { plan: PlanStep[] }) {
  const { t } = useLanguage();
  return (
    <section className="gx-plan" aria-label={t("chat.plan.title", "Plan")}>
      <ol>
        {plan.map((step, index) => {
          const note = step.note || (step.status === "blocked" ? t("chat.plan.waiting", "Waiting for you") : "");
          return (
            <li key={index} data-status={step.status} aria-current={step.status === "active" ? "step" : undefined}>
              <span className="gx-plan-mark" aria-hidden="true">
                {SIGNS[step.status] && (
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d={SIGNS[step.status]} />
                  </svg>
                )}
              </span>
              <span className="gx-plan-copy">
                <span>{step.title}</span>
                {note && <small>{note}</small>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
