import { API_BASE_URL } from "@/shared/config";
import type { Upload } from "@/shared/ui/SupportFiles";

export type TicketPriority = "LOW" | "MEDIUM" | "HIGH";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "CLOSED";

export interface TicketSummary {
  id: number;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  createdAt: string;
  updatedAt: string | null;
}

export interface TicketPage {
  items: TicketSummary[];
  next: number | null;
}

export interface TicketMessage {
  id: number;
  author: "user" | "staff";
  body: string;
  createdAt: string;
  files: { id: string; name: string }[];
}

export interface Conversation extends TicketSummary {
  messages: TicketMessage[];
}

export interface NewTicket {
  subject: string;
  message: string;
  priority: TicketPriority;
  files?: Upload[];
}

export class SupportError extends Error {
  constructor(readonly status: number) {
    super("Support request failed");
  }
}

async function call(path: string, signal?: AbortSignal, body?: unknown) {
  const token = localStorage.getItem("authToken") ?? "";
  const response = await fetch(`${API_BASE_URL}/support/${path}`, {
    method: body === undefined ? "GET" : "POST",
    signal,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new SupportError(response.status);
  return response;
}

export async function getTickets(
  filters: { q: string; status: string },
  before: number | null,
  signal: AbortSignal,
) {
  const query = new URLSearchParams();
  if (filters.q) query.set("q", filters.q);
  if (filters.status) query.set("status", filters.status);
  if (before) query.set("before", String(before));
  const response = await call(`tickets?${query}`, signal);
  return (await response.json()) as TicketPage;
}

export async function getConversation(id: number, signal: AbortSignal) {
  return (await (await call(`tickets/${id}`, signal)).json()) as Conversation;
}

export async function createTicket(ticket: NewTicket) {
  await call("create", undefined, ticket);
}

export async function sendReply(id: number, message: string, files: Upload[]) {
  const response = await call(`tickets/${id}/messages`, undefined, {
    message,
    files,
  });
  return (await response.json()) as Conversation;
}

export async function setTicketOpen(id: number, open: boolean) {
  const response = await call(
    `tickets/${id}/${open ? "reopen" : "close"}`,
    undefined,
    {},
  );
  return (await response.json()) as Conversation;
}

export async function saveFile(id: string, name: string) {
  const response = await call(`files/${id}`);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
