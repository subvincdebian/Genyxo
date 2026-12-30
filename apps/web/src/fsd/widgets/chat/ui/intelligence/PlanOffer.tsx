"use client";
import { useContext } from "react";
import { donePlanSteps, lastPlan, readPlanSteps } from "@/features/conversation/model/plan";
import { conversationKey, useConversationStore } from "@/features/conversation/model/conversation-store";
import { useLanguage } from "@/shared/i18n";
import { AnswerId } from "../../model/answer-context";
import { PlanCard } from "./PlanCard";

const useMessages = () => useConversationStore((state) => state.messagesByConversation[conversationKey(state.activeConversationId)]);

export function OfferedPlan({ source }: { source: string }) {
  const id = useContext(AnswerId);
  const messages = useMessages();
  const next = messages?.slice(messages.findIndex((message) => message.id === id) + 1).find((message) => message.role === "assistant");
  const steps = readPlanSteps(source);
  if (!steps.length || (id && next && donePlanSteps(next.content) >= 0)) return null;
  return <PlanCard plan={steps.map((title) => ({ title, status: "pending" }))} />;
}

export function FollowedPlan({ id, content, live }: { id: string; content: string; live: boolean }) {
  const messages = useMessages();
  const done = donePlanSteps(content);
  if (done < 0) return null;
  const before = messages?.slice(0, Math.max(0, messages.findIndex((message) => message.id === id))) ?? [];
  const steps = before.map((message) => (message.role === "assistant" ? lastPlan(message.content) : [])).findLast((found) => found.length > 0);
  if (!steps) return null;
  return <PlanCard plan={steps.map((title, index) => ({ title, status: index < done ? "done" : live && index === done ? "active" : "pending" }))} />;
}

export function PlanOffer({ onStart, onChange }: { onStart: (text: string) => void; onChange: (text: string) => void }) {
  const { t } = useLanguage();
  return (
    <div className="gx-plan-offer">
      <button type="button" data-primary="" onClick={() => onStart(t("chat.plan.start_message", "Start working on the plan."))}>
        {t("chat.plan.start", "Start on the plan")}
      </button>
      <button type="button" onClick={() => onChange(`${t("chat.plan.change_message", "Change the plan:")} `)}>
        {t("chat.plan.change", "Change the plan")}
      </button>
    </div>
  );
}
