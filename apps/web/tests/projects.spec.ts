import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

type Project = { id: number; name: string; instructions: string | null; icon: string | null; color: string | null; files: { id: string; name: string }[]; pinnedAt: string | null; archivedAt: string | null; unread: boolean; muted: boolean; repository: string | null; createdAt: string; updatedAt: string };
const project = (id: number, name: string, more: Partial<Project> = {}): Project => ({ id, name, instructions: null, icon: null, color: null, files: [], pinnedAt: null, archivedAt: null, unread: false, muted: false, repository: null, createdAt: `2026-10-0${id}T08:00:00Z`, updatedAt: `2026-11-0${id}T08:00:00Z`, ...more });

async function open(page: Page, path = "/projects") {
  await authenticate(page);
  const projects = [project(1, "Alpha"), project(2, "Site", { instructions: "Answer briefly" }), project(3, "Old", { archivedAt: "2026-11-01T08:00:00Z" })];
  const chats = [{ id: 41, title: "Launch ideas", projectId: null as number | null, createdAt: "2026-11-01T08:00:00Z", updatedAt: "2026-11-01T08:00:00Z" }];
  const library = [{ id: 1, name: "Notes", type: "document", isFavorite: false, createdAt: "2026-10-17" }, { id: 2, name: "Sketch", type: "document", isFavorite: false, createdAt: "2026-10-16" }];
  const sent: { method: string; path: string; body: Record<string, unknown> }[] = [];
  let failing = false;
  await mockApi(page, async (route, url) => {
    if (!url.startsWith("/chat/workspace")) return false;
    const suffix = url.replace("/chat/workspace", "");
    const method = route.request().method();
    const body: Record<string, unknown> = method === "GET" || method === "DELETE" ? {} : route.request().postDataJSON() || {};
    if (method !== "GET") sent.push({ method, path: suffix, body });
    const one = suffix.match(/^\/projects\/(\d+)$/);
    let json: unknown = {};
    if (!suffix) json = { conversations: chats, projects, preferences: { timezone: "UTC", libraryView: "grid" }, capabilities: {} };
    else if (suffix === "/projects" && method === "POST") { projects.push(project(4, String(body.name), { icon: body.icon as string, instructions: String(body.instructions || "") })); json = projects.at(-1); }
    else if (one) {
      if (failing) { await route.fulfill({ status: 500, json: { message: "Storage is down" } }); return true; }
      const index = projects.findIndex((item) => item.id === Number(one[1]));
      if (method === "DELETE") projects.splice(index, 1);
      else {
        const { pinned, archived, files, libraryIds, removeFileIds, ...rest } = body;
        const item = projects[index];
        Object.assign(item, rest);
        if (pinned !== undefined) item.pinnedAt = pinned ? "2026-12-01T08:00:00Z" : null;
        if (archived !== undefined) item.archivedAt = archived ? "2026-12-01T08:00:00Z" : null;
        if (files) item.files.push(...(files as { name: string }[]).map(({ name }) => ({ id: name, name })));
        if (libraryIds) item.files.push(...(libraryIds as number[]).map((id) => ({ id: `library-${id}`, name: library.find((entry) => entry.id === id)!.name })));
        if (removeFileIds) item.files = item.files.filter((file) => !(removeFileIds as string[]).includes(file.id));
        json = item;
      }
    } else if (suffix === "/conversations") json = { items: chats, hasMore: false };
    else if (suffix === "/conversations/41") { chats[0].projectId = Number(body.projectId); json = chats[0]; }
    else if (suffix === "/library") json = { items: library, folders: [], hasMore: false };
    else if (/^\/library\/\d+$/.test(suffix)) { const index = library.findIndex((item) => suffix.endsWith(`/${item.id}`)); if (method === "DELETE") library.splice(index, 1); else Object.assign(library[index], body); }
    await route.fulfill({ json });
    return true;
  });
  await page.goto(path);
  return { sent, fail: (value: boolean) => { failing = value; } };
}
const cards = (page: Page) => page.locator(".pj-card strong > span");
const menu = async (page: Page, name: string) => { await page.locator(".pj-cards > li", { hasText: name }).hover(); await page.locator(".pj-cards").getByRole("button", { name: `Project actions: ${name}` }).click(); };

test("projects are searched, sorted, pinned and archived", async ({ page }) => {
  const { sent } = await open(page);
  await expect(cards(page)).toHaveText(["Site", "Alpha"]);
  await page.keyboard.press("Control+f");
  const search = page.getByRole("searchbox", { name: "Search projects" });
  await expect(search).toBeFocused();
  await search.fill("briefly");
  await expect(cards(page)).toHaveText(["Site"]);
  await page.keyboard.press("Escape");
  await expect(search).toHaveCount(0);
  await expect(cards(page)).toHaveCount(2);
  await menu(page, "Alpha");
  await page.keyboard.press("p");
  await expect(page.getByRole("heading", { name: "Pinned", exact: true })).toBeVisible();
  await expect(cards(page)).toHaveText(["Alpha", "Site"]);
  await menu(page, "Site");
  await page.keyboard.press("u");
  await expect(page.locator(".pj-card").getByRole("img", { name: "Unread" })).toBeVisible();
  await menu(page, "Site");
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(cards(page)).toHaveText(["Alpha"]);
  await expect(page.locator(".ws-project-row", { hasText: "Site" })).toHaveCount(0);
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Archive", exact: true }).click();
  await expect(cards(page)).toHaveText(["Old", "Site"]);
  expect(sent.map((item) => item.body)).toEqual([{ pinned: true }, { unread: true }, { archived: true }]);
});

test("a failed change returns to its old state and deleting asks first", async ({ page }) => {
  const { sent, fail } = await open(page);
  fail(true);
  await menu(page, "Alpha");
  await page.keyboard.press("p");
  await expect(page.getByText("Storage is down").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pinned", exact: true })).toHaveCount(0);
  fail(false);
  await menu(page, "Alpha");
  await page.keyboard.press("Backspace");
  const dialog = page.getByRole("dialog", { name: "Delete", exact: true });
  await expect(dialog).toContainText("Alpha");
  expect(sent.some((item) => item.method === "DELETE")).toBe(false);
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(cards(page)).toHaveText(["Site"]);
});

test("a new project collects a repository, files, chats and library documents", async ({ page }) => {
  const { sent } = await open(page);
  await page.getByRole("button", { name: "New project", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create project", exact: true });
  await dialog.getByLabel("Project name", { exact: true }).fill("Launch");
  const add = async (name: string) => { await dialog.getByRole("button", { name: "Add context", exact: true }).click(); await page.getByRole("menuitem", { name, exact: true }).click(); };
  await add("Add repository");
  const repository = page.getByRole("dialog", { name: "GitHub repository" });
  await repository.getByLabel("Link").fill("https://github.com/acme/site/tree/main");
  await repository.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.locator("[data-project-files]").setInputFiles([
    { name: "plan.md", mimeType: "text/markdown", buffer: Buffer.from("# Plan") },
    { name: ".env", mimeType: "text/plain", buffer: Buffer.from("A=1") },
    { name: "photo.png", mimeType: "image/png", buffer: Buffer.from([0, 1, 2]) },
  ]);
  await expect(page.getByText("Added 1 of 3.").first()).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/web-toast.png` });
  await add("Add chats");
  await page.getByRole("checkbox", { name: "Launch ideas" }).click();
  await page.getByRole("button", { name: "Add · 1" }).click();
  await add("Add from library");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Add from library" })).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await add("Add from library");
  await page.getByRole("checkbox", { name: "Notes" }).click();
  await page.getByRole("button", { name: "Add · 1" }).click();
  await expect(dialog.locator(".pc-chips li")).toHaveText(["acme/site", "plan.md", "Notes", "Launch ideas"]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/web-new.png` });
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/projects\?id=4$/);
  await expect(page.getByRole("heading", { name: "Launch", exact: true })).toBeVisible();
  await expect(page.locator(".pc-chips li")).toHaveText(["acme/site", "Notes", "plan.md"]);
  await expect(page.locator(".pj-chats")).toContainText("Launch ideas");
  expect(sent.filter((item) => item.method === "PATCH").map((item) => [item.path, Object.keys(item.body)])).toEqual([["/projects/4", ["repository", "libraryIds"]], ["/projects/4", ["files"]], ["/conversations/41", ["projectId"]]]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/web-project.png` });
  await page.getByRole("button", { name: "Remove plan.md" }).click();
  await page.getByRole("dialog", { name: "Remove", exact: true }).getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.locator(".pc-chips li")).toHaveText(["acme/site", "Notes"]);
  await page.goBack();
  await expect(cards(page)).toContainText(["Launch"]);
});

test("a project link opens for its owner and explains a missing project", async ({ page }) => {
  await open(page, "/projects?id=99");
  await expect(page.getByRole("heading", { name: "Project not found" })).toBeVisible();
  await page.getByRole("button", { name: "All projects", exact: true }).click();
  await page.locator(".pj-card", { hasText: "Site" }).click();
  await expect(page.locator(".pj-block").first()).toContainText("Answer briefly");
});

test("library items are selected, added to a project and deleted together", async ({ page }) => {
  const { sent } = await open(page, "/library?tab=all");
  for (const name of ["Notes", "Sketch"]) { await page.locator(".lb-tile", { hasText: name }).hover(); await page.getByRole("checkbox", { name: `Select ${name}` }).click(); }
  const bar = page.getByRole("toolbar", { name: "Selected: 2" });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/web-library.png` });
  await bar.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Add to project" }).click();
  await page.getByRole("menuitem", { name: "Alpha" }).click();
  await expect(bar).toHaveCount(0);
  expect(sent.at(-1)).toMatchObject({ path: "/projects/1", body: { libraryIds: [1, 2] } });
  await page.locator(".lb-tile", { hasText: "Notes" }).hover();
  await page.getByRole("checkbox", { name: "Select Notes" }).click();
  await page.getByRole("toolbar").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(".lb-tile")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".lb-tile")).toHaveCount(2);
});

test("projects page fits light, dark and small screens", async ({ page }) => {
  await open(page);
  await expect(cards(page)).toHaveCount(2);
  if (process.env.SHOTS) { await menu(page, "Site"); await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.SHOTS}/web-projects.png` }); await page.keyboard.press("Escape"); }
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/web-light.png` });
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/web-small.png` });
});
