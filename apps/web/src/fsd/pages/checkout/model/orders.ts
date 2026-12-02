// Buyer-side view of NOWPayments orders (GET /payment/orders/*).
export type OrderStatus =
  | "PENDING"
  | "WAITING"
  | "CONFIRMING"
  | "PARTIALLY_PAID"
  | "APPROVED"
  | "DECLINED";

export interface Order {
  readonly id: number;
  readonly status: OrderStatus;
  readonly packId: number | null;
  readonly amount: number;
  readonly credits: number;
  readonly createdAt: string;
  readonly invoiceUrl: string | null;
  readonly balance: number | null;
}

export type OrderResult =
  | { readonly kind: "ok"; readonly order: Order }
  | { readonly kind: "signed-out" }
  | { readonly kind: "missing" }
  | { readonly kind: "error" };

export function readToken(): string | null {
  try {
    return localStorage.getItem("authToken");
  } catch {
    return null;
  }
}

function authHeaders(): HeadersInit | null {
  const token = readToken();
  return token ? { Authorization: `Bearer ${token}` } : null;
}

/** Only send the buyer to an https NOWPayments page (or a local test page). */
export function safeInvoiceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost") ? url.href : null;
  } catch {
    return null;
  }
}

function parseOrder(value: unknown): Order | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (typeof data.id !== "number" || typeof data.status !== "string") return null;
  return {
    id: data.id,
    status: data.status as OrderStatus,
    packId: typeof data.packId === "number" ? data.packId : null,
    amount: Number(data.amount) || 0,
    credits: Number(data.credits) || 0,
    createdAt: typeof data.createdAt === "string" ? data.createdAt : new Date().toISOString(),
    invoiceUrl: safeInvoiceUrl(data.invoiceUrl),
    balance: typeof data.balance === "number" ? data.balance : null,
  };
}

async function getJson(path: string, signal?: AbortSignal): Promise<{ status: number; data: unknown } | null> {
  const headers = authHeaders();
  if (!headers) return { status: 401, data: null };
  try {
    const response = await fetch(`/api/payment/${path}`, { headers, credentials: "same-origin", cache: "no-store", signal });
    return { status: response.status, data: await response.json().catch(() => null) };
  } catch {
    return null;
  }
}

export async function fetchOrder(id: number, signal?: AbortSignal): Promise<OrderResult> {
  const result = await getJson(`orders/${encodeURIComponent(String(id))}`, signal);
  if (!result) return { kind: "error" };
  if (result.status === 401) return { kind: "signed-out" };
  if (result.status === 404 || result.status === 400) return { kind: "missing" };
  const order = result.status === 200 ? parseOrder(result.data) : null;
  return order ? { kind: "ok", order } : { kind: "error" };
}

export async function fetchOpenOrder(signal?: AbortSignal): Promise<Order | null> {
  const result = await getJson("orders/open", signal);
  if (!result || result.status !== 200) return null;
  return parseOrder((result.data as { order?: unknown } | null)?.order);
}

export const OPEN_STATUSES: readonly OrderStatus[] = ["PENDING", "WAITING", "PARTIALLY_PAID"];

export function parseOrderId(value: string | null): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
