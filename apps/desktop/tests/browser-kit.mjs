import { createServer } from "node:http";
import { readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { wav } from "../src/workspace/speech.ts";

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
    "scheduled-save": (input) => ({ ...input, id: 40, status: "active" }),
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
    "voice-transcribe": () => ({ text: "Проверь меню", language: "ru" }),
    "voice-speak": () => ({
      audio: btoa("\0".repeat(24_000 * 2)),
      mimeType: "audio/L16;codec=pcm;rate=24000",
    }),
    "models-list": () => ({ auto: "auto", items: [] }),
  };
  const folder = (id, extra = {}) => ({
    id,
    name: id,
    path: `C:\\work\\${id}`,
    trusted: false,
    mode: "ask",
    host: null,
    ...extra,
  });
  qa.folders = [folder("site"), folder("api")];
  qa.code = [];
  qa.heard = {};
  qa.branch = "main";
  qa.branches = ["main", "feature/menu"];
  qa.emit = (value) => {
    const turn = qa.turns.at(-1);
    callbacks.get(qa.heard["desktop:workspace-chat"])({
      event: "desktop:workspace-chat",
      id: 1,
      payload: { clientRequestId: turn.clientRequestId, event: value },
    });
  };
  const known = (id) => qa.folders.find((item) => item.id === id);
  const code = {
    desktop_code_trust: ({ project }) => (known(project).trusted = true),
    desktop_code_mode: ({ project, mode }) => {
      if (qa.refuse) return false;
      known(project).mode = mode;
      return true;
    },
    desktop_code_status: () => ({
      git: true,
      branch: qa.branch,
      changes: [{ path: "src/app.ts", state: "M" }],
    }),
    desktop_code_list: () => [{ name: "src", path: "src", directory: true }],
    desktop_code_files: () => ["src/app.ts", "src/menu/Menu.tsx", "README.md"],
    desktop_code_branches: () =>
      qa.branches.map((name) => ({
        name,
        current: name === qa.branch,
        worktree: null,
      })),
    desktop_code_switch: ({ branch, create }) => {
      if (create) qa.branches.push(branch);
      qa.branch = branch;
    },
    desktop_code_worktree: ({ branch }) => {
      const copy = folder(`site-${branch}`, { trusted: true });
      qa.folders.unshift(copy);
      return copy;
    },
    desktop_code_hosts: () => ["build-server"],
    desktop_code_folders: ({ host, path }) => {
      if (host === "new-server") throw "host-key";
      return {
        path: path || "/home/qa",
        folders: path ? [] : ["app", "logs"],
      };
    },
    desktop_code_connect: ({ host, path }) => {
      const remote = folder("app", { host, path });
      qa.folders.unshift(remote);
      return remote;
    },
    desktop_code_run: () => ({
      exitCode: 0,
      output: "ok",
      truncated: false,
      timedOut: false,
    }),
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
        if (qa.slow) return new Promise(() => {});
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
        return structuredClone(qa.folders);
      if (name === "desktop_code_open") return structuredClone(qa.folders[0]);
      if (name in code) {
        qa.code.push([name.slice(13), input]);
        return structuredClone(await code[name](input));
      }
      if (name === "plugin:event|listen") {
        qa.heard[input.event] = input.handler;
        return next++;
      }
      if (name === "desktop_code_reveal") return void qa.revealed.push(input.project);
      if (name === "desktop_version") return { version: "0.2.0" };
      return null;
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}

const phrase = path.join(tmpdir(), `genyxo-phrase-${process.pid}.wav`);
const rate = 16_000;
const samples = new Uint8Array(rate * 4 * 2);
const sound = new DataView(samples.buffer);
for (let index = rate; index < rate * 2; index += 1)
  sound.setInt16(
    index * 2,
    Math.sin((index * 2 * Math.PI * 220) / rate) * 9_000,
    true,
  );
await writeFile(phrase, wav(samples, rate));

export const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
  headless: true,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    `--use-file-for-fake-audio-capture=${phrase}`,
    "--autoplay-policy=no-user-gesture-required",
  ],
});
export const problems = [];
export async function open(
  scheme,
  viewport = { width: 1440, height: 900 },
  options = {},
) {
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
  if (options.live) await page.addInitScript(() => (window.isTauri = true));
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
  if (options.live) return page;
  if (viewport.width < 760)
    await page.getByRole("button", { name: /^Показать панель/ }).click();
  await page.getByRole("button", { name: "Плагины", exact: true }).click();
  await page.getByRole("heading", { name: "Популярные" }).waitFor();
  return page;
}
export const shot = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(shots, `${page.shots ?? ""}${name}.png`) });
};
export const button = (page, name) => page.getByRole("button", { name, exact: true });
export const fits = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".gx-scroll")].every(
      (item) => item.scrollWidth <= item.clientWidth,
    ),
  );
export async function finish() {
  await browser.close();
  server.close();
  await rm(phrase, { force: true });
}
