const ALLOWED_PAYMENT_HOSTS = new Set([
  "checkout.stripe.com",
  "billing.stripe.com",
  "pay.stripe.com",
  "invoice.stripe.com",
]);

export function isSafePaymentRedirectUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const parsed = new URL(rawUrl, typeof window !== "undefined" ? window.location.origin : "https://genyxo.com");
    if (parsed.protocol !== "https:") {
      if (
        typeof window !== "undefined" &&
        parsed.origin === window.location.origin
      ) {
        return true;
      }
      return false;
    }
    if (typeof window !== "undefined" && parsed.origin === window.location.origin) {
      return true;
    }
    return ALLOWED_PAYMENT_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
