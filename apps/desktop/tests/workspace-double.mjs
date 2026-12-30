const { PLUGINS } = await import("../../backend/src/integrations/plugins.ts");
const CATEGORIES = [...new Set(PLUGINS.flatMap((item) => item.categories))]
  .sort((left, right) => (right === "popular") - (left === "popular"))
  .map((id) => ({ id, name: id, description: "" }));

export function catalog() {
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

export function bridge(plugins) {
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
    artifacts: [],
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
      name: [
        "frontend-design",
        "web-design-guidelines",
        "postgres-best-practices",
      ][index % 3],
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
        : [
            { provider: "Snyk", status: "pass", summary: "No issues" },
            { provider: "Socket", status: "pass" },
          ],
      text: `---\nname: x\n---\n# Frontend Design\n\n${"Approach this as the design lead at a studio.\n".repeat(30)}`,
      files: [{ path: "SKILL.md" }, { path: "run.py" }],
      installed: Boolean(own),
      enabled: own?.enabled ?? false,
      updateAvailable: false,
    };
  };
  window.qa = qa;
  window.isTauri = true;
  const day = (number) =>
    `2026-12-${String(number).padStart(2, "0")}T10:00:00Z`;
  const signIn = (id, agent) => ({
    id: String(id),
    userAgent: agent,
    ip: `10.0.0.${id}`,
    createdAt: day(id),
    lastUsedAt: day(id + 10),
  });
  const agents = [
    "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile Safari/604.1",
  ];
  qa.sessions = agents.map((agent, index) => signIn(index + 1, agent));
  qa.notices = [];
  qa.email = "qa@example.test";
  qa.leaving = false;
  qa.shares = [9, 8].map((id, index) => ({
    conversationId: id,
    title: ["Идеи для сайта", "План запуска"][index],
    url: `https://genyxo.com/share/qa-${id}`,
    sharedAt: day(id),
    upToDate: index === 0,
  }));
  qa.files = [
    ["обложка.png", "image", 2_400_000],
    ["отчёт.pdf", "document", 180_000],
    ["parser.ts", "code", 4_200],
  ].map(([name, type, bytes], index) => ({
    id: index + 1,
    name,
    type,
    url: null,
    favorite: false,
    conversationId: index ? 9 : null,
    conversation: index ? "Идеи для сайта" : null,
    bytes,
    createdAt: day(index + 2),
  }));
  qa.facts = [
    ["Пишет на TypeScript", null],
    ["Любит короткие ответы", 1],
  ].map(([content, projectId], index) => ({
    id: index + 1,
    content,
    enabled: true,
    projectId,
    createdAt: day(index + 1),
  }));
  qa.preferences = {
    customInstructions: "Отвечай коротко",
    responseLanguage: "auto",
    memory: true,
    autoCredits: false,
    autoCreditsReady: true,
    instructionSets: [
      { id: "work", name: "Работа", text: "Отвечай коротко" },
      { id: "study", name: "Учёба", text: "Объясняй по шагам" },
    ],
    tools: {},
    sites: {
      only: false,
      list: [
        { host: "github.com", allow: true },
        { host: "ads.example.com", allow: false },
      ],
    },
    defaultModel: null,
  };
  qa.desktop = {
    tray: false,
    closeToTray: false,
    startHidden: false,
    awake: "off",
    quick: true,
    quickKey: "Ctrl+Alt+Space",
    dictate: false,
    dictateKey: "Ctrl+Alt+KeyD",
    talk: false,
    talkKey: "Ctrl+Alt+KeyG",
    select: false,
    selectKey: "Ctrl+Alt+KeyW",
    downloads: null,
    askWhere: false,
    cacheLimit: 0,
  };
  qa.autostart = false;
  qa.quick = [];
  const desk = () => ({
    ...qa.desktop,
    autostart: qa.autostart,
    downloadsFolder: "C:\\Users\\qa\\Downloads",
    refused: [],
  });
  qa.avatar = null;
  qa.interactions = {};
  const account = {
    "interactions-get": () => qa.interactions,
    "interactions-save": (patch) => {
      if (qa.outdated) throw { code: "missing" };
      qa.interactions = { ...qa.interactions, ...patch };
      return qa.interactions;
    },
    "notifications-list": () => ({ items: qa.notices, hasMore: false }),
    "account-overview": () => ({
      credits: 48.5,
      hasAvatar: Boolean(qa.avatar),
      hasPassword: true,
      emailVerified: true,
      providers: ["google", "github"],
    }),
    "account-avatar": () => qa.avatar ?? {},
    "name-save": ({ name }) => {
      qa.name = name;
    },
    "avatar-save": ({ avatar }) => {
      const [head, data] = avatar.split(",");
      qa.avatar = data ? { mimeType: /:(.+);/.exec(head)[1], data } : null;
    },
    "account-sessions": () => ({ items: qa.sessions, hasMore: false }),
    "session-revoke": ({ id }) => {
      qa.sessions = qa.sessions.filter((item) => item.id !== id);
    },
    "account-history": ({ cursor }) => ({
      items: cursor
        ? [signIn(9, agents[0])]
        : [signIn(3, agents[1]), signIn(4, agents[0])],
      nextCursor: cursor ? null : "next",
    }),
    "account-transactions": ({ page = 1, type }) => ({
      items: [
        ["PURCHASE", 100, "Pack 100"],
        ["SPEND", -1.25, "GPT request"],
        ["REFUND", 2, "Failed request"],
      ]
        .filter(([kind]) => !type || kind === type)
        .map(([kind, credits, description], index) => ({
          id: page * 10 + index,
          type: kind,
          amount: credits,
          creditsAmount: credits,
          description,
          createdAt: day(20 - page),
        })),
      hasMore: page < 2,
    }),
    "account-purchases": () => ({
      items: [
        {
          id: 5,
          packName: "100 credits",
          pack: "100 credits",
          credits: 100,
          amount: 10,
          currency: "USD",
          status: "paid",
          createdAt: day(12),
        },
      ],
      hasMore: false,
    }),
    "account-receipt": () => ({ number: "GX-5", data: btoa("%PDF-1.7") }),
    "session-rename": ({ id, name }) =>
      void (qa.sessions.find((item) => item.id === id).name = name),
    "account-shares": () => ({ items: qa.shares }),
    "account-files": () => ({ items: qa.files }),
    "library-delete": ({ id }) =>
      void (qa.files = qa.files.filter((item) => item.id !== id)),
    "account-ratings": () => ({
      items: [
        ["up", "Берите простой шрифт и две краски", "auto"],
        ["down", "Начните с логотипа", "gpt"],
      ].map(([rating, text, model], index) => ({
        conversationId: 9 - index,
        messageId: 2 + index,
        rating,
        title: "Идеи для сайта",
        model,
        text,
        createdAt: day(4 + index),
      })),
    }),
    "account-usage": ({ from, to }) => {
      if (qa.oldServer) throw { code: "outdated" };
      const length = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
      return {
        totalCredits: 84.5,
        requests: 212,
        previousCredits: 60,
        previousRequests: 240,
        days: Array.from({ length }, (_, index) => ({
          date: new Date(Date.parse(from) + index * 86_400_000)
            .toISOString()
            .slice(0, 10),
          credits: index % 6 === 5 ? 0 : 1 + ((index * 7) % 9) / 2,
        })),
        models: [
          { name: "auto", credits: 60, requests: 160 },
          { name: "gpt", credits: 24.5, requests: 52 },
        ],
        projects: [
          { id: 1, name: "Сайт", answers: 90 },
          { id: null, name: null, answers: 122 },
        ],
      };
    },
    "account-export": ({ part, after }) => ({
      items: after
        ? []
        : part === "chats"
          ? [{ id: 9, title: "Идеи для сайта", createdAt: day(1) }]
          : part === "messages"
            ? [
                { id: 1, conversationId: 9, sender: "user", content: "Привет" },
                { id: 2, conversationId: 9, sender: "bot", content: "Да" },
              ]
            : [],
      next: null,
    }),
    "account-proof": ({ code }) => {
      if (code && code.replace(/\s/g, "") !== "123456")
        throw { code: "invalid" };
      if (code) qa.owner = true;
      return { confirmed: Boolean(qa.owner) };
    },
    "account-deletion": ({ action, email }) => {
      if (action === "request") {
        if (email !== qa.email) throw { code: "invalid" };
        qa.leaving = true;
      }
      if (action === "cancel") qa.leaving = false;
      return {
        pending: qa.leaving,
        dueAt: qa.leaving ? "2027-01-08T10:00:00Z" : null,
        days: 14,
      };
    },
    "plugin-action": ({ id, action }) => {
      qa.asked ??= {};
      if (action !== "status")
        qa.asked[id] = action === "confirm" ? "done" : "cancelled";
      const status = qa.asked[id] ?? "pending";
      return {
        id,
        status,
        preview: {
          title: "Send email",
          fields: [
            { label: "To", value: "anna@example.com" },
            { label: "Subject", value: "Launch plan" },
          ],
          body: "Hi Anna,\nThe plan is attached.",
        },
        result:
          status === "done"
            ? { summary: "Send email — done", url: "https://mail.google.com/" }
            : null,
      };
    },
    "preferences-get": () => qa.preferences,
    "preferences-save": (patch) =>
      (qa.preferences = { ...qa.preferences, ...patch }),
    "memory-list": () => ({ items: qa.facts }),
    "memory-save": ({ id, ...patch }) => {
      const known = qa.facts.find((item) => item.id === id);
      const fact = {
        id: known?.id ?? 90 + qa.facts.length,
        enabled: true,
        projectId: null,
        createdAt: day(20),
        ...known,
        ...patch,
      };
      qa.facts = [fact, ...qa.facts.filter((item) => item !== known)];
      return fact;
    },
    "memory-delete": ({ id }) =>
      void (qa.facts = qa.facts.filter((item) => item.id !== id)),
    "account-referrals": () => ({
      balance: 12,
      invitedCount: 3,
      referralLink: "https://genyxo.com/?ref=qa",
    }),
  };
  const work = {
    ...account,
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
        ? {
            choices: ["one", "two"].map((name) => ({
              id: `github:acme/skills@HEAD/${name}`,
              name,
            })),
          }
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
    "scheduled-runs": () => ({
      items: [
        ["2026-12-27T08:00:00Z", "ok", null, 5],
        ["2026-12-26T08:00:00Z", "failed", "Сервис не ответил", null],
      ].map(([at, status, error, conversationId]) => ({
        at,
        finishedAt: at.replace("00:00Z", "00:42Z"),
        status,
        error,
        cost: error ? 0 : 1.4,
        conversationId,
      })),
    }),
    "trash-list": () => ({
      items: [
        ["chat", 71, "Удалённый чат"],
        ["project", 72, "Старый проект"],
      ].map(([kind, id, name]) => ({
        kind,
        id,
        name,
        deletedAt: "2026-12-20T10:00:00Z",
        expiresAt: "2027-01-19T10:00:00Z",
      })),
    }),
    "trash-restore": (input) => {
      qa.restored = [...(qa.restored ?? []), input];
      const project = qa.removed?.find((item) => item.id === input.id);
      if (input.kind === "project" && project)
        qa.projects = [...qa.projects, project];
    },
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
      project.files = [
        ...project.files,
        ...files.map(({ name }) => ({ name })),
      ];
      if (pinned !== undefined) project.pinnedAt = pinned ? "2026-12-05" : null;
      if (archived !== undefined)
        project.archivedAt = archived ? "2026-12-05" : null;
      return project;
    },
    "projects-delete": ({ id }) => {
      qa.removed = qa.projects.filter((item) => item.id === id);
      qa.projects = qa.projects.filter((item) => item.id !== id);
    },
    "pins-list": () => qa.pins,
    "pins-save": ({ kind, id, pinned }) => {
      qa.pins[kind] = qa.pins[kind].filter((item) => item !== id);
      if (pinned) qa.pins[kind].push(id);
    },
    "conversations-list": ({ archived }) => ({
      items: qa.chats.filter(
        (item) => Boolean(item.archivedAt) === (archived === true),
      ),
      hasMore: false,
    }),
    "conversations-update": ({ id, pinned, archived, ...input }) => {
      const chat = qa.chats.find((item) => item.id === id);
      Object.assign(chat, input);
      if (pinned !== undefined) chat.pinnedAt = pinned ? "2026-12-01" : null;
      if (archived !== undefined)
        chat.archivedAt = archived ? "2026-12-01" : null;
      return chat;
    },
    "conversations-messages": ({ id }) => ({
      items: qa.messages[id] ?? [],
      hasMore: false,
      state: qa.states[id] ?? {},
    }),
    "conversations-mark": ({ id, messageId, chapter, rating }) => {
      const state = (qa.states[id] ??= { chapters: [], ratings: {} });
      if (qa.refuseMark) throw { code: "server" };
      if (rating !== undefined)
        state.ratings = rating ? { [messageId]: rating } : {};
      if (chapter !== undefined)
        state.chapters = chapter ? [{ messageId, title: chapter }] : [];
      return state;
    },
    "conversations-fork": ({ id, title }) => {
      const copy = {
        ...qa.chats.find((item) => item.id === id),
        id: 40,
        title,
        forkedFrom: id,
        pinnedAt: null,
      };
      qa.chats.unshift(copy);
      qa.messages[40] = qa.messages[id];
      qa.states[40] = {
        forkedFrom: {
          id,
          title: qa.chats.find((item) => item.id === id).title,
        },
      };
      return copy;
    },
    "conversations-share": ({ id, action }) => {
      if (action === "link") return { url: "https://genyxo.com/c/key" };
      if (action === "create") qa.shared = id;
      if (action === "delete") qa.shared = null;
      return qa.shared === id
        ? {
            shared: true,
            url: "https://genyxo.com/share/abc",
            sharedAt: "2026-12-01",
            upToDate: true,
          }
        : { shared: false };
    },
    "library-create": (input) => {
      const known = qa.kept.find((item) => item.name === input.name);
      const item = {
        id: known?.id ?? 50 + qa.kept.length,
        createdAt: new Date().toISOString(),
        ...input,
      };
      qa.kept = [item, ...qa.kept.filter((row) => row !== known)];
      return item;
    },
    "artifacts-get": ({ id }) => {
      const file = qa.artifacts.find((item) => item.id === id);
      if (!file) throw { code: "missing" };
      return { ...file };
    },
    "artifacts-save": (input) => {
      if (qa.refuseSave) throw { code: "offline" };
      let file = qa.artifacts.find((item) => item.id === input.id);
      if (!file) {
        file = {
          id: `00000000-0000-4000-8000-${String(qa.artifacts.length + 1).padStart(12, "0")}`,
          kind: input.kind,
          revision: 0,
          conversationId: null,
          history: [],
        };
        qa.artifacts.push(file);
        qa.kept.unshift({
          id: 900 + qa.artifacts.length,
          type: "document",
          artifactId: file.id,
          url: `https://genyxo.com/api/chat/artifacts/${file.kind}/${file.id}`,
          createdAt: new Date().toISOString(),
        });
      } else if (file.revision !== input.revision) throw { code: "conflict" };
      file.title = input.title || "Untitled";
      file.content = input.content;
      file.revision += 1;
      file.history.unshift({
        revision: file.revision,
        title: file.title,
        content: file.content,
        author: input.author ?? "user",
        createdAt: new Date().toISOString(),
      });
      qa.kept.find((item) => item.artifactId === file.id).name =
        `${file.title}.${{ doc: "pdf", sheet: "xlsx", slides: "pptx", chart: "pdf", board: "pdf", design: "pdf" }[file.kind]}`;
      return { ...file };
    },
    "artifacts-versions": ({ id }) => {
      const file = qa.artifacts.find((item) => item.id === id);
      return { revision: file.revision, items: file.history };
    },
    "artifacts-version": ({ id, revision }) =>
      qa.artifacts
        .find((item) => item.id === id)
        .history.find((item) => item.revision === revision),
    "artifacts-export": ({ id, format }) => ({
      name: `${qa.artifacts.find((item) => item.id === id).title}.${format}`,
      mime: "application/octet-stream",
      data: btoa("file"),
    }),
    "artifacts-image": ({ data }) => {
      qa.picture = `data:image/png;base64,${data}`;
      return { url: "/api/chat/media/00000000-0000-4000-8000-0000000000aa" };
    },
    "artifacts-delete": ({ id }) => {
      qa.artifacts = qa.artifacts.filter((item) => item.id !== id);
      qa.kept = qa.kept.filter((item) => item.artifactId !== id);
      return { success: true };
    },
    "library-get": ({ id }) => qa.kept.find((item) => item.id === id),
    "library-list": ({ conversationId }) => ({
      items: conversationId
        ? qa.kept
        : [
            ...qa.kept,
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
    "handoff-get": () => {
      if (!qa.handoff) throw { code: "missing" };
      return qa.handoff;
    },
    "handoff-open": () => ({ success: true }),
    "handoff-save": () => ({ at: new Date().toISOString() }),
    "handoff-files": ({ place }) => ({
      items: qa.handoff.drafts.find((row) => row.place === place).files,
    }),
    "handoff-clear": () => ({ success: true }),
    "text-help": async (input) => {
      qa.helped = [...(qa.helped ?? []), input];
      await new Promise((done) => setTimeout(done, qa.helpDelay ?? 60));
      if (qa.helpFails) throw { code: "credits" };
      return {
        text: "Доброе утро! Отчёт готов, отправлю его сегодня после обеда.\n\nЕсли нужны правки, напишите до пятницы.",
        spent: 1,
      };
    },
    "meeting-part": async (input) => {
      if (qa.partFails) throw { code: qa.partFails };
      qa.parts = [...(qa.parts ?? []), input];
      return {
        text: "Анна пришлёт смету до пятницы. Запуск переносим на июнь.",
        language: "ru",
        spent: 1,
      };
    },
    "meeting-summary": async (input) => {
      qa.meetingText = input;
      await new Promise((done) => setTimeout(done, qa.summaryDelay ?? 60));
      return {
        title: "Смета и запуск",
        summary: "Обсудили смету и срок запуска.",
        points: ["Смета ещё не готова."],
        decisions: ["Запуск переносится на июнь."],
        tasks: [{ what: "Прислать смету", who: "Анна", when: "до пятницы" }],
      };
    },
    "voice-transcribe": async () => {
      const first = qa.pause;
      qa.pause = 0;
      if (first) await new Promise((resolve) => setTimeout(resolve, first));
      return { text: first ? "И ещё" : "Проверь меню", language: "ru" };
    },
    "voice-speak": () => ({
      audio: btoa(
        Array.from({ length: 48_000 }, (_, index) => {
          const time = index / 24_000;
          const wave = Math.round(
            Math.sin(time * 900) * Math.abs(Math.sin(time * 9)) * 9_000,
          );
          return String.fromCharCode(wave & 255, (wave >> 8) & 255);
        }).join(""),
      ),
      mimeType: "audio/L16;codec=pcm;rate=24000",
    }),
    "conversations-compact": () => ({
      used: 6_200,
      limit: 100_000,
      parts: { messages: 4_100, files: 0, project: 0, summary: 2_100 },
      compacted: true,
    }),
    "remote-open": ({ id }) => {
      if (qa.old) throw { code: "outdated" };
      return {
        url: `https://genyxo.com/remote/${id}#abcdefghijklmnopqrstuvwxyz012345`,
        codeUntil: Date.now() + 180_000,
        until: Date.now() + 43_200_000,
      };
    },
    "remote-sync": () => ({
      until: Date.now() + 43_200_000,
      paired: qa.paired,
      commands: qa.phone.splice(0),
    }),
    "models-list": () => ({ auto: "auto", items: qa.models ?? [] }),
    "keys-list": () => {
      if (qa.old) throw { code: "outdated" };
      return qa.keys;
    },
    "keys-save": ({ provider, apiKey, address }) => {
      if (address?.includes("192.168"))
        throw {
          code: "invalid",
          message:
            "This address cannot be used. Enter the public HTTPS address of the service's API.",
        };
      if (apiKey.includes("wrong"))
        throw {
          code: "invalid",
          message:
            "The provider did not accept your API key, or the key has no access to this model.",
        };
      qa.keys = {
        items: [
          ...qa.keys.items.filter((item) => item.provider !== provider),
          {
            provider,
            hint: apiKey.slice(-4),
            addedAt: "2026-12-27",
            address,
            name: address && new URL(address).hostname,
          },
        ],
        models: [
          ...qa.keys.models.filter((item) => item.provider !== provider),
          { id: `own/${provider}/large-1`, label: "Large 1", provider },
          { id: `own/${provider}/small-1`, label: "Small 1", provider },
        ],
      };
      return qa.keys;
    },
    "keys-refresh": () => qa.keys,
    "keys-delete": ({ provider }) => {
      const rest = (list) => list.filter((item) => item.provider !== provider);
      qa.keys = { items: rest(qa.keys.items), models: rest(qa.keys.models) };
      return qa.keys;
    },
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
  const chat = (id, title, days, extra = {}) => ({
    id,
    title,
    lastActivityAt: new Date(Date.now() - days * 86_400_000).toISOString(),
    ...extra,
  });
  qa.chats = [
    chat(9, "Идеи для сайта", 0),
    chat(8, "План запуска", 1, { unread: true }),
    chat(7, "Отчёт за месяц", 12),
    chat(6, "Старый черновик", 90, { archivedAt: "2026-09-01" }),
  ];
  qa.kept = [];
  qa.keys = { items: [], models: [] };
  qa.states = { 9: { plugins: ["notion", "github", "linear"] } };
  qa.paired = false;
  qa.phone = [];
  qa.guide = { content: "Use pnpm", digest: "1" };
  qa.pull = null;
  const minutes = (count) => Date.now() - count * 60_000;
  const job = (id, title, extra = {}) => ({
    id,
    project: "site",
    title,
    command: `npm run ${title}`,
    startedAt: minutes(3),
    finishedAt: minutes(2),
    exitCode: 0,
    stopped: false,
    ...extra,
  });
  qa.tasks = [];
  qa.made = [];
  qa.fillTasks = () => {
    qa.tasks = [
      job(13, "Запуск сайта", { finishedAt: null, exitCode: null }),
      job(12, "Проверка типов", { exitCode: 2 }),
      ...Array.from({ length: 11 }, (_, at) => job(11 - at, `Сборка ${at}`)),
    ];
  };
  qa.shared = null;
  qa.messages = {
    9: [
      {
        id: 1,
        sender: "user",
        content: "С чего начать сайт?",
        createdAt: "2026-12-01T10:00:00Z",
      },
      {
        id: 2,
        sender: "bot",
        content: "## Первые шаги\n\nОпределите цель сайта и соберите примеры.",
        createdAt: "2026-12-01T10:01:00Z",
        sources: ["https://www.example.com/guide"],
        activity: ["Loading conversation context", "Searching the web"],
      },
      {
        id: 3,
        sender: "user",
        content: "А дальше?",
        files: [
          {
            name: "бриф.pdf",
            mime_type: "application/pdf",
            mimeType: "application/pdf",
          },
        ],
        createdAt: "2026-12-01T10:02:00Z",
      },
      {
        id: 4,
        sender: "bot",
        content: "Сделайте прототип и покажите его пяти людям.",
        createdAt: "2026-12-01T10:03:00Z",
      },
    ],
  };
  qa.code = [];
  qa.heard = {};
  qa.branch = "main";
  qa.branches = ["main", "feature/menu"];
  qa.emit = (value, at = -1) => {
    const turn = qa.turns.at(at);
    callbacks.get(qa.heard["desktop:workspace-chat"])({
      event: "desktop:workspace-chat",
      id: 1,
      payload: { clientRequestId: turn.clientRequestId, event: value },
    });
  };
  const marks = { on: false, turn: 0, tool: "pick", count: 0, wish: null };
  let heard = () => {};
  qa.mark = (change) => {
    Object.assign(marks, { wish: null }, change);
    marks.turn += 1;
    heard({ ...marks, undo: marks.count > 0, redo: false });
  };
  qa.marks = ({ input }) => {
    if (input.do === "on") qa.mark({ on: true });
    if (input.do === "off") qa.mark({ on: false, count: 0 });
    if (input.do === "tool") qa.mark({ tool: input.tool });
    if (input.do === "clear") qa.mark({ count: 0 });
    if (input.do === "wait")
      return new Promise((done) => {
        heard = done;
        if (input.since !== marks.turn)
          done({ ...marks, undo: marks.count > 0, redo: false });
      });
    if (input.do === "pack")
      return {
        url: "https://shop.example/",
        title: "Магазин",
        view: { width: 800, height: 700 },
        probe: "",
        parts: { 1: ["BuyButton", "Card"] },
        marks: [
          {
            number: 1,
            kind: "spot",
            note: "Сделай кнопку крупнее",
            text: "",
            box: { x: 20, y: 40, width: 120, height: 36 },
            element: {
              kind: "button",
              name: "Купить",
              selector: "#buy",
              html: "<button id=buy>Купить</button>",
              styles: { "font-size": "16px" },
            },
            changes: [{ name: "font-size", from: "16px", to: "20px" }],
          },
        ],
      };
    return null;
  };
  qa.engine = (payload) => qa.tell("desktop:browser", payload);
  qa.chrome = (browsers) => {
    qa.link.browsers = browsers;
    qa.tell("desktop:browser-chrome", browsers);
  };
  qa.tell = (event, payload) =>
    callbacks.get(qa.heard[event])({ event, id: 1, payload });
  qa.petAway = () =>
    callbacks.get(qa.heard["desktop:pet-away"])({
      event: "desktop:pet-away",
      id: 1,
      payload: null,
    });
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
    desktop_code_worktrees: () =>
      [
        ["site-menu", 48_000_000, 0],
        ["site-cart", 51_000_000, 3],
      ].map(([name, bytes, edits]) => ({
        name,
        path: `C:\\copies\\${name}`,
        source: "site",
        branch: name.replace("site-", "feature/"),
        bytes,
        changed: 0,
        edits,
      })),
    desktop_code_move: ({ order }) =>
      void qa.folders.sort(
        (left, right) => order.indexOf(left.id) - order.indexOf(right.id),
      ),
    desktop_code_forget: ({ project }) =>
      void (qa.folders = qa.folders.filter((item) => item.id !== project)),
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
    desktop_code_hosts: () => ({
      file: null,
      hosts: [
        { name: "build-server", address: "deploy@10.0.0.4:2222" },
        { name: "staging", address: null },
      ],
    }),
    desktop_code_ssh_config: ({ usual }) => ({
      file: usual ? null : "D:\\keys\\config",
      hosts: usual ? [] : [{ name: "other", address: null }],
    }),
    desktop_code_site: () => "https://github.com/qa/site",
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
    desktop_code_diff: ({ path }) =>
      path === "src/app.ts"
        ? [
            "diff --git a/src/app.ts b/src/app.ts",
            "--- a/src/app.ts",
            "+++ b/src/app.ts",
            "@@ -5,4 +5,5 @@",
            " export function title(agent: string) {",
            '-  if (/^Genyxo/.test(agent)) return "Genyxo Desktop";',
            '+  if (/^Genyxo/.test(agent)) return "Genyxo";',
            "+  const known = agents.has(agent);",
            "   return agent;",
            " }",
            "",
          ].join("\n")
        : "",
    desktop_code_read: ({ path }) => {
      if (path === "src/app.ts")
        return {
          content: `${[
            'import { agents } from "./agents";',
            "",
            "// Names of the programs",
            "",
            "export function title(agent: string) {",
            '  if (/^Genyxo/.test(agent)) return "Genyxo";',
            "  const known = agents.has(agent);",
            "  return agent;",
            "}",
            "",
            "export const last = 11;",
          ].join("\n")}\n`,
          digest: "1",
        };
      if (path === "src/menu/Menu.tsx")
        return { content: "export const Menu = () => null;\n", digest: "1" };
      if (path !== "AGENTS.md") throw "missing";
      return qa.guide;
    },
    desktop_code_write: ({ content }) => {
      qa.guide = { content, digest: `${Number(qa.guide.digest) + 1}` };
      return qa.guide.digest;
    },
    desktop_code_documents: () =>
      qa.made.map((path) => ({ path, size: 10, changed: Date.now() })),
    desktop_code_document: ({ path }) => {
      if (path === "big.pdf") throw "large";
      return btoa("%PDF-1.7");
    },
    desktop_code_tasks: () => qa.tasks,
    desktop_code_task_output: ({ task }) => `ready on port 300${task}\n`,
    desktop_code_task_stop: ({ task }) => {
      const found = qa.tasks.find((item) => item.id === task);
      Object.assign(found, { finishedAt: Date.now(), stopped: true });
    },
    desktop_code_tasks_clear: () => {
      qa.tasks = qa.tasks.filter((item) => item.finishedAt === null);
    },
    desktop_code_review: () => ({
      git: true,
      branch: qa.branch,
      base: "main",
      site: "https://github.com/qa/site",
      added: 128,
      removed: 14,
      files: [
        { path: "src/app.ts", status: "M", added: 120, removed: 14 },
        { path: "src/menu/Menu.tsx", status: "??", added: 8, removed: 0 },
      ],
      commits: [],
    }),
    desktop_code_pull: () => qa.pull,
    desktop_code_pull_create: ({ request }) => {
      qa.branch = request.branch;
      qa.pull = {
        number: 7,
        title: request.title,
        url: "https://github.com/qa/site/pull/7",
        state: "OPEN",
        isDraft: request.way === "draft",
      };
      return { url: qa.pull.url, created: true };
    },
    desktop_code_permit: () => null,
    desktop_code_run: () => ({
      exitCode: 0,
      output: "ok",
      truncated: false,
      timedOut: false,
    }),
  };
  window.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label: window.qaLabel ?? "main" },
      currentWebview: {
        label: window.qaLabel ?? "main",
        windowLabel: window.qaLabel ?? "main",
      },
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
          ? structuredClone((await run(input.input)) ?? {})
          : { items: [], hasMore: false };
      }
      if (name.startsWith("desktop_update_")) return { state: "current" };
      if (name === "desktop_code_terminal_busy") return false;
      if (name.startsWith("desktop_code_terminal_")) {
        const kind = name.slice(22);
        const { output: _output, ...rest } = input;
        qa.shells = [...(qa.shells ?? []), [kind, rest]];
        return kind === "open" ? `shell-${qa.shells.length}` : null;
      }
      if (name === "desktop_code_projects") return structuredClone(qa.folders);
      if (name === "desktop_code_open")
        return structuredClone(
          qa.folders.find((item) => item.id === qa.choice) ?? qa.folders[0],
        );
      if (name in code) {
        qa.code.push([name.slice(13), input]);
        return structuredClone(await code[name](input));
      }
      if (name === "plugin:event|listen") {
        qa.heard[input.event] = input.handler;
        return next++;
      }
      if (name.startsWith("desktop_browser_")) {
        const kind = name.slice(16);
        qa.web = [...(qa.web ?? []), [kind, structuredClone(input)]];
        const page = (tab, more) =>
          qa.engine({
            tab,
            kind: "page",
            url: "https://shop.example/",
            title: "Магазин",
            loading: false,
            failed: false,
            back: true,
            forward: false,
            zoom: 1,
            ...more,
          });
        if (kind === "open" || (kind === "go" && input.go.step === "load")) {
          const url = input.url ?? input.go?.url;
          if (url) setTimeout(() => page(input.tab, { url }), 30);
          return null;
        }
        if (kind === "go" && input.go.step === "zoom")
          return page(input.tab, { zoom: input.go.factor });
        if (kind === "look")
          return {
            empty: false,
            url: "https://shop.example/",
            title: "Магазин",
            text: '[1] link "Каталог"',
            page: 1,
            pages: 1,
            dialog: false,
            drawn: false,
            top: 0,
            height: 900,
            view: 700,
          };
        if (kind === "chrome") {
          qa.link ??= {
            on: false,
            browsers: [],
            folder: "C:\\Genyxo\\browser-link\\extension",
          };
          if (input.step === "on" || input.step === "off")
            qa.link.on = input.step === "on";
          return structuredClone(qa.link);
        }
        if (kind === "hear") return new Promise(() => {});
        if (kind === "find") return true;
        if (kind === "site")
          return {
            cookies: 3,
            permits: [
              { origin: "https://shop.example", kind: "camera", allow: true },
            ],
          };
        if (kind === "window") return page(input.tab, { away: input.away });
        if (kind === "go" && input.go.step === "mute")
          return page(input.tab, { muted: input.go.on });
        if (kind === "mark") return qa.marks(input);
        if (kind === "downloads")
          return [{ id: 1, name: "report.csv", state: "done" }];
        if (kind === "act") {
          const risky = input.act.tool === "click" && !input.terms.approved;
          if (input.act.tool === "open")
            page(input.tab, { url: input.act.url });
          return risky
            ? { state: "ask", note: "Оформить заказ" }
            : { state: "done", note: "" };
        }
        if (kind === "picture") {
          const canvas = document.createElement("canvas");
          canvas.width = 900;
          canvas.height = 700;
          const paint = canvas.getContext("2d");
          paint.fillStyle = "#fff";
          paint.fillRect(0, 0, 900, 700);
          paint.fillStyle = "#1b1f1e";
          paint.font = "600 34px sans-serif";
          paint.fillText("Магазин", 48, 84);
          const raw = atob(canvas.toDataURL("image/jpeg", 0.8).split(",")[1]);
          return Uint8Array.from(raw, (sign) => sign.charCodeAt(0)).buffer;
        }
        return null;
      }
      if (name === "desktop_code_reveal")
        return void qa.revealed.push(
          input.path ? `${input.project}/${input.path}` : input.project,
        );
      if (name === "desktop_screen_sources")
        return [
          {
            id: "screen:1",
            kind: "screen",
            title: "1",
            width: 320,
            height: 200,
          },
          {
            id: "window:7",
            kind: "window",
            title: "Отчёт.docx",
            width: 300,
            height: 240,
          },
        ];
      if (name === "desktop_workspace_image") return qa.picture ?? null;
      if (name === "desktop_screen_picture") {
        qa.shots = [...(qa.shots ?? []), input];
        const [w, h] = input.preview ? [160, 100] : [800, 500];
        const bytes = new Uint8Array(8 + w * h * 4);
        new DataView(bytes.buffer).setUint32(0, w, true);
        new DataView(bytes.buffer).setUint32(4, h, true);
        for (let at = 0; at < w * h; at += 1)
          bytes.set([at % w, 120, Math.floor(at / w), 255], 8 + at * 4);
        return bytes.buffer;
      }
      if (name === "desktop_font") {
        qa.fonts = [...(qa.fonts ?? []), input.id];
        throw { code: "offline" };
      }
      if (name.startsWith("desktop_files_")) {
        const kind = name.slice(14);
        qa.disk = [...(qa.disk ?? []), [kind, input]];
        const state = () => ({
          folders: qa.diskFolders ?? [],
          busy: false,
          done: 0,
          total: 0,
        });
        if (kind === "add")
          qa.diskFolders = [
            {
              id: "docs",
              name: "Документы",
              path: "C:\\Users\\me\\Документы",
              files: 214,
              unread: 3,
              missing: false,
            },
          ];
        if (kind === "remove") qa.diskFolders = [];
        if (kind === "find")
          return qa.diskFolders?.length && /аренд|договор/i.test(input.query)
            ? [
                {
                  id: 7,
                  name: "Договор аренды.docx",
                  place: "C:\\Users\\me\\Документы\\Дом",
                  passages: [
                    { page: 0, text: "Арендная плата 500 евро в месяц." },
                  ],
                },
              ]
            : [];
        return kind === "open" || kind === "refresh" ? null : state();
      }
      if (name.startsWith("desktop_sound_")) {
        const kind = name.slice(14);
        if (kind !== "read") {
          qa.sound = [...(qa.sound ?? []), kind];
          return null;
        }
        await new Promise((done) => setTimeout(done, 200));
        return Int16Array.from(
          { length: 3_200 },
          (_, index) => Math.sin(index / 9) * 9_000,
        ).buffer;
      }
      if (name.startsWith("desktop_record_")) {
        const kind = name.slice(15);
        qa.record = [...(qa.record ?? []), kind];
        if (kind === "notes")
          return {
            notes: qa.notes ?? [],
            blind: qa.blind === true,
            full: false,
          };
        return kind === "end" ? (qa.notes ?? []) : null;
      }
      if (name.startsWith("desktop_hands_")) {
        const kind = name.slice(14);
        qa.hands = [...(qa.hands ?? []), [kind, input]];
        if (kind === "allowed") return qa.handsOff !== true;
        if (kind === "allow") return input.on;
        if (kind === "calm") return qa.calm ?? 60;
        if (kind === "places")
          return {
            only: qa.handsOnly ?? null,
            running: ["chrome.exe", "excel.exe", "Telegram.exe"],
          };
        if (kind === "only") {
          qa.handsOnly = input.only;
          return null;
        }
        if (kind === "clicked") {
          await new Promise((resolve) => setTimeout(resolve, 60));
          const clicked = qa.userClicks === true;
          qa.userClicks = false;
          return clicked;
        }
        if (kind === "picture") {
          const picture = new Uint8Array(8 + 160 * 90 * 4).fill(200);
          new DataView(picture.buffer).setUint32(0, 160, true);
          new DataView(picture.buffer).setUint32(4, 90, true);
          return picture.buffer;
        }
        if (kind === "look")
          return {
            app: "chrome.exe",
            title: "Билеты",
            width: innerWidth,
            height: innerHeight,
            offset: [0, 0],
            left: 29,
            windows: ["Отчёт.docx"],
            items: Array.from({ length: 9 }, (_, index) => ({
              kind: index ? "button" : "field",
              name: index === 8 ? "Send" : index ? `Кнопка ${index}` : "Поиск",
              value: "",
              area: [160, 120 + index * 60, 180, 36],
            })),
          };
        if (kind === "act")
          return input.action.name === "Send" && !input.approved
            ? { state: "ask", note: "Send" }
            : { state: "done", note: "" };
        return null;
      }
      if (name.startsWith("desktop_pet_") || name === "desktop_notify") {
        qa.pet = [...(qa.pet ?? []), [name.slice(8), input]];
        return null;
      }
      if (name === "desktop_account_usage")
        return {
          state: "ready",
          data: {
            version: 1,
            period: input.period,
            timezone: "UTC",
            days: Array.from({ length: input.period }, (_, index) => ({
              date: new Date(Date.now() - (input.period - 1 - index) * 864e5)
                .toISOString()
                .slice(0, 10),
              credits: 0,
              requests: 0,
            })),
            totalCredits: 0,
            requests: 0,
            models: [],
            creditsBalance: qa.credits ?? 1284.6,
          },
        };
      if (name === "desktop_account_profile") {
        if (qa.noProfile) throw "native_profile_unavailable";
        return {
          state: "ready",
          data: { version: 1, name: qa.name ?? "QA Tester", email: qa.email },
        };
      }
      if (name === "desktop_prefs") return desk();
      if (name === "desktop_prefs_save") {
        qa.desktop = input.prefs;
        qa.autostart = input.autostart;
        return desk();
      }
      if (name === "desktop_prefs_folder") return desk();
      if (name === "desktop_face") return void (qa.face = input.face);
      if (name === "desktop_leave")
        return void (qa.leave = [...(qa.leave ?? []), input.step]);
      if (name === "desktop_storage")
        return {
          parts: [
            { id: "cache", bytes: 212_000_000, files: 900 },
            { id: "engine", bytes: 96_000_000, files: 120 },
            { id: "local", bytes: 9_000_000, files: 12 },
            { id: "fonts", bytes: 1_400_000, files: 3 },
          ],
          clearing: Boolean(qa.clearing),
        };
      if (name === "desktop_storage_clear")
        return void (qa.clearing = input.part === "cache" && !input.undo);
      if (name === "desktop_quick_state") return qa.mode ?? "";
      if (name === "desktop_quick_type") {
        qa.quick.push(["type", input.text]);
        return qa.typed ?? "typed";
      }
      if (name === "desktop_quick_selection")
        return qa.selection ?? { text: "", problem: "none", above: false };
      if (name === "desktop_quick_replace") {
        qa.quick.push(["replace", input.text]);
        return qa.replaced ?? "typed";
      }
      if (name.startsWith("desktop_quick_") && name !== "desktop_quick_take")
        return void qa.quick.push([name.slice(14), input?.text]);
      if (name === "desktop_window_state") return qa.frame ?? "normal";
      if (name === "desktop_menu_window") {
        qa.window = [...(qa.window ?? []), input.action];
        return null;
      }
      if (name === "desktop_menu_bar") return void (qa.bar = input.bar);
      if (name === "desktop_version") return { version: "0.2.0" };
      return null;
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}
