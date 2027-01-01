import { expect, test } from "@playwright/test";
import { mockApi } from "./fixtures";

const marker = "gx-cookie.eyJzdWIiOjd9.session";

test("a late refusal cannot sign out a newer account", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "gx_session", value: "test-session", httpOnly: true, url: baseURL! }]);
  const next = "gx-cookie.eyJzdWIiOjh9.session";
  await mockApi(page, async (route, path) => {
    if (path !== "/profile") return false;
    await page.evaluate((value) => localStorage.setItem("authToken", value), next);
    await route.fulfill({ status: 401, json: { error: true } });
    return true;
  });
  await page.goto("/sign-in");
  await page.evaluate((value) => localStorage.setItem("authToken", value), marker);
  const refused = page.waitForResponse((response) => response.status() === 401);
  await page.goto("/");
  await (await refused).finished();
  expect(await page.evaluate(() => localStorage.getItem("authToken"))).toBe(next);
});

test("an orphaned cookie marker makes no private requests even after reload", async ({ page }) => {
  const privateRequests: string[] = [];
  await mockApi(page, async (_route, path) => {
    if (/^\/(profile|notifications|chat)(\/|$)/.test(path)) privateRequests.push(path);
    return false;
  });
  await page.goto("/sign-in");
  await page.evaluate((value) => {
    localStorage.setItem("authToken", value);
    localStorage.setItem("userName", "Expired session");
    localStorage.setItem("draft:sample", "keep");
  }, marker);
  await page.goto("/chat");
  await expect(page.locator("#userInput")).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("authToken"))).toBeNull();
  await page.reload();
  await expect(page.locator("#userInput")).toBeVisible();
  await expect(page.locator('a[href="/sign-in"]').first()).toBeVisible();
  expect(privateRequests).toEqual([]);
  expect(await page.evaluate(() => [localStorage.getItem("userName"), localStorage.getItem("draft:sample")])).toEqual([null, "keep"]);
});

for (const status of [200, 401, 500]) {
  test(`profile ${status} only expires the rejected session`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "gx_session", value: "test-session", httpOnly: true, url: baseURL! }]);
    await mockApi(page, async (route, path) => {
      if (path !== "/profile" || status === 200) return false;
      await route.fulfill({ status, json: { error: true } });
      return true;
    });
    await page.goto("/sign-in");
    await page.evaluate((value) => localStorage.setItem("authToken", value), marker);
    const profile = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/profile");
    await page.goto("/");
    expect((await profile).status()).toBe(status);
    const owner = () => page.evaluate(() => localStorage.getItem("authToken"));
    await expect.poll(owner).toBe(status === 401 ? null : marker);
  });
}

for (const path of ["/models", "/pricing"]) {
  test(`provider logos load directly on ${path}`, async ({ page }) => {
    await mockApi(page);
    await page.goto(path);
    const logos = page.locator('img[src*="leonardo-mark"]');
    await expect(logos.first()).toBeAttached();
    for (const image of await logos.all()) {
      await expect(image).toHaveAttribute("src", "/images/leonardo-mark.png");
      await expect(image).toHaveCSS("filter", /brightness\(0\)/);
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
  });
}
