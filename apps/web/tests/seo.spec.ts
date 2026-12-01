import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";
import { faqEntries } from "../src/fsd/widgets/faq/model/faq-structured-data";

// Search-engine surface: what crawlers may index, canonical URLs, structured
// data that matches the visible page, and the anonymous landing funnel.

test("robots.txt keeps private pages out and points at the sitemap", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Sitemap: https://genyxo.com/sitemap.xml");
  for (const path of ["/api/", "/admin", "/dashboard", "/profile", "/c/", "/share/"]) {
    expect(robots).toContain(`Disallow: ${path}`);
  }
});

test("the sitemap lists only clean public URLs", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  expect(urls).toContain("https://genyxo.com/");
  expect(urls).toContain("https://genyxo.com/policies/faq");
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

test("every FAQ answer in the structured data is visible on the page", async ({ page }) => {
  await mockApi(page);
  await page.goto("/policies/faq");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://genyxo.com/policies/faq");
  const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  for (const entry of faqEntries) {
    expect(text).toContain(entry.question);
    expect(text).toContain(entry.answer);
  }
  const data = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(data.some(json => json.includes('"FAQPage"'))).toBe(true);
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
