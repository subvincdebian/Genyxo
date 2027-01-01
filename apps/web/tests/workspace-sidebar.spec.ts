import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";
import type { WorkspaceConversation, WorkspacePreferences } from "../src/fsd/features/workspace/model/types";
import {
  calendarDay,
  groupSidebarConversations,
} from "../src/fsd/widgets/workspace/model/sidebar-groups";

test("calendar groups use local dates across DST and metadata timestamps", () => {
  const base = {
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-10-17T08:00:00Z",
  };
  const labels = {
    today: "Today",
    yesterday: "Yesterday",
    week: "Week",
    month: "Month",
  };
  const groups = groupSidebarConversations(
    [
      {
        ...base,
        id: 1,
        title: "Renamed old chat",
        lastActivityAt: "2026-10-15T10:00:00Z",
      },
      {
        ...base,
        id: 2,
        title: "Late yesterday",
        lastActivityAt: "2026-10-16T20:00:00Z",
      },
      {
        ...base,
        id: 3,
        title: "Local today",
        lastActivityAt: "2026-10-16T22:30:00Z",
      },
    ],
    "activity",
    "en",
    "Europe/Kyiv",
    labels,
    new Date("2026-10-17T10:00:00Z"),
  );
  expect(
    groups.map((group) => [group.key, group.items.map((item) => item.id)]),
  ).toEqual([
    ["today", [3]],
    ["yesterday", [2]],
    ["week", [1]],
  ]);
  expect(
    calendarDay(new Date("2026-11-01T05:30:00Z"), "America/New_York"),
  ).toBe(calendarDay(new Date("2026-11-01T06:30:00Z"), "America/New_York"));
  expect(
    groupSidebarConversations(
      [
        { ...base, id: 1, title: "Zulu" },
        { ...base, id: 2, title: "Alpha" },
      ],
      "name",
      "en",
      "UTC",
      labels,
    ).map((group) => group.items.map((item) => item.title)),
  ).toEqual([["Alpha", "Zulu"]]);
});

test.beforeEach(async ({ page }) => {
  await authenticate(page);
  let conversation: WorkspaceConversation = {id: 31, title: "Research notes", projectId: null, pinnedAt: null, archivedAt: null, createdAt: "2026-10-16T10:00:00Z", updatedAt: "2026-10-16T10:00:00Z", lastActivityAt: "2026-10-16T10:00:00Z"};
  let preferences: WorkspacePreferences = {grouping: "projects", sort: "activity", showProjects: true, timezone: "Europe/Kyiv", libraryView: "grid"};
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") {
      await route.fulfill({
        json: {
          conversations: conversation.archivedAt ? [] : [conversation],
          projects: [{ id: 5, name: "Research", instructions: "", files: [] }],
          preferences,
          capabilities: { chatSharing: false },
        },
      });
      return true;
    }
    if (
      path === "/chat/workspace/conversations/31" &&
      route.request().method() === "PATCH"
    ) {
      const patch = route.request().postDataJSON();
      conversation = {...conversation, ...patch, ...(patch.pinned !== undefined ? {pinnedAt: patch.pinned ? "2026-10-17T10:00:00Z" : null} : {}), ...(patch.archived !== undefined ? {archivedAt: patch.archived ? "2026-10-17T10:00:00Z" : null} : {})};
      await route.fulfill({ json: conversation });
      return true;
    }
    if (
      path === "/chat/workspace/preferences" &&
      route.request().method() === "PATCH"
    ) {
      preferences = {...preferences, ...route.request().postDataJSON()};
      await route.fulfill({ json: preferences });
      return true;
    }
    if (path === "/chat/workspace/conversations" && route.request().method() === "GET") {
      await route.fulfill({json: {items: conversation.archivedAt ? [conversation] : [], hasMore: false}});
      return true;
    }
    return false;
  });
});

test("workspace failure hides server details and retry restores chats", async ({ page }) => {
  const failure = "Unknown column 'User.blockedAt' in 'field list'";
  await page.route("**/api/chat/workspace", route =>
    route.fulfill({ status: 500, json: { message: failure, detail: failure } }),
  );
  await page.goto("/chat");
  const panel = page.locator(".ws-sidebar-load-error");
  await expect(panel).toContainText("Unable to load workspace");
  await expect(page.locator("body")).not.toContainText(failure);
  await page.unroute("**/api/chat/workspace");
  await panel.getByRole("button", { name: "Retry" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('[data-workspace-chat="31"]')).toBeVisible();
});

test("pin, move and preferences update the real API and restore section ownership", async ({page}) => {
  await page.goto("/chat");
  const row = page.locator('[data-workspace-chat="31"]');
  await row.getByRole("button", {name: "Pin", exact: true}).click();
  await expect(page.getByRole("region", {name: "Pinned", exact: true}).locator('[data-workspace-chat="31"]')).toBeVisible();
  await row.getByRole("button", {name: "Unpin", exact: true}).click();
  await row.click({button: "right"});
  await page.getByRole("menuitem", {name: "Move to project", exact: true}).click();
  await page.getByRole("menuitem", {name: "Research", exact: true}).click();
  await page.getByRole("button", {name: "Expand sidebar: Research", exact: true}).click();
  await expect(page.locator("#workspace-project-chats-5").locator('[data-workspace-chat="31"]')).toBeVisible();
  // The row is visible before the expanding grid stops moving the settings button.
  await page.locator("#workspace-project-chats-5").evaluate(async (grid) => {
    await Promise.allSettled(grid.getAnimations().map((animation) => animation.finished));
  });
  await page.getByRole("button", {name: "Sidebar settings", exact: true}).click();
  await page.getByRole("menuitem", {name: "Organize sidebar", exact: true}).click();
  await page.getByRole("menuitemradio", {name: "In one list", exact: true}).click();
  await expect(page.getByRole("menuitemradio", {name: "In one list", exact: true})).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator(".ws-sidebar-recent").locator('[data-workspace-chat="31"]')).toBeVisible();
});

test("sidebar popovers open at their anchor without a second surface", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/chat");
  const triggers = [
    page.getByRole("button", { name: "More", exact: true }),
    page.locator('[data-workspace-chat="31"] .ws-row-actions button').first(),
    page.locator('[data-workspace-project="5"] .ws-row-actions button').first(),
    page.locator(".ws-sidebar-footer button"),
  ];
  for (const trigger of triggers) {
    await trigger.hover();
    await trigger.click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    const frames = await menu.evaluate(async node => {
      if (!(node instanceof HTMLElement)) throw new Error("Expected a menu element");
      const boxes = [];
      for (let i = 0; i < 5; i++) {
        await new Promise(requestAnimationFrame);
        boxes.push([document.querySelectorAll(".ws-menu").length, node.offsetLeft, node.offsetTop]);
      }
      return boxes;
    });
    expect(frames[0][0]).toBe(1);
    for (const frame of frames) expect(frame).toEqual(frames[0]);
    await page.keyboard.press("Escape");
    await expect(page.locator(".ws-menu")).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
});

test("project accordion persists by user across reload", async ({page}) => {
  await page.goto("/chat");
  await page.getByRole("button", {name: "Expand sidebar: Research", exact: true}).click();
  await expect(page.locator("#workspace-project-chats-5")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", {name: "Collapse sidebar: Research", exact: true})).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#workspace-project-chats-5")).toBeVisible();
});

test("sidebar footer shows the account behind Menu, whose services open above it", async ({
  page,
}) => {
  await page.goto("/chat");
  const footer = page.locator(".ws-sidebar-footer");
  await expect(
    footer.getByRole("button", { name: /Menu$/ }),
  ).toBeVisible();
  // Signed in, the Menu trigger is the account card: avatar, name and credits.
  await expect(footer.locator(".gx-account-name")).not.toBeEmpty();
  await expect(footer.locator(".gx-account-credits")).toContainText("credits");
  await footer.getByRole("button", { name: /Menu$/ }).click();
  await expect(
    page.getByRole("menuitem", { name: "Archive", exact: true }),
  ).toBeVisible();
  const menu = await page.getByRole("menu").boundingBox();
  const button = await footer.getByRole("button", { name: /Menu$/ }).boundingBox();
  expect(menu!.y + menu!.height).toBeLessThanOrEqual(button!.y);
  const edge = await footer.boundingBox();
  expect(edge!.x + edge!.width - button!.x - button!.width).toBeCloseTo(button!.x - edge!.x, 0);
});

test("F2 renames one chat inline and Escape cancels without a request", async ({
  page,
}) => {
  await page.goto("/chat");
  const row = page.locator('[data-workspace-chat="31"]');
  await expect(row).toBeVisible();
  await row
    .getByRole("button", { name: "Research notes", exact: true })
    .focus();
  await page.keyboard.press("F2");
  const input = row.getByRole("textbox");
  await expect(input).toBeFocused();
  await input.fill("Renamed notes");
  await input.press("Enter");
  await expect(row).toContainText("Renamed notes");
  await row.getByRole("button", { name: "Renamed notes", exact: true }).focus();
  await page.keyboard.press("F2");
  await row.getByRole("textbox").fill("Discard this");
  await page.keyboard.press("Escape");
  await expect(row).toContainText("Renamed notes");
});

test("project plus opens creation directly and context menu preserves selection", async ({
  page,
}) => {
  await page.goto("/chat");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Create project" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Project name" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator('[data-workspace-chat="31"]').click({ button: "right" });
  // Share is live: it opens the share dialog for that chat.
  await expect(page.getByRole("menuitem", { name: "Share" })).toBeEnabled();
  await expect(
    page.getByRole("menuitem", { name: "Share" }),
  ).not.toHaveAttribute("aria-disabled", "true");
  await expect(page).toHaveURL(/\/chat$/);
});

test("hidden sections move to More and the new order survives a reload", async ({ page }) => {
  await page.goto("/chat");
  const nav = page.locator(".ws-sidebar-nav");
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.click();
  await page.getByRole("menuitem", { name: "Edit sidebar…" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit sidebar" });
  await dialog.getByRole("checkbox", { name: "Library" }).click();
  await expect(dialog.getByRole("checkbox", { name: "Library" })).toHaveAttribute("aria-checked", "false");
  const first = dialog.getByRole("checkbox").first();
  const before = await first.textContent();
  await dialog.getByRole("listitem").first().getByRole("button").last().press("ArrowDown");
  await expect(first).not.toHaveText(before ?? "");
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(nav.getByRole("link", { name: "Library", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(nav.getByRole("link", { name: "Plugins", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Library", exact: true })).toHaveCount(0);
  await more.click();
  await expect(page.getByRole("menuitem", { name: "Library", exact: true })).toBeVisible();
});

for (const width of [1440, 320]) {
  test(`sidebar search keeps its header still and fits all filters at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
    await page.goto("/chat");
    if (width === 320) await page.locator("#workspaceMobileToggle").click();
    await page.locator(".ws-header-actions button").first().click();
    const dialog = page.getByRole("dialog");
    const field = dialog.getByRole("combobox");
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS("outline-style", "none");
    const headerTop = () => dialog.evaluate(node => (node as HTMLDialogElement).offsetTop);
    const top = await headerTop();
    for (const tab of ["Actions", "Chats"]) {
      await dialog.getByRole("tab", { name: tab, exact: true }).click();
      await expect(field).toBeFocused();
      expect(await headerTop()).toBe(top);
      expect(await dialog.evaluate(node => [node, ...node.querySelectorAll('[role="tablist"], [role="listbox"], footer')]
        .every(el => el.scrollWidth <= el.clientWidth))).toBe(true);
    }
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });
}

test("search switches type with the arrow keys and opens a project", async ({ page }) => {
  await page.goto("/chat");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Search chats, projects, files and actions" });
  const field = dialog.getByRole("combobox");
  await expect(field).toBeFocused();
  await field.press("ArrowRight");
  await expect(dialog.getByRole("tab", { name: "Chats", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("option", { name: /Research notes/ })).toBeVisible();
  await field.press("ArrowRight");
  await expect(dialog.getByRole("tab", { name: "Projects", exact: true })).toHaveAttribute("aria-selected", "true");
  await field.press("Enter");
  await expect(page).toHaveURL(/\/projects\?id=5/);
});

test("a saved chat shows its messages and loads earlier ones", async ({ page }) => {
  const messages = Array.from({ length: 80 }, (_, index) => ({ id: index + 1, sender: index % 2 ? "bot" : "user", content: `${index % 2 ? "Answer" : "Question"} ${index + 1}` }));
  await page.route("**/api/chat/history/31**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const before = Number(query.get("before")) || Infinity;
    const limit = Number(query.get("limit")) || 60;
    const older = messages.filter((message) => message.id < before);
    return route.fulfill({ json: older.slice(-limit), headers: { "X-Has-More": older.length > limit ? "1" : "0" } });
  });
  await page.goto("/chat?id=31");
  const log = page.getByRole("log");
  await expect(log.getByText("Answer 80", { exact: true })).toBeVisible();
  await expect(log.getByText("Question 1", { exact: true })).toHaveCount(0);
  await log.hover();
  await expect.poll(async () => {
    await page.mouse.wheel(0, -4000);
    const older = log.getByRole("button", { name: /earlier|older/i });
    if (await older.isVisible()) await older.click();
    return log.getByText("Question 1", { exact: true }).count();
  }).toBeGreaterThan(0);
});
