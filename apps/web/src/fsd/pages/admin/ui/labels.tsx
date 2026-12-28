"use client";
import {
  useWords,
  type TicketPriority,
  type TicketStatus,
} from "@/features/admin";
import { Badge } from "@/widgets/admin";

const PAYMENT_TONES: Readonly<Record<string, "good" | "warn" | "bad" | "calm">> =
  {
    APPROVED: "good",
    CONFIRMING: "warn",
    PARTIALLY_PAID: "warn",
    DECLINED: "bad",
  };

export const PAYMENT_STATUSES = [
  "PENDING",
  "WAITING",
  "CONFIRMING",
  "PARTIALLY_PAID",
  "APPROVED",
  "DECLINED",
] as const;
export const TICKET_STATUSES: readonly TicketStatus[] = [
  "OPEN",
  "IN_PROGRESS",
  "CLOSED",
];
export const PRIORITIES: readonly TicketPriority[] = ["LOW", "MEDIUM", "HIGH"];

export function PaymentStatus({ status }: { status: string }) {
  const w = useWords();
  return (
    <Badge tone={PAYMENT_TONES[status] ?? "calm"}>{w(`pay_${status}`)}</Badge>
  );
}

export function TicketBadge({ status }: { status: TicketStatus }) {
  const w = useWords();
  return (
    <Badge
      tone={
        status === "OPEN" ? "warn" : status === "CLOSED" ? "calm" : "good"
      }
    >
      {w(`ticket_${status}`)}
    </Badge>
  );
}
