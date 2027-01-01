/**
 * The marketing funnel, in order. Only these events (and, where listed, these
 * labels) are counted; anything else is dropped. Counts are daily aggregates:
 * no user id, IP address, cookie or free text is stored.
 */
const FUNNEL_EVENTS = {
  landing_view: [],
  story_chapter: ["model", "composer", "voice", "plugins"],
  demo_interact: [],
  demo_send: [],
  compare_view: [],
  compare_question: ["explain", "create", "debug"],
  free_view: [],
  pricing_view: [],
  pack_open: [],
  pack_select: ["1", "2", "3", "4", "5", "6"],
  pack_checkout: ["1", "2", "3", "4", "5", "6"],
  cta_click: [
    "hero_chat",
    "hero_credits",
    "nav_chat",
    "demo_window",
    "demo_try",
    "demo_hint",
    "chapter_play",
    "compare_chat",
    "free_chat",
    "pack_buy",
  ],
  chat_view: [],
  signup_started: [],
  signup_completed: ["email", "google", "facebook", "oauth"],
  email_verified: [],
} as const satisfies Record<string, readonly string[]>;

export type FunnelEvent = keyof typeof FUNNEL_EVENTS;
export interface FunnelHit {
  event: FunnelEvent;
  label: string;
}

/** The steps shown in the admin funnel report, from visit to account. */
export const FUNNEL_STEPS: { event: FunnelEvent; label?: string }[] = [
  { event: "landing_view" },
  { event: "story_chapter", label: "model" },
  { event: "story_chapter", label: "composer" },
  { event: "story_chapter", label: "voice" },
  { event: "story_chapter", label: "plugins" },
  { event: "cta_click" },
  { event: "chat_view" },
  { event: "signup_started" },
  { event: "signup_completed" },
  { event: "email_verified" },
];

const MAX_EVENTS = 25;
const SERVER_EVENTS = new Set(["signup_completed", "email_verified"]);

/** Keeps only known events with allowed labels; at most 25 per request. */
export function parseFunnelHits(body: unknown): FunnelHit[] {
  const list =
    body &&
    typeof body === "object" &&
    Array.isArray((body as { events?: unknown }).events)
      ? (body as { events: unknown[] }).events
      : [];
  const hits: FunnelHit[] = [];
  for (const item of list.slice(0, MAX_EVENTS)) {
    if (!item || typeof item !== "object") continue;
    const { event, label } = item as { event?: unknown; label?: unknown };
    if (typeof event !== "string" || !Object.hasOwn(FUNNEL_EVENTS, event))
      continue;
    if (SERVER_EVENTS.has(event)) continue;
    const allowed: readonly string[] = FUNNEL_EVENTS[event as FunnelEvent];
    const value = typeof label === "string" ? label : "";
    if (allowed.length ? !allowed.includes(value) : value !== "") continue;
    hits.push({ event: event as FunnelEvent, label: value });
  }
  return hits;
}
