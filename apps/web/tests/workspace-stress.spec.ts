import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi, user } from "./fixtures";

const tail = "🔥<b>bold</b>;DROP_TABLE_projects;—_name_without_any_spaces_1234567890_1234567890_1234567890_1234567890";
const day = "2026-11-01T08:00:00Z";
const project = (id: number, name: string) => ({ id, name: name + tail, instructions: null, icon: null, color: null, files: [{ id: "a", name: `file${tail}.pdf` }], pinnedAt: null, archivedAt: null, unread: false, muted: false, repository: null, createdAt: day, updatedAt: day });
const task = (id: number, title: string) => ({ id, title: title + tail, prompt: `Prompt${tail}`, status: "active", nextRunAt: "2099-02-01T08:00:00Z", schedule: { repeat: "daily", time: "08:00", date: "2099-01-01" }, summary: "Daily", timezone: "Europe/Kyiv", conversationId: null, model: "m", hasLocation: false, lastRunAt: null, lastError: null, runs: 0, running: false });

async function crowded(page: Page) {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/profile") { await route.fulfill({ json: { ...user, name: `Visual${tail}` } }); return true; }
    if (!path.startsWith("/chat/workspace")) return false;
    const suffix = path.replace("/chat/workspace", "");
    const chats = [41, 42, 43].map((id) => ({ id, title: `Chat ${id}${tail}`, projectId: id === 43 ? 1 : null, createdAt: day, updatedAt: day, lastActivityAt: day }));
    let json: unknown = {};
    if (!suffix) json = { conversations: chats, projects: [project(1, "Alpha"), project(2, "Site")], preferences: { timezone: "UTC", libraryView: "grid" }, capabilities: {} };
    else if (suffix === "/conversations") json = { items: chats, hasMore: false };
    else if (suffix === "/library") json = { items: [1, 2].map((id) => ({ id, name: `Notes${tail}`, content: "Text", type: "document", isFavorite: false, createdAt: day })), folders: [{ id: 2, name: `Ideas${tail}` }], hasMore: false };
    else if (suffix === "/scheduled") json = { available: true, items: [task(1, "Report"), task(2, "News")] };
    else if (suffix === "/presets") json = { items: [{ id: 3, name: `Writer${tail}`, description: tail, instructions: "Write", isPublic: false, version: 1 }] };
    else if (suffix === "/plugins") json = { items: [{ id: "calendar", name: "Calendar", description: tail, status: "unavailable", permissions: ["Read events"] }], connections: [{ id: 5, name: `Own${tail}`, endpoint: `https://example.com/${tail}`, permissions: [] }] };
    else if (suffix === "/skills" || suffix === "/skills/catalog") json = { items: [], hasMore: false };
    await route.fulfill({ json });
    return true;
  });
}

const spilled = (page: Page) =>
  page.evaluate(() => {
    const found = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const parent = node.parentElement;
      if (!node.data.trim() || !parent?.checkVisibility({ opacityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width < 2) continue;
      let { right } = box;
      for (let at: HTMLElement | null = parent; at && at !== document.body; at = at.parentElement) {
        const edge = at.getBoundingClientRect();
        if (getComputedStyle(at).overflowX !== "visible") right = Math.min(right, edge.right);
        if (right > edge.right + 1 && edge.width > 2) { found.add(`${at.className || at.tagName}: ${node.data.slice(0, 30)}`); break; }
        if (at.matches("dialog, [popover], [role=menu], [role=dialog]")) break;
      }
    }
    if (document.documentElement.scrollWidth > innerWidth) found.add("page scrolls sideways");
    return [...found];
  });

const routes = ["/chat", "/projects", "/projects?id=1", "/library", "/scheduled", "/plugins", "/plugins?tab=skills", "/agents", "/maps", "/notifications", "/support", ...["general", "appearance", "personalization", "capabilities", "account", "security", "data", "billing", "usage", "archive"].map((tab) => `/profile#${tab}`)];
for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }])
  for (const colorScheme of ["dark", "light"] as const)
    test(`long names and WCAG AA at ${size.width}px, ${colorScheme}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await crowded(page);
      const problems: string[] = [];
      for (const route of routes) {
        await page.goto("about:blank");
        await page.goto(route);
        await page.waitForLoadState("networkidle").catch(() => undefined);
        await page.waitForTimeout(300);
        await page.screenshot({ path: `test-results/stress/${size.width}-${colorScheme}-${route.replace(/\W+/g, "_")}.png` });
        for (const item of await spilled(page)) problems.push(`${route} | ${item}`);
        const { violations } = await new AxeBuilder({ page }).exclude("[class*=presetBadge]").disableRules("label-content-name-mismatch").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        for (const rule of violations)
          for (const node of rule.nodes) problems.push(`${route} | ${rule.id} | ${node.target.join(" ")} | ${node.any[0]?.message ?? node.all[0]?.message ?? node.none[0]?.message ?? ""}`);
      }
      expect([...new Set(problems)]).toEqual([]);
    });
