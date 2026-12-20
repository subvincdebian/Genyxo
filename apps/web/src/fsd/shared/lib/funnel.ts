// First-party funnel counters (backend: analytics module). Anonymous by
// design: an event name and an allow-listed label, no ids, cookies or text.
// Each step counts once per browser session, so counts read as "sessions that
// reached this step". Do Not Track and Global Privacy Control are honoured.
// Events are also pushed to window.dataLayer, so a tag manager can be added
// later without touching the call sites.

export type FunnelEvent =
  | "landing_view" | "story_chapter" | "demo_interact" | "demo_send"
  | "compare_view" | "compare_question" | "free_view" | "pricing_view"
  | "pack_open" | "pack_select" | "pack_checkout" | "cta_click" | "chat_view" | "signup_started";

const ENDPOINT = "/api/analytics/events";
const SEEN_KEY = "gx-funnel-seen";
let queue: { event: FunnelEvent; label: string }[] = [];
let timer = 0;
let listening = false;

function optedOut() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1" || nav.msDoNotTrack === "1" || (window as unknown as { doNotTrack?: string }).doNotTrack === "1";
}

function seen(): Set<string> {
  try { return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) || "[]") as string[]); } catch { return new Set(); }
}

function remember(keys: Set<string>) {
  try { sessionStorage.setItem(SEEN_KEY, JSON.stringify([...keys])); } catch { /* private mode: count again next page */ }
}

function flushFunnel() {
  window.clearTimeout(timer);
  timer = 0;
  if (!queue.length) return;
  const body = JSON.stringify({ events: queue });
  queue = [];
  const blob = new Blob([body], { type: "application/json" });
  if (!navigator.sendBeacon?.(ENDPOINT, blob)) {
    void fetch(ENDPOINT, { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
  }
}

/** Counts a funnel step once per session (per event and label). */
export function track(event: FunnelEvent, label = "") {
  if (typeof window === "undefined") return;
  const dataLayer = (window as unknown as { dataLayer?: unknown[] }).dataLayer;
  if (Array.isArray(dataLayer)) dataLayer.push({ event: `genyxo_${event}`, funnel_label: label || undefined });
  if (optedOut()) return;
  const keys = seen();
  const key = `${event}:${label}`;
  if (keys.has(key)) return;
  keys.add(key);
  remember(keys);
  queue.push({ event, label });
  if (!listening) {
    listening = true;
    addEventListener("pagehide", flushFunnel);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushFunnel(); });
  }
  if (!timer) timer = window.setTimeout(flushFunnel, 1500);
}
