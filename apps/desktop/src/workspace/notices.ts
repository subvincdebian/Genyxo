import type { NoticeKind, RemoteNotice } from "./account-records";
import { api } from "./api";
import { chime } from "./audio";
import { interactions } from "./interactions";
import { ownSettings, withinSpans, type NoticeKindId } from "./own-settings";

const seenKey = "genyxo.desktop.last-notice.v1";
const every = 60_000;
const categories: Readonly<Record<NoticeKind, NoticeKindId | null>> = {
  scheduled: "scheduled",
  support: "support",
  billing: "billing",
  security: "security",
  other: null,
};
const listeners = new Set<(notice: RemoteNotice) => void>();
export function onNotice(listener: (notice: RemoteNotice) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function announce(
  kind: NoticeKindId | "test",
  title: string,
  body: string,
) {
  const { categories: chosen, sound } = interactions().notifications;
  const own = ownSettings();
  if (kind === "test") {
    await api.notify(title, body);
    if (sound) await chime(own.tone, own.ownTone?.data);
    return;
  }
  if (document.hasFocus()) return;
  if (
    own.quietNotices &&
    !own.loud.includes(kind) &&
    withinSpans(own.quietSpans, new Date())
  )
    return;
  const banner =
    kind === "asks" || kind === "tasks" ? own.banner[kind] : chosen[kind].push;
  if (own.flash.includes(kind)) void api.flash().catch(() => {});
  if (banner) await api.notify(title, body);
  if (banner && sound && !own.silent.includes(kind))
    await chime(own.tone, own.ownTone?.data);
}

async function check() {
  const { items } = await api.notices();
  const newest = Math.max(0, ...items.map(({ id }) => id));
  const saved = localStorage.getItem(seenKey);
  const seen = Number(saved);
  if (newest <= seen && saved !== null) return;
  localStorage.setItem(seenKey, String(newest));
  if (saved === null) return;
  for (const notice of items.filter(({ id }) => id > seen).reverse()) {
    for (const listener of listeners) listener(notice);
    const category = categories[notice.kind];
    if (category)
      await announce(category, notice.name, notice.message || notice.title);
  }
}

export function watchNotices() {
  const look = () => void check().catch(() => {});
  look();
  const timer = setInterval(look, every);
  window.addEventListener("online", look);
  return () => {
    clearInterval(timer);
    window.removeEventListener("online", look);
  };
}
