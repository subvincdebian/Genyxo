import { isSiteLanguage } from "@/shared/config/site";

const worker = (page: string) => `const CACHE = "genyxo-offline";
const PAGE = ${JSON.stringify(page)};
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request(PAGE, { cache: "reload" }))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const keep = new URL(PAGE, self.location.origin).href;
    for (const request of await cache.keys()) if (request.url !== keep) await cache.delete(request);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
  })());
});
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET") return;
  event.respondWith((async () => {
    try {
      return (await event.preloadResponse) || (await fetch(event.request));
    } catch {
      return (await caches.match(PAGE)) || Response.error();
    }
  })());
});
`;

export function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get("lang") ?? "";
  const language = isSiteLanguage(requested) ? requested : "en";
  return new Response(worker(`/offline.html?lang=${language}`), {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
