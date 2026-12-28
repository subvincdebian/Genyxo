export const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL || "http://localhost:3000";
const INTERNAL_TOKEN = process.env.INTERNAL_WORKER_TOKEN || "";

export function internalHeaders(
  idempotencyKey?: string,
): Record<string, string> {
  return {
    "Content-Type": "application/json",
    ...(INTERNAL_TOKEN ? { "x-worker-token": INTERNAL_TOKEN } : {}),
    ...(idempotencyKey ? { "x-idempotency-key": idempotencyKey } : {}),
  };
}

export async function report(
  route: string,
  idempotencyKey: string,
  body: unknown,
): Promise<void> {
  const response = await fetch(`${BACKEND_URL}/internal/workers/${route}`, {
    method: "POST",
    headers: internalHeaders(idempotencyKey),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new Error(`Report to ${route} failed (${response.status})`);
}
