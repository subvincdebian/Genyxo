import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { portalRoute, readAdminHost } from "../src/fsd/shared/server/portal-route";
import { openPortal } from "./admin-data";

test("portal addresses are missing pages everywhere but on the portal host", () => {
  const admin = readAdminHost(" Admin.example.test ");
  expect(admin).toBe("admin.example.test");
  for (const value of ["", "https://admin.example.test", "a b"])
    expect(readAdminHost(value)).toBeNull();
  for (const path of ["/admin", "/admin/users", "/dashboard", "/Admin/"]) {
    expect(portalRoute("example.test", path, admin)).toEqual({ kind: "missing" });
    expect(portalRoute(null, path, admin)).toEqual({ kind: "missing" });
  }
  expect(portalRoute("example.test", "/chat", admin)).toEqual({ kind: "public" });
  expect(portalRoute("ADMIN.example.test", "/", admin)).toEqual({
    kind: "move",
    to: "/overview",
  });
  expect(portalRoute("admin.example.test", "/users/7", admin)).toEqual({
    kind: "portal",
    path: "/admin/users/7",
  });
  expect(portalRoute("admin.example.test", "/robots.txt", admin)).toEqual({
    kind: "robots",
  });
  for (const path of ["/chat", "/admin", "/admin/users", "/profile"])
    expect(portalRoute("admin.example.test", path, admin)).toEqual({
      kind: "missing",
    });
});

test("without a portal host the portal stays under /admin", () => {
  expect(portalRoute("example.test", "/dashboard", null)).toEqual({
    kind: "move",
    to: "/admin/overview",
  });
  expect(portalRoute("example.test", "/admin/users", null)).toEqual({
    kind: "portal",
    path: "/admin/users",
  });
  expect(portalRoute("example.test", "/admin/sign-in", null)).toEqual({
    kind: "missing",
  });
});

test("the overview shows measured numbers and what needs attention", async ({
  page,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openPortal(page, baseURL);
  const response = await page.goto("/admin");
  expect(response?.headers()["x-robots-tag"]).toContain("noindex");
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page).toHaveURL(/\/admin\/overview$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("3,480").first()).toBeVisible();
  await expect(
    page.getByText("Payments waiting longer than 3 hours: 2"),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [role, home, hidden] of [
  ["investor", "board", "Users"],
  ["support", "support", "Revenue"],
  ["finance", "revenue", "Audit log"],
  ["analyst", "overview", "Payments"],
] as const)
  test(`${role} opens only what the role allows`, async ({ page, baseURL }) => {
    await openPortal(page, baseURL, { role });
    await page.goto("/admin/system");
    await expect(page).toHaveURL(new RegExp(`/admin/${home}$`));
    const menu = page.getByRole("navigation", { name: "Sections" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("link", { name: hidden, exact: true })).toHaveCount(0);
  });

test("a new member sets up the second step before anything is shown", async ({
  page,
  baseURL,
}) => {
  const sent = await openPortal(page, baseURL, { step: "setup" });
  await page.goto("/admin/overview");
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.getByRole("button", { name: "Set up", exact: true }).click();
  await expect(page.getByText("JBSWY3DPEHPK3PXP")).toBeVisible();
  await page.getByLabel("6-digit code").fill("123456");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("AAAA-BBBB-CCCC")).toBeVisible();
  await page.getByRole("button", { name: "I saved them" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  expect(sent.map(({ path }) => path)).toEqual([
    "second-step/setup",
    "second-step/confirm",
  ]);
});

test("a credit gift is asked once and sent for the right person", async ({
  page,
  baseURL,
}) => {
  const sent = await openPortal(page, baseURL, { role: "support" });
  await page.goto("/admin/users/11");
  await page.getByRole("button", { name: "Give credits" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("900");
  await expect(
    dialog.getByRole("button", { name: "Give credits" }),
  ).toBeDisabled();
  await dialog.getByRole("textbox").fill("200");
  await dialog.getByRole("button", { name: "Give credits" }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toEqual([
    { method: "POST", path: "add-credits", body: { userId: 11, amount: 200 } },
  ]);
});

test("support answers and closes a request in one step", async ({
  page,
  baseURL,
}) => {
  const sent = await openPortal(page, baseURL, { role: "support" });
  await page.goto("/admin/support?ticket=5");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("wrong address")).toBeVisible();
  await dialog.getByLabel("Answer").fill("Done.");
  await dialog.getByRole("button", { name: "Send and close" }).click();
  await expect(dialog.getByLabel("Answer")).toHaveValue("");
  expect(sent[0]).toEqual({
    method: "POST",
    path: "tickets/5/messages",
    body: { message: "Done.", close: true, files: [] },
  });
});

test("filters stay in the address and a failed list can be retried", async ({
  page,
  baseURL,
}) => {
  await openPortal(page, baseURL);
  let fail = true;
  await page.route("**/api/staff-api/transactions?**", (route) =>
    fail
      ? route.fulfill({ status: 500, json: { message: "Broken" } })
      : route.fallback(),
  );
  await page.goto("/admin/payments?status=WAITING");
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible({ timeout: 15_000 });
  fail = false;
  await retry.click();
  await expect(page.getByRole("button", { name: "#42" })).toBeVisible();
  await page.getByRole("searchbox", { name: /Email, order/ }).fill("person42");
  await expect(page).toHaveURL(/status=WAITING.*q=person42|q=person42.*status=WAITING/);
});

test("price changes are listed and can be checked by hand", async ({
  page,
  baseURL,
}) => {
  const sent = await openPortal(page, baseURL);
  await page.goto("/admin/prices");
  const table = page.getByRole("region", { name: "Changes on OpenRouter" });
  await expect(table.getByRole("row")).toHaveCount(4);
  await expect(table).toContainText("$4 / $20");
  await expect(table).toContainText("75 → 95");
  await expect(table).toContainText("instead of vendor/flash-5");
  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByText("Prices checked")).toBeVisible();
  expect(
    sent.filter(({ path }) => path === "metrics/prices/watch"),
  ).toHaveLength(1);
});

for (const section of [
  "overview",
  "growth",
  "revenue",
  "prices",
  "ai",
  "board",
  "users",
  "users/11",
  "payments",
  "support",
  "team",
  "audit",
  "system",
  "account",
])
  test(`${section} fits a phone and passes the accessibility rules`, async ({
    page,
    baseURL,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: 390, height: 844 });
    await openPortal(page, baseURL);
    await page.goto(`/admin/${section}`);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.locator("main [aria-busy=true]")).toHaveCount(0);
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    expect(wide).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(
      violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`),
    ).toEqual([]);
    expect(errors).toEqual([]);
  });
