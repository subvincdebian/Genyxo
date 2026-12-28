import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";
import { SITE_LANGUAGES, localizedPath } from "../src/fsd/shared/config/site";

// Search-engine surface: what crawlers may index, canonical URLs, structured
// data that matches the visible page, and the anonymous landing funnel.

test("robots.txt points at the sitemap and leaves noindex pages crawlable", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Sitemap: https://genyxo.com/sitemap.xml");
  expect(robots).toContain("Disallow: /api/");
  for (const path of ["/profile", "/c/", "/share/"]) expect(robots).not.toContain(`Disallow: ${path}`);
  expect(robots).not.toMatch(/admin|dashboard/);
});

test("the sitemap lists only clean public URLs", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  expect(urls).toContain("https://genyxo.com/");
  expect(urls).toContain("https://genyxo.com/policies/faq");
  for (const path of ["/pricing", "/models", "/download", "/changelog"]) {
    for (const language of SITE_LANGUAGES) expect(urls).toContain(`https://genyxo.com${localizedPath(language, path)}`);
  }
  expect(new Set(urls).size).toBe(urls.length);
  for (const url of urls) {
    expect(url).toMatch(/^https:\/\/genyxo\.com\//);
    expect(url).not.toMatch(/\.html$|\/admin|\/dashboard|\/profile/);
  }
});

test("the home page declares its canonical URL and structured data", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://genyxo.com");
  await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute("content", /^https:\/\/genyxo\.com\//);
  await expect(page.locator("h1")).toHaveCount(1);
  const graph = JSON.parse(await page.locator('script[type="application/ld+json"]').first().textContent() ?? "{}")["@graph"] as { "@type": string }[];
  expect(graph.map(node => node["@type"])).toEqual(expect.arrayContaining(["Organization", "WebSite", "WebApplication"]));
});

test("every FAQ answer in the structured data is on the page", async ({ page }) => {
  await mockApi(page);
  await page.goto("/policies/faq");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://genyxo.com/policies/faq");
  const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
  const faq = scripts
    .flatMap((json) => JSON.parse(json)["@graph"] as { "@type": string; mainEntity?: { name: string; acceptedAnswer: { text: string } }[] }[])
    .find((node) => node["@type"] === "FAQPage");
  expect(faq?.mainEntity?.length).toBeGreaterThan(5);
  const text = (await page.locator("main").evaluate((main) => main.textContent ?? "")).replace(/\s+/g, " ");
  for (const entry of faq?.mainEntity ?? []) {
    expect(text).toContain(entry.name);
    expect(text).toContain(entry.acceptedAnswer.text);
  }
});

for (const path of ["/", "/pricing", "/models", "/download", "/changelog", "/policies/faq"])
  test(`${path} is served in five languages that point at each other`, async ({ request }) => {
    const titles = new Set<string>();
    for (const language of SITE_LANGUAGES) {
      const own = localizedPath(language, path);
      const response = await request.get(own, { headers: { "Accept-Language": "fr" }, maxRedirects: 0 });
      expect(response.status()).toBe(200);
      const html = await response.text();
      const address = `https://genyxo.com${own === "/" ? "" : own}`;
      expect(html).toContain(`<link rel="canonical" href="${address}"/>`);
      for (const other of [...SITE_LANGUAGES, "x-default"]) expect(html.toLowerCase()).toContain(`hreflang="${other}"`);
      expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
      titles.add(/<title>([^<]*)/.exec(html)?.[1] ?? "");
    }
    expect(titles.size).toBe(SITE_LANGUAGES.length);
  });

test("a language page keeps its language and offers the visitor's own quietly", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: "uk-UA", baseURL });
  const page = await context.newPage();
  await mockApi(page);
  await page.goto("/pricing");
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByRole("link", { name: "Читати українською" }).click();
  await expect(page).toHaveURL(/\/uk\/pricing$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await context.close();
});

test("an unknown address answers 404 and stays out of the index", async ({ request }) => {
  const response = await request.get("/no-such-page");
  expect(response.status()).toBe(404);
  expect(await response.text()).toContain('content="noindex"');
});

test("feeds and app files are served", async ({ request }) => {
  const feed = await request.get("/changelog/feed.xml");
  expect(feed.status()).toBe(200);
  expect(await feed.text()).toContain("<rss");
  expect((await request.get("/favicon.ico")).status()).toBe(200);
  expect(await (await request.get("/llms.txt")).text()).toContain("genyxo.com/pricing");
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.shortcuts.length).toBeGreaterThan(0);
  for (const file of [...manifest.icons, ...manifest.screenshots]) expect((await request.get(file.src)).status()).toBe(200);
});

test.describe("without a connection", () => {
  test.use({ serviceWorkers: "allow" });
  test("a page that cannot load says so in the chosen language", async ({ page, context }) => {
    await page.addInitScript(() => localStorage.setItem("appLang", "de"));
    await page.goto("/sign-in");
    await expect
      .poll(() => page.evaluate(async () => (await caches.keys()).includes("genyxo-offline") && Boolean((await navigator.serviceWorker.getRegistration())?.active)), { timeout: 15000 })
      .toBe(true);
    await page.reload();
    await context.setOffline(true);
    await page.goto("/pricing");
    await expect(page.getByRole("heading", { name: "Keine Verbindung" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Erneut versuchen" })).toBeVisible();
  });
});

test("the landing funnel reports anonymous steps once per session", async ({ page }) => {
  const sent: { event: string; label: string }[] = [];
  await mockApi(page, async (route, path) => {
    if (path !== "/analytics/events") return false;
    sent.push(...(JSON.parse(route.request().postData() ?? "{}").events ?? []));
    await route.fulfill({ status: 204 });
    return true;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect.poll(() => sent.map(hit => hit.event)).toContain("landing_view");
  await page.locator("#compare").scrollIntoViewIfNeeded();
  await expect.poll(() => sent.map(hit => hit.event)).toContain("compare_view");
  await page.reload();
  await page.locator("#compare").scrollIntoViewIfNeeded();
  await page.waitForTimeout(2000);
  expect(sent.filter(hit => hit.event === "landing_view")).toHaveLength(1);
  for (const hit of sent) expect(Object.keys(hit).sort()).toEqual(["event", "label"]);
});
