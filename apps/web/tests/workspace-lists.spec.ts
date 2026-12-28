import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const today = new Date().toISOString();
const older = new Date(Date.now() - 9 * 86_400_000).toISOString();
const note = (id: number, title: string, extra: object = {}) => ({ id, title, message: `${title} text`, type: "SYSTEM", isRead: false, createdAt: today, ...extra });

async function notifications(page: Page, pages: Record<string, object>) {
  const calls: string[] = [];
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/notifications") || path.endsWith("unread-count")) return false;
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (method !== "GET") {
      calls.push(`${method} ${path}`);
      await route.fulfill({ json: { success: true } });
      return true;
    }
    await route.fulfill({ json: pages[url.searchParams.get("cursor") ?? ""] });
    return true;
  });
  await page.goto("/notifications");
  return calls;
}

test("notifications are grouped by day, filtered, searched and loaded further", async ({ page }) => {
  await notifications(page, {
    "": { items: [note(3, "Payment received", { category: "billing" }), note(2, "Support answered", { type: "SUPPORT", isRead: true, createdAt: older })], nextCursor: "2" },
    "2": { items: [note(1, "Task finished", { category: "scheduled", link: "/scheduled?id=5", createdAt: older })], nextCursor: null },
  });
  const rows = page.locator("#notifList li");
  await expect(rows).toHaveCount(2);
  await expect(page.locator("#notifList h2").first()).toHaveText("Today");
  await page.getByRole("button", { name: "Load older" }).click();
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Load older" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "Task finished" }).getByRole("link")).toHaveAttribute("href", "/scheduled?id=5");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Unread" }).click();
  await expect(rows).toHaveCount(2);
  await page.goto("/notifications?q=payment");
  await expect(rows).toHaveCount(1);
});

test("marking all read and deleting can be undone before the server hears of it", async ({ page }) => {
  const calls = await notifications(page, { "": [note(2, "First"), note(1, "Second")] as never });
  const rows = page.locator("#notifList li");
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.locator("#notifList li[data-unread]")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#notifList li[data-unread]")).toHaveCount(2);
  await page.getByRole("button", { name: "Delete: First" }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rows).toHaveCount(2);
  expect(calls).toEqual([]);
  await page.getByRole("button", { name: "Delete: Second" }).click();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect.poll(() => calls).toEqual(["DELETE /notifications/1"]);
});

test("a failed list offers another try", async ({ page }) => {
  await authenticate(page);
  let broken = true;
  await mockApi(page, async (route, path) => {
    if (path !== "/notifications") return false;
    await route.fulfill(broken ? { status: 500, json: {} } : { json: [note(1, "Back again")] });
    return true;
  });
  await page.goto("/notifications");
  await expect(page.locator("#notifList").getByRole("alert")).toBeVisible({ timeout: 20_000 });
  broken = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#notifList li")).toHaveCount(1);
});

test("several projects are deleted together after the undo time", async ({ page }) => {
  const calls: string[] = [];
  const project = (id: number, name: string) => ({ id, name, instructions: null, icon: null, color: null, files: [], pinnedAt: null, archivedAt: null, unread: false, muted: false, createdAt: today, updatedAt: today });
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/chat/workspace")) return false;
    if (route.request().method() === "DELETE") calls.push(path);
    await route.fulfill({ json: path === "/chat/workspace" ? { conversations: [], projects: [project(1, "Alpha"), project(2, "Beta"), project(3, "Gamma")], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } : {} });
    return true;
  });
  await page.goto("/projects");
  for (const name of ["Alpha", "Beta"]) await page.getByRole("checkbox", { name: `Select ${name}` }).click();
  const bar = page.getByRole("toolbar", { name: "Selected: 2" });
  await bar.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("checkbox", { name: /^Select / })).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("checkbox", { name: /^Select / })).toHaveCount(3);
  expect(calls).toEqual([]);
  await page.getByRole("checkbox", { name: "Select Gamma" }).click();
  await page.getByRole("toolbar", { name: "Selected: 1" }).getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect.poll(() => calls).toEqual(["/chat/workspace/projects/3"]);
});

test("Agents starts honestly empty and says when it cannot run", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/agents/runs")) return false;
    await route.fulfill({ status: 503, json: { message: "off" } });
    return true;
  });
  await page.goto("/agents");
  await expect(page.getByRole("heading", { name: "No task yet" })).toBeVisible();
  const task = page.getByLabel("Task", { exact: true });
  expect((await task.boundingBox())!.height).toBeGreaterThan(80);
  await task.fill("Compare three services");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "could not start" })).toBeVisible();
  await expect(task).toHaveValue("Compare three services");
  await expect(page.locator("#agents-title").locator("xpath=ancestor::section").last()).not.toContainText(/Temporal|DAG|scratchpad/i);
});

test("a guest opens the workspace without refused requests", async ({ page }) => {
  const asked: string[] = [];
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/chat/workspace")) return false;
    asked.push(path);
    await route.fulfill({ status: 401, json: { message: "Unauthorized" } });
    return true;
  });
  await page.goto("/chat");
  await page.waitForTimeout(2500);
  expect(asked).toEqual([]);
});

test("settings answer old addresses, name the tab and survive one broken section", async ({ page }) => {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/profile/usage")) return false;
    await route.fulfill({ json: { unexpected: true } });
    return true;
  });
  await page.goto("/profile#language");
  await expect(page).toHaveTitle(/^General \| Genyxo$/);
  await page.goto("/profile#usage");
  await expect(page).toHaveTitle(/^Usage/);
  await expect(page.getByRole("button", { name: "Try again" }).first()).toBeVisible({ timeout: 20_000 });
  await page.goto("/profile#general");
  await expect(page).toHaveTitle(/^General/);
});
