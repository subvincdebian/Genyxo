import { test, expect } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";
const pages = [
  "/",
  "/index.html",
  "/chat.html",
  "/profile.html",
  "/notifications",
  "/support.html",
  "/policies/policies.html",
  "/policies/privacy-policy.html",
  "/policies/terms-of-service.html",
  "/policies/faq.html",
];
for (const url of pages)
  test(`renders ${url} without runtime errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await authenticate(page);
    await mockApi(page);
    const response = await page.goto(url);
    await expect(page.locator("body")).not.toBeEmpty();
    await page.waitForTimeout(1000);
    await expect(
      page.getByRole("alert").filter({ hasText: "Unable to load this page" }),
    ).toHaveCount(0);
    expect(response?.status()).toBe(200);
    expect(errors).toEqual([]);
  });
for (const url of ["/admin", "/admin/users", "/dashboard", "/admin/sign-in"])
  test(`${url} looks like any missing page to people outside the team`, async ({
    page,
  }) => {
    await authenticate(page, "admin");
    await mockApi(page);
    const missing = await page.goto("/no-such-page");
    const heading = await page.locator("h1").first().textContent();
    const response = await page.goto(url);
    expect(response?.status()).toBe(404);
    expect(response?.status()).toBe(missing?.status());
    await expect(page.locator("h1").first()).toHaveText(heading ?? "");
  });
