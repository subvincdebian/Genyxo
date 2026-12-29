import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi, user } from "./fixtures";

const ago = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString();
const usageDays = Array.from({ length: 30 }, (_, index) => ({
  date: ago(29 - index).slice(0, 10),
  credits: 4 + ((index * 7) % 11),
  requests: 2 + (index % 5),
}));
const shapes: Record<string, unknown> = {
  "/profile/data/shares": {
    items: [
      {
        conversationId: 11,
        title: "Trip to Lviv",
        url: "http://localhost/share/a",
        sharedAt: ago(2),
        upToDate: true,
      },
      {
        conversationId: 12,
        title: "Budget",
        url: "http://localhost/share/b",
        sharedAt: ago(40),
        upToDate: false,
      },
    ],
  },
  "/profile/data/files": {
    items: [
      [1, "plan.pdf", "file", 240_000, 1],
      [2, "photo.png", "image", 2_400_000, 3],
      [3, "script.ts", "code", 1_200, 60],
    ].map(([id, name, type, bytes, days]) => ({
      id,
      name,
      type,
      url: null,
      favorite: false,
      conversationId: 11,
      conversation: "Trip to Lviv",
      bytes,
      createdAt: ago(Number(days)),
    })),
  },
  "/profile/data/ratings": {
    items: [
      {
        conversationId: 11,
        messageId: 21,
        rating: "up",
        title: "Trip to Lviv",
        model: "google/gemini-3.5-flash",
        createdAt: ago(1),
        text: "Take the morning train.",
      },
      {
        conversationId: 12,
        messageId: 22,
        rating: "down",
        title: "Budget",
        model: "openai/gpt-6-luna",
        createdAt: ago(5),
        text: "Spend less on coffee.",
      },
    ],
  },
  "/profile/data/devices": [
    {
      id: "a".repeat(64),
      name: null,
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64) Chrome/140.0 Safari/537",
      ip: "192.0.2.1",
      createdAt: ago(9),
      lastUsedAt: ago(0),
      current: true,
      legacy: false,
    },
    {
      id: "b".repeat(64),
      name: "Work phone",
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 19) Safari/604",
      ip: "192.0.2.2",
      createdAt: ago(90),
      lastUsedAt: ago(20),
      current: false,
      legacy: false,
    },
  ],
  "/profile/sessions": [{}, {}],
  "/profile/security": {
    emailVerified: true,
    hasPassword: true,
    providers: [],
  },
  "/profile/security-history": {
    items: [
      {
        id: "1",
        userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0",
        ip: "192.0.2.1",
        createdAt: ago(1),
      },
    ],
    nextCursor: null,
  },
  "/profile/data/usage": {
    totalCredits: 262,
    requests: 120,
    previousCredits: 200,
    previousRequests: 130,
    days: usageDays,
    models: [
      { name: "openai/gpt-6-luna", credits: 162, requests: 70 },
      { name: "google/gemini-4-argon", credits: 100, requests: 50 },
    ],
    projects: [
      { id: 5, name: "Site", answers: 40 },
      { id: null, name: null, answers: 80 },
    ],
  },
  "/profile/data/deletion": { pending: false, dueAt: null, days: 14 },
  "/profile/transactions": {
    items: [
      {
        id: 1,
        type: "PURCHASE",
        status: "APPROVED",
        amount: 9.99,
        creditsAmount: 500,
        description: "Starter pack",
        createdAt: ago(4),
      },
      {
        id: 2,
        type: "SPEND",
        status: "APPROVED",
        amount: 0,
        creditsAmount: 5,
        description: "openai/gpt-6-luna",
        createdAt: ago(1),
      },
    ],
    meta: { totalItems: 2, totalPages: 1, currentPage: 1 },
  },
  "/chat/workspace/memory": {
    items: [
      {
        id: 1,
        content: "Prefers short answers",
        enabled: true,
        projectId: null,
        createdAt: ago(3),
      },
      {
        id: 2,
        content: "The site runs on Next.js",
        enabled: false,
        projectId: 5,
        createdAt: ago(8),
      },
    ],
  },
  "/chat/workspace/projects": [{ id: 5, name: "Site" }],
  "/chat/workspace/conversations": {
    items: [
      {
        id: 31,
        title: "Old recipe",
        publicId: "00000000-0000-4000-8000-000000000031",
        createdAt: ago(100),
      },
    ],
    hasMore: false,
  },
};

async function openSettings(page: Page, hash: string) {
  let proven = false;
  let preferences: Record<string, unknown> = {
    memory: true,
    timezone: "UTC",
    customInstructions: "Be brief.",
    responseLanguage: "auto",
    instructionSets: [{ id: "s1", name: "Work", text: "Be brief." }],
    tools: {},
    sites: { only: false, list: [{ host: "github.com", allow: true }] },
    defaultModel: null,
  };
  const sent: { method: string; path: string; body: unknown }[] = [];
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    const request = route.request();
    const method = request.method();
    if (method !== "GET" && !path.startsWith("/auth/"))
      sent.push({
        method,
        path,
        body: request.postData() ? request.postDataJSON() : null,
      });
    if (path === "/chat/workspace/preferences") {
      if (method === "PATCH")
        preferences = { ...preferences, ...request.postDataJSON() };
      await route.fulfill({ json: preferences });
      return true;
    }
    if (path === "/profile/data/proof") {
      const { code } = request.postDataJSON();
      if (code && code !== "123456") {
        await route.fulfill({ status: 400, json: { message: "Wrong code" } });
        return true;
      }
      if (code) proven = true;
      await route.fulfill({ json: { confirmed: proven } });
      return true;
    }
    if (path === "/profile/data/deletion" && method === "POST") {
      await route.fulfill({
        json: { pending: true, dueAt: ago(-14), days: 14 },
      });
      return true;
    }
    if (path === "/profile/data/deletion/cancel") {
      await route.fulfill({ json: shapes["/profile/data/deletion"] });
      return true;
    }
    if (path === "/profile/data/export") {
      const part = new URL(request.url()).searchParams.get("part");
      await route.fulfill({
        json: { items: [{ id: 1, title: `one ${part}` }], next: null },
      });
      return true;
    }
    if (method === "GET" && path in shapes) {
      await route.fulfill({ json: shapes[path] });
      return true;
    }
    return false;
  });
  await page.goto(`/profile#${hash}`);
  return sent;
}
const shot = async (page: Page, name: string) => {
  if (!process.env.SETTINGS_SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({
    path: `${process.env.SETTINGS_SHOTS}/${name}.png`,
    fullPage: true,
  });
};
const heading = (page: Page, name: string) =>
  expect(page.getByRole("heading", { level: 1, name })).toBeVisible({
    timeout: 20_000,
  });

test("shared chats: filter, open a menu, close a link and undo", async ({
  page,
}) => {
  const sent = await openSettings(page, "data");
  await heading(page, "Data");
  await shot(page, "data");
  await page.getByRole("button", { name: "Shared chats: Manage" }).click();
  await heading(page, "Shared chats");
  await expect(page).toHaveURL(/#data\/shared$/);
  const list = page.getByRole("table", { name: "Shared chats" });
  await expect(list.getByText("Budget")).toBeVisible();
  await shot(page, "shared");
  await page.getByRole("button", { name: "Filter and sort" }).click();
  await page
    .getByRole("menuitemcheckbox", { name: /There are new messages/ })
    .click();
  await page.keyboard.press("Escape");
  await expect(list.getByText("Trip to Lviv")).toHaveCount(0);
  await page.reload();
  await expect(list.getByText("Budget")).toBeVisible();
  await expect(list.getByText("Trip to Lviv")).toHaveCount(0);
  await page.getByRole("button", { name: "Actions: Budget" }).click();
  await page.getByRole("menuitem", { name: "Close the link" }).click();
  await expect(page.getByText("The links no longer open")).toBeVisible();
  await page.getByRole("button", { name: "Share again" }).click();
  await expect
    .poll(() =>
      sent
        .filter(({ path }) => path.endsWith("/12/share"))
        .map(({ method }) => method)
        .join(),
    )
    .toBe("DELETE,POST");
  await page.goBack();
  await heading(page, "Data");
});

test("files: sort by size, select everything and delete after a question", async ({
  page,
}) => {
  const sent = await openSettings(page, "data/files");
  const list = page.getByRole("table", { name: "Files" });
  await expect(list.locator("[data-row]")).toHaveCount(3);
  await list.getByRole("button", { name: "Size" }).click();
  await expect(list.locator("[data-row]").first()).toContainText("script.ts");
  await list.locator("[data-row]").first().focus();
  await page.keyboard.press("Control+a");
  await expect(page.getByText("Selected: 3")).toBeVisible();
  await shot(page, "files");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Delete files?" });
  await expect(dialog).toContainText("Files: 3.");
  expect(sent.filter(({ method }) => method === "DELETE")).toHaveLength(0);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect
    .poll(() => sent.filter(({ method }) => method === "DELETE").length)
    .toBe(3);
});

test("ratings: change one and withdraw one", async ({ page }) => {
  const sent = await openSettings(page, "data/ratings");
  await page
    .getByRole("row", { name: /Spend less/ })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mark as good" }).click();
  await expect
    .poll(() => sent.at(-1))
    .toEqual({
      method: "POST",
      path: "/profile/data/ratings",
      body: { conversationId: 12, messageId: 22, rating: "up" },
    });
  await shot(page, "ratings");
  await page
    .getByRole("button", { name: "Actions: Take the morning train." })
    .click();
  await page.getByRole("menuitem", { name: "Withdraw the rating" }).click();
  await expect(page.getByText("Rating withdrawn")).toBeVisible();
  await expect
    .poll(() => sent.at(-1)?.body)
    .toEqual({ conversationId: 11, messageId: 21, rating: null });
});

test("export saves the chosen parts and deletion asks for the email", async ({
  page,
}) => {
  const sent = await openSettings(page, "data/export");
  await page.getByRole("switch", { name: "Skills" }).click();
  await shot(page, "export");
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save to a file" }).click();
  const code = page.getByRole("dialog", { name: "Confirm it is you" });
  await code.getByRole("textbox").fill("12");
  await code.getByRole("button", { name: "Confirm" }).click();
  await expect(code.getByRole("alert")).toBeVisible();
  await shot(page, "owner-code");
  await code.getByRole("textbox").fill("654321");
  await code.getByRole("button", { name: "Confirm" }).click();
  await expect(code.getByText("wrong or has expired")).toBeVisible();
  await code.getByRole("textbox").fill("123456");
  await code.getByRole("button", { name: "Confirm" }).click();
  expect((await file).suggestedFilename()).toMatch(/^genyxo-.*\.json$/);
  await page.goto("/profile#data/delete");
  await page.getByRole("button", { name: "Delete the account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete the account?" });
  await dialog.getByRole("textbox").fill("other@example.test");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(sent.filter(({ path }) => path !== "/profile/data/proof")).toHaveLength(0);
  await dialog.getByRole("textbox").fill(user.email);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(
    page.getByText("Until then everything works as usual."),
  ).toBeVisible();
  await shot(page, "delete");
  await page.getByRole("button", { name: "Keep the account" }).click();
  await expect(page.getByText("Your account stays")).toBeVisible();
});

test("abilities and sites save to the account", async ({ page }) => {
  const sent = await openSettings(page, "abilities");
  await page.getByRole("switch", { name: "Internet search" }).click();
  await expect.poll(() => sent.at(-1)?.body).toEqual({ tools: { web: false } });
  await shot(page, "abilities");
  await page
    .getByRole("button", { name: "Sites for the agent: Manage" })
    .click();
  await page.getByRole("button", { name: "Add a list" }).click();
  await page
    .getByRole("textbox", { name: "Site address" })
    .fill("https://www.Example.com/page\nnot a site\nwikipedia.org");
  await page.getByRole("dialog").getByRole("button", { name: "Block" }).click();
  await expect
    .poll(() => sent.at(-1)?.body)
    .toEqual({
      sites: {
        only: false,
        list: [
          { host: "github.com", allow: true },
          { host: "example.com", allow: false },
          { host: "wikipedia.org", allow: false },
        ],
      },
    });
  await shot(page, "sites");
});

test("instruction sets and facts", async ({ page }) => {
  const sent = await openSettings(page, "personalization");
  await page
    .getByRole("textbox", { name: "Custom instructions" })
    .fill("Explain like a teacher.");
  await page.getByRole("button", { name: "Save as a set" }).click();
  await page.getByRole("textbox", { name: "Set name" }).fill("Study");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("row", { name: /Study/ })).toBeVisible();
  await shot(page, "sets");
  const actions = page.getByRole("button", { name: "Actions: Work" });
  await actions.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await actions.click();
  await page.getByRole("menuitem", { name: "Use this set" }).click();
  await expect(
    page.getByRole("textbox", { name: "Custom instructions" }),
  ).toHaveValue("Be brief.");
  await page.getByRole("button", { name: "Facts: Manage" }).click();
  await heading(page, "Facts");
  await page
    .getByRole("button", { name: "Actions: Prefers short answers" })
    .click();
  await page.getByRole("menuitem", { name: "Forget" }).click();
  await expect(page.getByText("Forgotten")).toBeVisible();
  await expect.poll(() => sent.at(-1)?.path).toBe("/chat/workspace/memory/1");
  await shot(page, "facts");
});

test("time balance keeps breaks and quiet hours", async ({ page }) => {
  await openSettings(page, "wellbeing");
  await heading(page, "Time balance");
  await page
    .getByRole("switch", { name: "Hold notifications in quiet hours" })
    .click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByLabel("From", { exact: true })).toHaveCount(2);
  await shot(page, "wellbeing");
  await page.reload();
  await expect(page.getByLabel("From", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Restore default settings" }).click();
  await expect(page.getByLabel("From", { exact: true })).toHaveCount(1);
});

test("devices can be renamed and signed out", async ({ page }) => {
  const sent = await openSettings(page, "security/sessions");
  await page.getByRole("button", { name: "Actions: Work phone" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Device name" }).fill("My phone");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("row", { name: /My phone/ })).toBeVisible();
  await shot(page, "devices");
  await page.getByRole("button", { name: "Actions: My phone" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("row", { name: /My phone/ })).toHaveCount(0);
  await expect
    .poll(() => sent.at(-1)?.path)
    .toBe(`/profile/sessions/${"b".repeat(64)}/revoke`);
});

test("keyboard: several shortcuts, conflicts and the changed filter", async ({
  page,
}) => {
  await openSettings(page, "keyboard");
  await page
    .getByRole("button", { name: "Add a shortcut for New chat" })
    .click();
  await page.keyboard.press("Control+Alt+KeyY");
  await expect(
    page.getByRole("button", { name: "Change shortcut for New chat" }),
  ).toHaveCount(2);
  await page.getByRole("radio", { name: "Changed: 1" }).click();
  await expect(page.getByRole("switch", { name: /^Enable / })).toHaveCount(1);
  await shot(page, "keyboard");
  await page.getByRole("button", { name: "Restore: New chat" }).click();
  await expect(page.getByText("Nothing found")).toBeVisible();
});

test("own themes, code look and the settings file", async ({ page }) => {
  await openSettings(page, "appearance");
  await page.getByRole("button", { name: "Save the current one" }).click();
  await page.getByRole("textbox", { name: "Theme name" }).fill("Evening");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("row", { name: /Evening/ })).toBeVisible();
  await page.getByRole("switch", { name: "Switch by time" }).click();
  await expect(page.getByLabel("Light from")).toBeVisible();
  await shot(page, "appearance");
  await page.goto("/profile#general");
  const file = page.waitForEvent("download");
  await page
    .getByRole("region", { name: "Move settings" })
    .or(page.locator("section", { hasText: "Settings file" }))
    .getByRole("button", { name: "Save" })
    .click();
  const path = await (await file).path();
  await page.evaluate(() => localStorage.removeItem("genyxo.personal.v1"));
  await page
    .locator("section", { hasText: "Settings file" })
    .locator('input[type="file"]')
    .setInputFiles({
      name: "settings.json",
      mimeType: "application/json",
      buffer: await (await import("node:fs/promises")).readFile(path),
    });
  await expect(page.getByText("Settings are applied")).toBeVisible();
  await page.goto("/profile#appearance");
  await expect(page.getByRole("row", { name: /Evening/ })).toBeVisible();
});

test("usage, transactions, archive and history use the same list", async ({
  page,
}) => {
  await openSettings(page, "usage");
  await expect(page.getByText("At this pace, enough for")).toBeVisible();
  await shot(page, "usage");
  await page.goto("/profile#billing");
  await expect(page.getByRole("row", { name: /Starter pack/ })).toBeVisible();
  await shot(page, "billing");
  await page.goto("/profile#archive");
  await expect(page.getByRole("row", { name: /Old recipe/ })).toBeVisible();
  await page.goto("/profile#security/history");
  await expect(page.getByRole("row", { name: /192\.0\.2\.1/ })).toBeVisible();
});

test("search opens a nested page and phones have no sideways scroll", async ({
  page,
}) => {
  await openSettings(page, "general");
  await page
    .getByRole("searchbox", { name: "Search settings" })
    .fill("export parts");
  await page.getByRole("link", { name: /What to save/ }).click();
  await heading(page, "Save my data");
  await page.setViewportSize({ width: 375, height: 812 });
  for (const hash of [
    "data/files",
    "data/shared",
    "wellbeing",
    "keyboard",
    "usage",
    "appearance",
    "security/sessions",
    "personalization",
  ]) {
    await page.goto(`/profile#${hash}`);
    await page.waitForTimeout(600);
    await shot(page, `small-${hash.replace("/", "-")}`);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
      hash,
    ).toBeLessThanOrEqual(0);
  }
});

test("the menu shows the open section and phones start at the top", async ({
  page,
}) => {
  await openSettings(page, "usage");
  await heading(page, "Usage");
  await expect(
    page.locator('#settings-sections [aria-current="page"]'),
  ).toBeInViewport();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/profile#data");
  await heading(page, "Data");
  expect(await page.evaluate(() => scrollY)).toBe(0);
});
