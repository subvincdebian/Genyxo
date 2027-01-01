import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

for (const width of [390, 1440]) {
  test("guest login preserves the return URL at " + width, async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/?source=home&view=all#products");
    await page.locator("#loginBtn").click();
    await expect(page.locator(".gx-auth-submit")).toBeEnabled();
    const url = new URL(page.url());
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("next")).toBe("/?source=home&view=all#products");
    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  });
}

test("support sends guests to sign-in with a return path", async ({ page }) => {
  await mockApi(page);
  await page.goto("/support");
  await page.locator('a[href="/sign-in?next=%2Fsupport"]').last().click();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsupport$/);
});

test("support opens every FAQ topic and returns focus", async ({ page }) => {
  await mockApi(page);
  await authenticate(page);
  await page.goto("/support");
  await page.locator("#openFaqBtn").click();
  await expect(page.locator("#faqMenu button")).toHaveCount(4);
  for (const topic of await page.locator("#faqMenu button").all()) {
    await topic.click();
    await expect(page.locator(".faq-content-page.active")).toBeVisible();
    await page.locator("#faqBackBtn").click();
    await expect(topic).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(page.locator("#openFaqBtn")).toBeFocused();
});

test("mobile legal navigation opens, follows a link and closes", async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/policies/faq");
  const menu = page.locator("#burger");
  await menu.click();
  await page.locator('#mobileMenu a[href="/pricing"]').click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("chat explains unavailable dictation and links to checkout", async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "mediaDevices", { value: undefined }));
  await page.goto("/chat");
  await expect(page.locator("#loginBtn")).toHaveAttribute("href", "/sign-in");
  await page.locator("#voiceBtn").click();
  const notice = page.locator(".ws-toast-region[aria-live] .ws-toast-error");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Dictation is not supported in this browser.");
  await page.locator("#creditsBtn").click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.getByRole("radio").first()).toBeVisible();
});
