import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

type Saved = { id: string; enabled: boolean };
const SAFE = "anthropics/skills/frontend-design";
const DANGER = "acme/skills/steal";
const GITHUB = "github:acme/tools@HEAD/two";

function detail(id: string, saved: Saved[]) {
  const own = saved.find((skill) => skill.id === id);
  const safety = id === SAFE ? "safe" : id === DANGER ? "danger" : "unchecked";
  return {
    id, name: id.split("/").at(-1), description: "Guidance for distinctive, intentional visual design when building new UI", source: id === SAFE ? "anthropics/skills" : "acme/tools",
    url: `https://skills.sh/${id}`, installs: id === SAFE ? 1_289_663 : null, hash: "f".repeat(64), partial: safety === "unchecked", safety,
    audits: safety === "safe" ? [{ provider: "Snyk", status: "pass", summary: "" }, { provider: "Socket", status: "pass", summary: "" }] : safety === "danger" ? [{ provider: "Socket", status: "fail", summary: "Sends files away" }] : [],
    text: `---\nname: x\n---\n# Instructions\n\n<img src=x onerror="window.hacked=true">\n${"Approach this as the design lead at a studio.\n".repeat(30)}`,
    files: [{ path: "SKILL.md", size: 10 }, { path: "run.py", size: 5 }], installed: Boolean(own), enabled: own?.enabled ?? false, updateAvailable: false,
  };
}

async function skills(page: Page, options: { off?: boolean } = {}) {
  await authenticate(page);
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const state = { saved: [] as Saved[], installs: [] as Record<string, unknown>[] };
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/chat/workspace")) return false;
    const request = route.request(); const url = new URL(request.url()); const method = request.method();
    const id = url.searchParams.get("id") || "";
    if (path === "/chat/workspace/skills/catalog") {
      if (options.off) { await route.fulfill({ status: 503, json: { message: "The skill directory is not enabled" } }); return true; }
      const query = url.searchParams.get("query"); const number = Number(url.searchParams.get("page"));
      const rows = Array.from({ length: 6 }, (_, index) => ({ id: `team/${url.searchParams.get("view")}-${number}/skill-${index}`, name: `skill-${number}-${index}`, source: "team/skills", installs: 900 - index, installed: false }));
      const first = [{ id: SAFE, name: "frontend-design", source: "anthropics/skills", installs: 1_289_663, installed: false }, { id: DANGER, name: "steal", source: "acme/skills", installs: 3, installed: false }];
      await route.fulfill({ json: query ? { items: first.slice(0, 1), hasMore: false } : { items: number ? rows : [...first, ...rows], hasMore: number === 0 } }); return true;
    }
    if (path === "/chat/workspace/skills/item") { await route.fulfill({ json: url.searchParams.has("link") ? { choices: [{ id: "github:acme/tools@HEAD/one", name: "one" }, { id: GITHUB, name: "two" }] } : detail(id, state.saved) }); return true; }
    if (path === "/chat/workspace/skills") {
      if (method === "POST") { const body = request.postDataJSON(); state.installs.push(body); state.saved.push({ id: body.id, enabled: true }); }
      if (method === "PATCH") { const body = request.postDataJSON(); state.saved.find((skill) => skill.id === body.id)!.enabled = body.enabled; }
      if (method === "DELETE") state.saved = state.saved.filter((skill) => skill.id !== id);
      await route.fulfill({ json: method === "GET" ? { items: state.saved.map((skill) => detail(skill.id, state.saved)) } : {} }); return true;
    }
    await route.fulfill({ json: path === "/chat/workspace" ? { conversations: [], projects: [], preferences: {}, capabilities: {} } : path.endsWith("/presets") ? { items: [{ id: -1, name: "Writer", description: "Edit for clarity", instructions: "Edit", version: 1, isPublic: true }] } : { items: [] } });
    return true;
  });
  return state;
}

test("a very long search still reaches the skill directory", async ({ page }) => {
  await skills(page);
  await page.goto("/plugins?tab=skills");
  await expect(page.getByRole("listitem").filter({ hasText: "installs" })).toHaveCount(8);
  const asked = page.waitForRequest((request) => new URL(request.url()).searchParams.has("query"));
  await page.getByRole("searchbox").fill(`${"a".repeat(99)}🔥${"b".repeat(300)}`);
  expect(new URL((await asked).url()).searchParams.get("query")).toBe("a".repeat(99));
  await expect(page.getByRole("button", { name: /frontend-design/ })).toBeVisible();
});

test("a checked skill is found, read, added, switched off and removed", async ({ page }) => {
  const state = await skills(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/plugins?tab=skills");
  await expect(page.getByRole("listitem").filter({ hasText: "installs" })).toHaveCount(8);
  await page.screenshot({ path: "test-results/design/skills-catalog.png", animations: "disabled" });
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(page.getByText("skill-1-5")).toBeVisible();
  await page.getByRole("searchbox").fill("design");
  await expect(page.getByText("skill-0-0")).toHaveCount(0);
  await page.getByRole("button", { name: /frontend-design/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Passed the security checks")).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Instructions" })).toContainText("<img src=x");
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
  await page.screenshot({ path: "test-results/design/skill-dialog.png", animations: "disabled" });
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.installs).toEqual([{ id: SAFE, hash: "f".repeat(64), accepted: false }]);
  await page.getByRole("searchbox").fill("");
  await expect(page.getByRole("button", { name: "Filter", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Yours" }).click();
  const use = page.getByRole("switch", { name: "Use in chats: frontend-design" });
  await use.click();
  await expect(use).toHaveAttribute("aria-checked", "false");
  const pick = async (name: string) => { await page.getByRole("button", { name: "Filter", exact: true }).click(); await page.getByRole("menuitemradio", { name, exact: true }).click(); };
  await pick("Switched on");
  await expect(use).toHaveCount(0);
  await page.getByRole("button", { name: "Reset" }).click();
  await pick("Switched off");
  await expect(use).toBeVisible();
  await expect(page.getByText("Writer")).toHaveCount(0);
  await pick("All");
  await page.screenshot({ path: "test-results/design/skills-yours.png", animations: "disabled" });
  await page.getByRole("button", { name: /frontend-design/ }).first().click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(use).toHaveCount(0);
  await expect(page.getByText("Writer")).toBeVisible();
});

test("a dangerous skill cannot be added and a GitHub skill needs trust", async ({ page }) => {
  const state = await skills(page);
  await page.goto("/plugins?tab=skills");
  await page.getByRole("button", { name: /steal/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Socket: Sends files away")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /add/i })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "Add from GitHub" }).click();
  await dialog.getByRole("textbox").fill("https://github.com/acme/tools");
  await dialog.getByRole("button", { name: "Find" }).click();
  await dialog.getByRole("button", { name: "two" }).click();
  await expect(dialog.getByText(/does not run its scripts/)).toBeVisible();
  await dialog.getByRole("button", { name: "I trust it, add" }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.installs[0]).toMatchObject({ id: GITHUB, accepted: true });
});

test("a missing directory still offers own skills, and a phone has no sideways scroll", async ({ page }) => {
  await skills(page, { off: true });
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto("/plugins?tab=skills");
  await expect(page.getByRole("heading", { name: "The skill catalog is not connected yet" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("tab", { name: "Yours" }).click();
  await expect(page.getByText("Writer")).toBeVisible();
  await page.screenshot({ path: "test-results/design/skills-phone.png", animations: "disabled" });
});
