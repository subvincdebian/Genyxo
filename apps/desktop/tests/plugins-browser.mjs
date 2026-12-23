import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../dist", import.meta.url)));
const { chromium } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("@playwright/test");
const { PLUGINS } = await import(
  "../../backend/src/integrations/plugins.ts"
);
const CATEGORIES = [...new Set(PLUGINS.flatMap((item) => item.categories))]
  .sort((left, right) => (right === "popular") - (left === "popular"))
  .map((id) => ({ id, name: id, description: "" }));
const shots = process.argv[2];
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  const name = new URL(req.url, "http://x").pathname;
  const file = path.resolve(root, "." + (name === "/" ? "/index.html" : name));
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res
      .writeHead(200, {
        "content-type": types[path.extname(file)] ?? "application/octet-stream",
      })
      .end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;


function catalog() {
  const states = {
    notion: "connected",
    github: "expired",
    render: "available",
    linear: "available",
    superpowers: "available",
  };
  return {
    categories: CATEGORIES,
    encryptionAvailable: false,
    plugins: PLUGINS.map(({ auth, skill: _skill, ...plugin }) => {
      const status =
        states[plugin.id] ??
        (auth.type === "none" ? "available" : "unconfigured");
      const linked = status === "connected" || status === "expired";
      return {
        ...plugin,
        developer: "Genyxo",
        auth: { ...auth, open: auth.open === true },
        authorization: "OAuth",
        configured: plugin.id in states || auth.type === "none",
        unavailableReason: null,
        status,
        policy: "ask",
        connection: linked
          ? {
              account: "qa@example.test",
              connectedAt: "2026-12-01T10:00:00.000Z",
              tools: [{ name: "Search pages", readOnly: true }],
            }
          : null,
      };
    }),
  };
}

function bridge(plugins) {
  const callbacks = new Map();
  let next = 1;
  const qa = {
    calls: [],
    links: [],
    turns: [],
    old: false,
    skills: [
      {
        id: -1,
        name: "Clear writing",
        description: "Edit for clarity and a natural voice",
        instructions: "Edit",
        version: 1,
        isPublic: true,
      },
    ],
    connections: [],
    installed: [],
    off: false,
    copied: [],
    revealed: [],
    pins: { task: [], plugin: [], skill: [] },
    projects: ["Сайт", "Альфа"].map((name, index) => ({
      id: index + 1,
      name,
      instructions: "",
      icon: index ? "flask" : null,
      color: index ? "purple" : null,
      files: index ? [{ name: "a.txt" }] : [],
      createdAt: `2026-11-0${index + 1}T10:00:00Z`,
      updatedAt: `2026-12-0${2 - index}T10:00:00Z`,
    })),
  };
  const listed = (view) =>
    Array.from({ length: 24 }, (_, index) => ({
      id: `${["anthropics", "vercel-labs", "supabase"][index % 3]}/skills/${view}-${index}`,
      name: ["frontend-design", "web-design-guidelines", "postgres-best-practices"][index % 3],
      source: `${["anthropics", "vercel-labs", "supabase"][index % 3]}/skills`,
      installs: 1_289_663 - index * 50_000,
    }));
  const detail = (id) => {
    const own = qa.installed.find((skill) => skill.id === id);
    const github = id.startsWith("github:");
    return {
      id,
      name: github ? id.split("/").at(-1) : "frontend-design",
      description: "Guidance for distinctive, intentional visual design",
      source: github ? "acme/skills" : "anthropics/skills",
      url: "https://skills.sh/anthropics/skills/frontend-design",
      installs: github ? null : 1_289_663,
      hash: "f".repeat(64),
      partial: github,
      safety: github ? "unchecked" : id.endsWith("-1") ? "danger" : "safe",
      audits: github
        ? []
        : [{ provider: "Snyk", status: "pass", summary: "No issues" }, { provider: "Socket", status: "pass" }],
      text: `---\nname: x\n---\n# Frontend Design\n\n${"Approach this as the design lead at a studio.\n".repeat(30)}`,
      files: [{ path: "SKILL.md" }, { path: "run.py" }],
      installed: Boolean(own),
      enabled: own?.enabled ?? false,
      updateAvailable: false,
    };
  };
  window.qa = qa;
  window.isTauri = true;
  const work = {
    "plugins-list": () => plugins,
    "plugins-enable": ({ id }) => {
      const plugin = plugins.plugins.find((item) => item.id === id);
      plugin.status = "connected";
      plugin.connection = { account: null, connectedAt: null, tools: [] };
    },
    "plugins-token": ({ fields }) => {
      if (Object.values(fields).includes("wrong"))
        throw { code: "invalid", message: "Render rejected these credentials" };
      const plugin = plugins.plugins.find((item) => item.id === "render");
      plugin.status = "connected";
      plugin.connection = { account: "QA team", connectedAt: null, tools: [] };
    },
    "plugins-settings": ({ id, policy }) => {
      plugins.plugins.find((item) => item.id === id).policy = policy;
    },
    "plugins-disconnect": ({ id }) => {
      const plugin = plugins.plugins.find((item) => item.id === id);
      plugin.status = "available";
      plugin.connection = null;
    },
    "skills-list": () => ({ items: qa.skills }),
    "skills-save": (input) =>
      void (qa.skills = [
        ...qa.skills,
        { ...input, id: 50 + qa.skills.length, isPublic: false, version: 1 },
      ]),
    "skills-delete": ({ id }) =>
      void (qa.skills = qa.skills.filter((item) => item.id !== id)),
    "skills-installed": () => ({ items: qa.installed }),
    "skills-catalog": ({ view, query, page = 0 }) => {
      if (qa.off)
        throw { code: "server", message: "The skill directory is not enabled" };
      return query
        ? { items: listed("found").slice(0, 2) }
        : { items: listed(`${view}${page}`), hasMore: page === 0 };
    },
    "skills-detail": ({ id, link }) =>
      link
        ? { choices: ["one", "two"].map((name) => ({ id: `github:acme/skills@HEAD/${name}`, name })) }
        : detail(id),
    "skills-install": ({ id }) =>
      void (qa.installed = [{ ...detail(id), enabled: true }, ...qa.installed]),
    "skills-enable": ({ id, enabled }) =>
      void (qa.installed.find((skill) => skill.id === id).enabled = enabled),
    "skills-remove": ({ id }) =>
      void (qa.installed = qa.installed.filter((skill) => skill.id !== id)),
    "connections-list": () => ({ items: qa.connections }),
    "connections-save": ({ apiKey, ...input }) =>
      void qa.connections.push({
        ...input,
        id: 5,
        pluginId: "personal-api",
        hasCredentials: Boolean(apiKey),
      }),
    "connections-delete": () => void (qa.connections = []),
    "scheduled-list": () => ({
      items: [
        ["Старый отчёт", "completed", null],
        ["Погода утром", "active", "2027-02-01T08:00:00Z"],
        ["Дайджест", "active", "2027-01-01T08:00:00Z"],
        ["Счета", "paused", null],
      ].map(([title, status, nextRunAt], index) => ({
        id: index + 1,
        title,
        prompt: `Задание ${index}`,
        status,
        nextRunAt,
        schedule: { repeat: "daily", time: "08:00" },
        timezone: "Europe/Kyiv",
      })),
    }),
    "projects-list": () => ({
      items: qa.projects,
    }),
    "projects-save": ({ id, files = [], pinned, archived, ...input }) => {
      let project = qa.projects.find((item) => item.id === id);
      if (!project) {
        project = {
          id: qa.projects.length + 1,
          files: [],
          createdAt: "2026-12-05T10:00:00Z",
          updatedAt: "2026-12-05T10:00:00Z",
        };
        qa.projects = [project, ...qa.projects];
      }
      Object.assign(project, input);
      project.files = [...project.files, ...files.map(({ name }) => ({ name }))];
      if (pinned !== undefined) project.pinnedAt = pinned ? "2026-12-05" : null;
      if (archived !== undefined) project.archivedAt = archived ? "2026-12-05" : null;
      return project;
    },
    "projects-delete": ({ id }) =>
      void (qa.projects = qa.projects.filter((item) => item.id !== id)),
    "pins-list": () => qa.pins,
    "pins-save": ({ kind, id, pinned }) => {
      qa.pins[kind] = qa.pins[kind].filter((item) => item !== id);
      if (pinned) qa.pins[kind].push(id);
    },
    "conversations-list": () => ({
      items: [{ id: 9, title: "Идеи для сайта", lastActivityAt: "2026-12-01T10:00:00Z" }],
      hasMore: false,
    }),
    "conversations-update": ({ id, ...input }) => ({ id, title: "Идеи для сайта", ...input }),
    "library-list": () => ({
      items: [
        {
          id: 1,
          name: "Заметки",
          type: "document",
          content: "Текст",
          createdAt: "2026-12-01T10:00:00Z",
        },
      ],
      hasMore: false,
    }),
    "models-list": () => ({ auto: "auto", items: [] }),
  };
  window.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label: "main" },
      currentWebview: { label: "main", windowLabel: "main" },
    },
    transformCallback(callback) {
      callbacks.set(next, callback);
      return next++;
    },
    unregisterCallback: (id) => callbacks.delete(id),
    async invoke(name, input) {
      if (name === "desktop_account_status")
        return { state: "signed-in", canSignIn: false, workspace: true };
      if (name === "desktop_open_link") return void qa.links.push(input.url);
      if (name === "desktop_workspace_stream") {
        qa.turns.push(input.turn);
        return new Promise(() => {});
      }
      if (name === "desktop_workspace_call") {
        qa.calls.push([input.operation, input.input]);
        if (qa.old && /^(skills|connections)-/.test(input.operation))
          throw { code: "missing" };
        const run = work[input.operation];
        return run
          ? structuredClone(run(input.input) ?? {})
          : { items: [], hasMore: false };
      }
      if (name.startsWith("desktop_update_")) return { state: "current" };
      if (name === "desktop_code_terminal_busy") return false;
      if (name === "desktop_code_projects")
        return ["site", "api"].map((id) => ({
          id,
          name: id,
          path: `C:\\work\\${id}`,
          trusted: false,
        }));
      if (name === "desktop_code_open")
        return { id: "site", name: "site", path: "C:\\work\\site", trusted: false };
      if (name === "desktop_code_reveal") return void qa.revealed.push(input.project);
      if (name === "desktop_version") return { version: "0.2.0" };
      return null;
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
  headless: true,
});
const problems = [];
async function open(scheme, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({
    viewport,
    colorScheme: scheme,
    locale: "ru-RU",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6_000);
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.location().url.endsWith("/favicon.ico")
    )
      problems.push(message.text());
  });
  await page.addInitScript(bridge, catalog());
  await page.addInitScript(
    (theme) =>
      localStorage.setItem(
        "genyxo.desktop.appearance.v1",
        JSON.stringify({ appearance: { theme }, lang: "ru" }),
      ),
    scheme,
  );
  await page.goto(origin);
  if (viewport.width < 760)
    await page.getByRole("button", { name: /^Показать панель/ }).click();
  await page.getByRole("button", { name: "Плагины", exact: true }).click();
  await page.getByRole("heading", { name: "Популярные" }).waitFor();
  return page;
}
const shot = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
};
const button = (page, name) => page.getByRole("button", { name, exact: true });
const fits = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".gx-scroll")].every(
      (item) => item.scrollWidth <= item.clientWidth,
    ),
  );

try {
  const page = await open("dark");
  await shot(page, "catalog");
  assert.ok(await fits(page));
  assert.equal(await page.locator(".px-strip .px-tile").count(), 2);
  assert.ok(
    await page
      .locator(".px-row .px-logo:visible")
      .evaluateAll((all) =>
        all.every((image) => image.complete && image.naturalWidth > 0),
      ),
  );
  assert.ok(!(await page.locator("body").innerText()).includes("_KEY"));

  const search = page.getByRole("searchbox", { name: "Поиск плагинов" });
  await search.fill("google");
  await page.getByRole("heading", { name: "Результаты" }).waitFor();
  assert.ok((await page.locator(".px-row").count()) >= 2);
  await search.fill("zzzz");
  await page.getByText("Ничего не найдено").waitFor();
  await search.fill("");

  await button(page, "Разработка").click();
  await page.getByRole("heading", { level: 1, name: "Разработка" }).waitFor();
  assert.ok(await page.locator(".px-row").count());
  await shot(page, "category");
  await page.locator(".px-crumbs button").click();

  await page.locator(".px-strip").getByRole("button", { name: "Notion" }).click();
  await page.getByText("Подключён как qa@example.test").waitFor();
  await shot(page, "plugin");
  assert.ok(await fits(page));
  await page.locator(".px-allow button").first().click();
  await page.getByRole("menuitemradio", { name: /безопасные/ }).click();
  await page.locator(".px-allow", { hasText: "Разрешить безопасные" }).waitFor();
  const prompt = await page.locator(".px-prompt").nth(1).innerText();
  await page.locator(".px-prompt").nth(1).click();
  const draft = await page.locator("textarea").inputValue();
  assert.ok(draft.length > 10 && prompt.includes(draft));
  assert.equal(await page.evaluate(() => window.qa.turns.length), 0);
  await page.locator("textarea").fill("");

  await button(page, "Плагины").click();
  await search.fill("zoom");
  const zoom = page.locator('.px-row[data-status="unconfigured"]', {
    hasText: "Zoom",
  });
  await zoom.getByText("Скоро", { exact: true }).waitFor();
  assert.equal(await button(page, "Подключить Zoom").count(), 0);
  await button(page, "О плагине Zoom").click();
  await page.getByText("В разработке", { exact: true }).waitFor();
  assert.ok(await button(page, "Скоро").isDisabled());
  assert.ok(await page.locator(".px-prompt").first().isDisabled());
  await shot(page, "soon");
  await page.locator(".px-crumbs button").click();
  await search.fill("render");
  await button(page, "Подключить Render").click();
  const key = page.locator('.px-token input[type="password"]').first();
  await key.fill("wrong");
  await page.locator(".px-token footer .gx-button").click();
  await page.getByText("Render rejected these credentials").waitFor();
  await key.fill("synthetic");
  await page.locator(".px-token footer .gx-button").click();
  await page.getByText("Подключён как QA team").waitFor();
  assert.equal(await key.inputValue(), "");
  await button(page, "Ещё действия").click();
  await page.getByRole("menuitem", { name: "Отключить" }).click();
  await page.locator("dialog").getByRole("button", { name: "Отключить" }).click();
  await page.getByText("Подключить своим ключом").waitFor();

  await page.locator(".px-crumbs button").click();
  await page.getByRole("tab", { name: "Личные", exact: true }).click();
  await page.getByRole("button", { name: /Свой API/ }).click();
  await page.getByLabel("Название").fill("Мой API");
  await page.getByLabel("Адрес HTTPS").fill("http://example.test");
  assert.ok(await button(page, "Сохранить").isDisabled());
  await page.getByLabel("Адрес HTTPS").fill("https://example.test/api");
  await button(page, "Сохранить").click();
  await page.getByText("https://example.test/api").waitFor();
  await shot(page, "personal");

  await page.getByRole("tab", { name: "Навыки" }).click();
  await page.locator(".px-row").nth(23).waitFor();
  await shot(page, "skills");
  await button(page, "Показать ещё").click();
  await page.locator(".px-row").nth(47).waitFor();
  await page.locator(".px-row-main").nth(1).click();
  await page.getByText("признали навык опасным").waitFor();
  assert.equal(await page.locator("dialog").getByRole("button", { name: /обавить/ }).count(), 0);
  await page.locator("dialog").getByRole("button", { name: "Закрыть" }).last().click();
  await page.locator("dialog").waitFor({ state: "detached" });
  await page.locator(".px-row-main").first().click();
  await page.getByText("Проверки безопасности пройдены").waitFor();
  await shot(page, "skill");
  await page.locator("dialog").getByRole("button", { name: "Добавить" }).click();
  await page.locator('.px-skill-state[data-added]').waitFor();
  await page.getByRole("searchbox").fill("design");
  await page.waitForFunction(() => document.querySelectorAll(".px-row").length === 2);
  await page.getByRole("searchbox").fill("");
  await button(page, "Добавить").first().click();
  await page.getByRole("menuitem", { name: "Добавить с GitHub" }).click();
  await page.locator("dialog input").fill("github.com/acme/skills");
  await button(page, "Найти").click();
  await page.locator("dialog").getByRole("button", { name: "two" }).click();
  await page.getByText("Работает частично").waitFor();
  await shot(page, "skill-github");
  await button(page, "Доверяю, добавить").click();
  await page.getByRole("tab", { name: "Мои", exact: true }).click();
  await page.getByText("Clear writing").waitFor();
  const use = page.getByRole("switch", { name: /two/ });
  await use.click();
  assert.equal(await use.getAttribute("aria-checked"), "false");
  assert.equal(
    await page.evaluate(() => window.qa.installed[0].enabled),
    false,
  );
  await button(page, "Добавить").first().click();
  await page.getByRole("menuitem", { name: "Новый навык" }).click();
  await page.getByLabel("Название").fill("Редактор");
  await page.getByLabel("Инструкции").fill("Правь текст");
  await button(page, "Сохранить").click();
  await page.locator(".px-row-main", { hasText: "Редактор" }).waitFor();
  await shot(page, "skills-mine");
  await page.locator(".px-row-main", { hasText: "Редактор" }).click();
  await page.locator("dialog").getByRole("button", { name: "Новый чат" }).click();
  await page.locator(".gx-mode", { hasText: "Редактор" }).waitFor();
  await shot(page, "skill-chat");
  await page.locator("textarea").fill("Привет");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length === 1);
  assert.equal(await page.evaluate(() => window.qa.turns[0].presetId), 51);

  const filters = await open("dark");
  const pick = async (name) => {
    await button(filters, "Фильтр и сортировка").click();
    await filters.getByRole("menuitemradio", { name, exact: true }).click();
  };
  const tab = async (name) => {
    await button(filters, name).first().click();
    await filters.getByRole("heading", { level: 1, name }).waitFor();
  };
  const names = () => filters.locator(".gx-list strong").allInnerTexts();
  await pick("Подключённые");
  await filters.waitForFunction(() => document.querySelectorAll(".px-row").length === 2);
  await pick("Все");
  await pick("По названию");
  const sorted = await filters.locator(".px-row strong > span").allInnerTexts();
  assert.equal(sorted.length, 69);
  assert.deepEqual(sorted, [...sorted].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })));
  await button(filters, "Фильтр и сортировка").click();
  await shot(filters, "filter-plugins");
  await filters.keyboard.press("Escape");

  await tab("По расписанию");
  assert.deepEqual(await names(), ["Дайджест", "Погода утром", "Старый отчёт", "Счета"]);
  await pick("На паузе");
  assert.deepEqual(await names(), ["Счета"]);
  await filters.keyboard.press("Control+f");
  assert.ok(await filters.getByRole("searchbox").evaluate((item) => item === document.activeElement));
  await filters.getByRole("searchbox").fill("zzz");
  await button(filters, "Сбросить").click();
  assert.equal((await names()).length, 4);
  await button(filters, "Фильтр и сортировка").click();
  await shot(filters, "filter-scheduled");
  await filters.keyboard.press("Escape");
  await tab("Проекты");
  const cards = () => filters.locator(".gx-card strong > span").allInnerTexts();
  assert.deepEqual(await cards(), ["Сайт", "Альфа"]);
  await pick("Названию");
  assert.deepEqual(await cards(), ["Альфа", "Сайт"]);
  const actions = async (name) => {
    await filters.locator(".gx-card", { hasText: name }).hover();
    await button(filters, `Действия: ${name}`).click();
    await filters.getByRole("menuitem", { name: /Скопировать ссылку/ }).waitFor();
  };
  await actions("Сайт");
  await shot(filters, "project-menu");
  await filters.keyboard.press("p");
  await filters.getByRole("heading", { name: "Закреплённые" }).waitFor();
  assert.deepEqual(await cards(), ["Сайт", "Альфа"]);
  await filters.locator(".gx-sidebar .gx-row", { hasText: /^Сайт$/ }).waitFor();
  await actions("Альфа");
  await filters.keyboard.press("u");
  await filters.locator(".gx-card i").waitFor();
  await shot(filters, "projects");
  await actions("Альфа");
  await filters.keyboard.press("a");
  await filters.getByText("Проект в архиве").waitFor();
  assert.deepEqual(await cards(), ["Сайт"]);
  await pick("Архив");
  assert.deepEqual(await cards(), ["Альфа"]);
  await actions("Альфа");
  await filters.keyboard.press("Backspace");
  await filters.locator("dialog").getByRole("button", { name: "Отмена" }).click();
  assert.deepEqual(await cards(), ["Альфа"]);
  await pick("Активные");

  await button(filters, "Новый проект").click();
  await filters.getByLabel("Название").fill("Запуск");
  await button(filters, "Значок и цвет").click();
  await filters.getByRole("radio", { name: "Синий" }).click();
  await filters.getByRole("radio", { name: "Идея" }).click();
  await shot(filters, "project-icons");
  await filters.keyboard.press("Escape");
  const context = async (name) => {
    await button(filters, "Добавить контекст").click();
    await filters.getByRole("menuitem", { name }).click();
  };
  await button(filters, "Добавить контекст").click();
  await shot(filters, "project-context");
  await filters.keyboard.press("Escape");
  await context(/репозиторий/);
  await filters.getByLabel("Ссылка").fill("https://github.com/acme/site.git");
  await filters.locator("dialog").last().getByRole("button", { name: "Добавить", exact: true }).click();
  await filters.getByText("acme/site").waitFor();
  await context(/Добавить чаты/);
  await filters.getByRole("checkbox", { name: "Идеи для сайта" }).click();
  await shot(filters, "project-chats");
  await button(filters, "Добавить · 1").click();
  await context(/локальную папку/);
  await context(/из библиотеки/);
  await filters.getByRole("checkbox", { name: "Заметки" }).click();
  await button(filters, "Добавить · 1").click();
  await filters.locator('input[type="file"]').first().setInputFiles([
    { name: "план.md", mimeType: "text/markdown", buffer: Buffer.from("# План") },
    { name: ".env", mimeType: "text/plain", buffer: Buffer.from("KEY=synthetic") },
  ]);
  await filters.getByText("Добавлено 1 из 2.").waitFor();
  assert.equal(await filters.locator(".gx-context .gx-chips li").count(), 5);
  await shot(filters, "project-new");
  await button(filters, "Создать проект").click();
  await filters.getByRole("heading", { level: 1, name: "Запуск" }).waitFor();
  await filters.locator(".gx-context .gx-chips li", { hasText: "план.md" }).waitFor();
  await filters.locator(".gx-context .gx-chips li", { hasText: "site" }).first().waitFor();
  await shot(filters, "project");
  const saves = await filters.evaluate(() =>
    window.qa.calls
      .filter(([name]) => name === "projects-save" || name === "conversations-update")
      .slice(-4)
      .map(([, input]) => input),
  );
  assert.deepEqual([saves[0].icon, saves[0].color, saves[0].id], ["bulb", "blue", undefined]);
  assert.deepEqual([saves[1].repository, saves[1].libraryIds], ["acme/site", [1]]);
  assert.deepEqual(saves[2].files.map((file) => file.name), ["план.md"]);
  assert.deepEqual(saves[3], { id: 9, projectId: 3 });
  assert.ok(!JSON.stringify(saves).includes("C:\\"));
  await tab("Библиотека");
  await pick("По названию");
  await filters.waitForFunction(() =>
    window.qa.calls.some(
      ([name, input]) => name === "library-list" && input.sort === "name",
    ),
  );
  await filters.locator(".gx-grid li").first().hover();
  await filters.getByRole("checkbox", { name: "Выбрать Заметки" }).click();
  await filters.getByText("Выбрано: 1").waitFor();
  await shot(filters, "filter-library");
  await button(filters, "Добавить в проект").click();
  await filters.getByRole("menuitem", { name: "Запуск" }).click();
  await filters.getByText("Добавлено в «Запуск»").waitFor();
  await button(filters, "Показать списком").click();
  await filters.locator(".gx-grid.is-list").waitFor();
  await shot(filters, "library-list");

  await tab("По расписанию");
  await button(filters, "Действия: Счета").click();
  await filters.getByRole("menuitem", { name: "Закрепить" }).click();
  await filters.waitForFunction(() => document.querySelector(".gx-list strong").innerText.trim() === "Счета");
  await shot(filters, "scheduled");
  await button(filters, "Действия: Дайджест").click();
  await filters.getByRole("menuitem", { name: "Дублировать" }).click();
  assert.equal(await filters.getByLabel("Название").inputValue(), "Дайджест копия");
  await button(filters, "Отмена").click();
  await filters.locator(".gx-card", { hasText: "Обзор ИИ" }).click();
  assert.equal(await filters.getByLabel("Время").inputValue(), "09:00");
  await button(filters, "Отмена").click();
  await filters.locator("dialog").waitFor({ state: "detached" });

  await button(filters, "Code").click();
  await filters.locator(".gx-card", { hasText: "api" }).hover();
  await button(filters, "Закрепить api").click();
  await filters.waitForFunction(() => document.querySelector(".gx-card strong").innerText === "api");
  await button(filters, "Действия: api").click();
  await filters.getByRole("menuitem", { name: /Проводнике/ }).click();
  assert.deepEqual(await filters.evaluate(() => window.qa.revealed), ["api"]);
  await shot(filters, "code");
  await button(filters, "Genyxo").click();
  await tab("Проекты");
  await filters.setViewportSize({ width: 720, height: 700 });
  assert.ok(await fits(filters));

  const old = await open("light");
  assert.equal(await old.locator("html").getAttribute("data-theme"), "light");
  await shot(old, "catalog-light");
  await old.evaluate(() => (window.qa.off = true));
  await old.getByRole("tab", { name: "Навыки" }).click();
  await old.getByText("Каталог навыков пока не подключён").waitFor();
  await old.getByRole("tab", { name: "Плагины" }).click();
  await old.evaluate(() => (window.qa.old = true));
  await old.getByRole("tab", { name: "Навыки" }).click();
  await button(old, "Открыть на сайте").click();
  assert.deepEqual(await old.evaluate(() => window.qa.links), [
    "https://genyxo.com/plugins?tab=skills",
  ]);
  await old.getByRole("tab", { name: "Плагины" }).click();
  await old.locator(".px-strip").getByRole("button", { name: "GitHub" }).click();
  await old.getByText("Доступ истёк").waitFor();
  await shot(old, "plugin-light");

  const small = await open("dark", { width: 720, height: 700 });
  assert.ok(await fits(small));
  await shot(small, "catalog-small");
  assert.deepEqual(problems, []);
  console.log("PASS");
} finally {
  await browser.close();
  server.close();
}
