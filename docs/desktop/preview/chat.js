"use strict";
// Offline interaction prototype. All data and permissions live only in this window.
const $ = (q) => document.querySelector(q),
  input = $("#prompt"),
  dialog = $("dialog"),
  pop = $("#popup"),
  narrow = matchMedia("(max-width:960px)");
const esc = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const glyphs = {
  search: "magnifying-glass-lg",
  rail: "sidebar",
  new: "square-and-pencil",
  folder: "folder",
  library: "books",
  plugin: "plugin",
  more: "ellipsis-horizontal",
  check: "checkmark-lg",
  close: "xmark-lg",
  settings: "gear",
  doc: "document-text",
  clock: "clock",
  add: "plus-lg",
  down: "chevron-right-md",
};
const paths = {
  menu: "M3 5h18M3 12h18M3 19h11",
  back: "m15 5-7 7 7 7",
  forward: "m9 5 7 7-7 7",
  chat: "M20 15c0 3-4 5-8 5l-3-.5L4 21l1-5a8 8 0 1 1 15-1Z",
  activity: "M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13",
  branch:
    "M6 3v12M6 15c0-6 12 0 12-8M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM21 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  screen: "M3 4h18v13H3zM12 17v4m-4 0h8",
  shield: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8 12l3 3 5-6",
  pin: "m4 20 6-6M14 3l7 7-4 1-4 6-6-6 6-4z",
  copy: "M8 8h12v13H8zM4 16V3h11",
  expand: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5",
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  grid: "M3 3h18v18H3zM3 9h18M3 15h18M10 3v18",
  up: "m5 15 7-7 7 7",
  archive: "M3 4h18v4H3zM5 8v12h14V8m-9 4h4",
  spark: "M12 2q0 10 10 10-10 0-10 10 0-10-10-10Q12 12 12 2Z",
};
const icon = (k) =>
  paths[k]
    ? `<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg>`
    : `<svg class="${k}" aria-hidden="true"><use href="#${glyphs[k] ? glyphs[k] + "-light-20" : k}"/></svg>`;
const btn = (id, html, cls = "soft", attrs = "") =>
  `<button data-click="${id}" class="${cls}" ${attrs}>${html}</button>`;
const sq = (id, k, title, attrs = "") =>
  btn(id, icon(k), "square", `title="${title}" aria-label="${title}" ${attrs}`);
const cut = (t) => `<span class="cut">${esc(t)}</span>`;
const muted = (t) => `<p class="muted">${esc(t)}</p>`;
const option = (id, k, text, extra = "", active = false, desc = "") =>
  btn(
    id,
    icon(k) +
      `<span>${esc(text)}${desc ? '<span class="desc">' + esc(desc) + "</span>" : ""}</span>` +
      (extra ? `<small>${esc(extra)}</small>` : "") +
      (active ? '<span class="grow"></span>' + icon("check") : ""),
    "option" + (active ? " active" : ""),
  );
const wrap = (...items) => '<div class="wrap">' + items.join("") + "</div>";
const models = [
  "Gemini 3.5 Flash-Lite",
  "Gemini 3.5 Flash",
  "Gemini 2.5 Flash",
];
const projects = ["Storefront", "Reports"],
  files = ["March report.md", "orders.csv", "total.ts", "total.test.ts"];
const links = new Set(["GitHub"]),
  notes = new Map(),
  folded = new Set(),
  sections = ["Environment", "Connectors", "Outputs", "Changes"];
const templates = [
  "Summarize a document",
  "Compare two files",
  "Prepare a weekly report",
  "Review a code change",
];
const schedules = ["Weekly sales review"];
const records = new Map();
let sessionTarget;
let serial = 0,
  active,
  historyIndex = -1,
  trail = [],
  panel = "",
  tabs = [],
  file = 0,
  wide = false,
  tree = false,
  remote = false,
  timer,
  anchor,
  subject,
  filter = "All",
  searchItems = [];
function make(title = "", mode = "Genyxo", project = "", kind = "") {
  const s = {
    id: ++serial,
    title,
    mode,
    project,
    kind,
    draft: "",
    messages: [],
    files: [],
    model: 0,
    effort: "Medium",
    permission: "Manual",
    branch: "main",
    env: "Local",
    patch: "Pending review",
    saved: false,
  };
  records.set(s.id, s);
  return s;
}
const report = make("March sales report", "Genyxo", "Reports", "report");
report.pin = true;
const code = make("Fix duplicate orders", "Code", "Storefront", "code");
const orders = make("Order analysis", "Genyxo", "Storefront", "orders");
make("Draft a release checklist", "Genyxo", "", "checklist");
const theme = () => document.documentElement.classList.contains("light");
function toast(text) {
  clearTimeout(timer);
  $("#toast").textContent = text;
  $("#toast").hidden = false;
  timer = setTimeout(() => ($("#toast").hidden = true), 2600);
}
function rail(open) {
  if (narrow.matches) {
    document.body.classList.toggle("drawer", open);
    $("main").inert = open;
  } else document.body.classList.toggle("closed", !open);
  $(open ? "#railbar button" : "#expand").focus();
}
function closeDrawer() {
  if (document.body.classList.contains("drawer")) rail(false);
}
function go(s, save = true) {
  if (!s || s.deleted) return;
  closeDrawer();
  if (active) {
    active.view = {
      panel,
      tabs: [...tabs],
      file,
      wide,
      tree,
      scroll: $("#thread").scrollTop,
    };
    if (active.temporary && active !== s) {
      active.deleted = true;
      records.delete(active.id);
    }
  }
  if (save && active !== s) {
    trail.splice(++historyIndex, Infinity, s);
  }
  active = s;
  s.unread = false;
  panel = narrow.matches
    ? ""
    : (s.view?.panel ?? (s.kind === "code" ? "activity" : ""));
  tabs = s.view?.tabs ?? [];
  file = s.view?.file ?? 0;
  wide = s.view?.wide ?? false;
  tree = s.view?.tree ?? false;
  render();
  if (s.view) $("#thread").scrollTop = s.view.scroll;
}
function travel(delta) {
  let i = historyIndex + delta;
  while (trail[i]?.deleted) i += delta;
  if (trail[i]) {
    historyIndex = i;
    go(trail[i], false);
  }
}
function sidebar() {
  $("#railbar").innerHTML =
    sq("menu", "menu", "Menu") +
    sq("rail", "rail", "Collapse sidebar") +
    sq(
      "back",
      "back",
      "Back",
      trail.slice(0, historyIndex).some((s) => !s.deleted) ? "" : "disabled",
    ) +
    sq(
      "forward",
      "forward",
      "Forward",
      trail.slice(historyIndex + 1).some((s) => !s.deleted) ? "" : "disabled",
    ) +
    '<div class="grow"></div>' +
    sq("search", "search", "Search (Ctrl / ⌘ K)");
  document
    .querySelectorAll("[data-mode]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(active.mode === b.dataset.mode)),
    );
  $("#nav").innerHTML =
    option("new", "new", active.mode === "Code" ? "New session" : "New chat") +
    option("projects", "folder", "Projects") +
    option("scheduled", "clock", "Scheduled") +
    option("manager", "spark", "Agent manager") +
    option("library", "library", "Library") +
    option("plugins", "plugin", "Plugins") +
    option("more", "more", "More");
  const entries = [...records.values()].filter(
    (s) => s.title && !s.archived && !s.deleted && !s.temporary,
  );
  const row = (s) =>
    `<div class="subrow ${active === s ? "selected" : ""}">${btn("open:" + s.id, (s.mode === "Code" ? icon("code") : s.pin ? icon("pin") : "") + cut(s.title) + (s.unread ? '<span class="unread"></span>' : ""), "")}${sq("options:" + s.id, "more", "Session options")}</div>`;
  const group = (title, list) =>
    list.length
      ? `<details open><summary>${esc(title)}</summary>${list.map(row).join("")}</details>`
      : "";
  const closed = [
    ...document.querySelectorAll("#groups details:not([open])"),
  ].map((d) => d.firstChild.textContent);
  $("#groups").innerHTML =
    group(
      "Pinned",
      entries.filter((s) => s.pin),
    ) +
    [...projects, ""]
      .map((p) =>
        group(
          p || "No folder",
          entries.filter((s) => !s.pin && s.project === p),
        ),
      )
      .join("");
  document.querySelectorAll("#groups details").forEach((d) => {
    if (closed.includes(d.firstChild.textContent)) d.open = false;
  });
}
function header() {
  $("#heading").innerHTML = active.temporary
    ? btn("new", icon("shield") + "Temporary chat · Exit", "")
    : active.title
      ? btn("options:" + active.id, cut(active.title) + icon("more"), "")
      : btn(
          "model",
          '<img src="../../apps/web/public/images/models/gemini.svg" alt="">' +
            cut(models[active.model]) +
            icon("down"),
          "",
        );
  if (active.title || active.temporary)
    $("#heading").innerHTML = "<h1>" + $("#heading").innerHTML + "</h1>";
  $("#actions").innerHTML =
    sq(
      "activity",
      "activity",
      "Activity panel",
      `aria-pressed="${panel === "activity"}"`,
    ) +
    sq("files", "rail", "Files panel", `aria-pressed="${panel === "files"}"`);
}
function controls() {
  const field = (id, k, label) =>
    btn(id, (k ? icon(k) : "") + cut(label) + icon("down"), "");
  const dev = active.mode === "Code";
  $("#tools").innerHTML =
    field(
      "folder",
      "folder",
      active.project || (dev ? "Select repository" : "Project or folder"),
    ) +
    (dev
      ? field("environment", "screen", active.env) +
        (active.project ? field("branch", "branch", active.branch) : "")
      : "") +
    '<div class="grow"></div>' +
    (active.title
      ? field("model", "", models[active.model].replace("Gemini ", ""))
      : "") +
    field("effort", "", active.effort) +
    field("permissions", "shield", active.permission);
  $("#attachments").innerHTML = active.files
    .map((i) => btn("remove:" + i, icon("doc") + files[i] + icon("close"), ""))
    .join("");
  input.placeholder = dev
    ? "Describe a change or type / for commands"
    : "Message Genyxo...";
  input.value = active.draft;
  resizeInput();
}
function resizeInput() {
  input.style.height = "auto";
  input.style.height = input.scrollHeight + "px";
  const send = !!input.value.trim();
  $("#send").innerHTML = icon(send ? "arrow" : "wave");
  $("#send").setAttribute("aria-label", send ? "Send message" : "Voice mode");
}
function home() {
  const dev = active.mode === "Code";
  $("#greeting").innerHTML = dev
    ? "What are we <span>building?</span>"
    : greetingText();
  $("#subtitle").textContent = dev
    ? "Choose a repository to explore, plan, or review changes."
    : "Every leading model, one credit balance. Ask anything or pick a starting point.";
  const covers = [
    "<strong>March sales report</strong><i></i><i></i><i></i><b>Net sales &nbsp; 620</b><i></i><i></i>",
    [
      ["Order", "Status", "Total"],
      ["A-101", "Paid", "300"],
      ["A-102", "Paid", "120"],
      ["A-102", "Paid", "120"],
      ["A-103", "Paid", "200"],
    ]
      .map((r) => "<i>" + r.map((t) => "<b>" + t + "</b>").join("") + "</i>")
      .join(""),
    "<strong>total.ts &nbsp; · &nbsp; +8 &nbsp; −1</strong><em>− return sum(orders)</em><br><b>+ const seen = new Map()<br>+ for (const order of orders) {<br>+ &nbsp; seen.set(order.id, order)</b>",
  ];
  $("#recent").innerHTML =
    '<div class="row">Recent artifacts' +
    btn("library", "View all", "") +
    '</div><div class="tiles">' +
    (dev ? [2, 1, 0] : [0, 1, 2])
      .map((i) =>
        btn(
          "artifact:" + i,
          `<span class="art ${["paper", "grid", "source"][i]}" aria-hidden="true"><span>${covers[i]}</span></span><span class="label">${icon(["doc", "grid", "code"][i])}${cut(files[i])}</span>`,
          "card",
        ),
      )
      .join("") +
    "</div>";
}
function conversation() {
  const thread = $("#thread"),
    s = active;
  const trace =
    '<details class="trace"><summary>Reviewed orders.csv · 3 steps</summary><ol><li>Read four rows</li><li>Matched duplicate ID A-102</li><li>Verified the total of 620</li></ol></details>';
  const ask = (t) => `<div class="request">${esc(t)}</div>`;
  const link = (i) =>
    btn(
      "file:" + i,
      icon(i === 1 ? "grid" : i >= 2 ? "code" : "doc") +
        files[i] +
        '<span class="grow"></span>' +
        icon("forward"),
      "filelink",
    );
  let html = "";
  if (s.kind === "code")
    html =
      ask(
        "Fix duplicate orders in the sales calculation and add a regression test.",
      ) +
      trace +
      "<h2>Count each order once</h2><p>The calculation currently sums every row. The proposed patch groups orders by ID and flags conflicting amounts for review.</p>" +
      link(2) +
      muted(s.branch + " · 2 files · " + s.patch + " · Tests not run") +
      wrap(
        btn("file:2", "Review changes", "primary"),
        btn("file:3", "View test"),
      );
  if (s.kind === "orders" || s.kind === "report")
    html =
      ask(
        s.kind === "report"
          ? "Prepare a sales report for March."
          : "Why does the March report show 740 instead of 620?",
      ) +
      trace +
      "<h2>Order A-102 appears twice</h2><p>Rows 3 and 4 contain the same payment of 120. Counting each paid order once brings the total to <b>620</b>.</p>" +
      link(s.kind === "report" ? 0 : 1) +
      wrap(
        btn("file:1", "View source"),
        btn("file:0", "Open report", "primary"),
        btn("repo", "Review code"),
      );
  if (s.kind === "checklist")
    html =
      ask("Draft a release checklist.") +
      "<h2>Before shipping</h2><ol><li>Check the regression suite</li><li>Verify installers on both platforms</li><li>Test recovery and rollback</li></ol>";
  for (const m of s.messages)
    html +=
      ask(m.text) +
      (m.files.length ? muted(m.files.map((i) => files[i]).join(" · ")) : "") +
      muted(
        "Offline preview · Message stored in this window. No model request was sent.",
      ) +
      wrap(
        btn("file:0", "View sample report"),
        btn("repo", "Review sample code"),
      );
  thread.innerHTML = html;
  thread.scrollTop = thread.scrollHeight;
}
function render() {
  const homePage = !active.title;
  $("#welcome").hidden = $("#recent").hidden = !homePage;
  $("#thread").hidden = homePage;
  sidebar();
  header();
  controls();
  if (homePage) home();
  else conversation();
  showPanel();
  $("#column").scrollTop = 0;
}

function showPanel() {
  const p = $("#panel");
  header();
  p.hidden = !panel;
  p.className = panel === "files" ? "files" + (wide ? " wide" : "") : "";
  if (!panel) {
    p.replaceChildren();
    return;
  }
  if (panel === "activity") {
    const groups = {
      Environment:
        option("environment", "screen", active.env) +
        option("folder", "folder", active.project || "Choose folder") +
        (active.mode === "Code"
          ? option("branch", "branch", active.branch)
          : "") +
        option("instructions", "doc", "Instructions") +
        option("memory", "spark", "Memory") +
        option(
          "remote",
          "screen",
          "Remote control",
          remote ? "Simulated" : "Off",
        ),
      Connectors: ["GitHub", "Drive", "Linear"]
        .map((name) =>
          option(
            "link:" + name,
            "plugin",
            name,
            links.has(name) ? "Connected" : "Connect",
          ),
        )
        .join(""),
      Outputs:
        option("file:0", "doc", files[0], active.saved ? "Saved" : "Draft") +
        option("file:1", "grid", files[1]),
      Changes:
        option("file:2", "branch", "Fix duplicate orders") +
        muted(active.patch + " · 2 files"),
    };
    p.innerHTML =
      '<div class="panelhead">Activity' +
      sq("dismiss", "close", "Close activity") +
      "</div>" +
      sections
        .map(
          (name, i) =>
            `<section class="panelGroup"><div class="row">${btn("fold:" + name, name + icon(folded.has(name) ? "forward" : "down"), "", `aria-expanded="${!folded.has(name)}"`)}${i ? sq("up:" + i, "up", "Move section up") : ""}${i < 3 ? sq("down:" + i, "down", "Move section down") : ""}</div>${folded.has(name) ? "" : groups[name]}</section>`,
        )
        .join("") +
      muted("Sample workspace · No accounts or devices connected.");
  } else {
    const table =
      "<table><thead><tr><th>Row</th><th>Order</th><th>Amount</th></tr></thead><tbody>" +
      [300, 120, 120, 200]
        .map(
          (v, i) =>
            `<tr class="${v === 120 ? "mark" : ""}"><td>${i + 2}</td><td>A-${[101, 102, 102, 103][i]}</td><td>${v}</td></tr>`,
        )
        .join("") +
      "</tbody></table>";
    const views = [
      "<h2>March sales report</h2><p>Three unique paid orders generated <b>620</b> in sales.</p><h3>Calculation</h3><p>300 + 120 + 200 = 620</p><p>The second entry for A-102 was excluded. The source file is unchanged.</p>" +
        muted(
          active.saved
            ? "Copy saved in this preview"
            : "Draft · March report.md",
        ) +
        wrap(
          btn("file:1", "View source"),
          btn("save", active.saved ? "Undo save" : "Save a copy", "primary"),
          btn("repo", "Review code"),
        ),
      "<h2>orders.csv</h2>" +
        muted("Read only · Example data") +
        table +
        "<p>Rows 3 and 4 have the same ID and amount.</p>" +
        btn("file:0", "Open report", "primary"),
      "<h2>Changes</h2>" +
        muted(active.branch + " · " + active.patch) +
        "<h3>total.ts</h3><pre><del>− return sum(orders)</del><ins>+ const seen = new Map()\n+ for (const order of orders) {\n+   const prev = seen.get(order.id)\n+   if (prev && prev.amount !== order.amount) {\n+     throw Error('Conflicting amounts')\n+   }\n+   seen.set(order.id, order)\n+ }\n+ return sum([...seen.values()])</ins></pre>" +
        btn("file:3", "View regression test") +
        muted("Tests not run · Preview only. No local files change.") +
        (active.patch === "Applied"
          ? btn("undo", "Undo changes")
          : wrap(
              btn("apply", "Apply in preview", "primary"),
              btn("reject", "Reject"),
            )),
      "<h2>total.test.ts</h2><pre><ins>+ expect(total(march)).toBe(620)\n+ expect(() => total(conflict)).toThrow()</ins></pre>" +
        muted("Tests not run · Offline preview") +
        btn("file:2", "Back to changes"),
    ];
    p.innerHTML =
      '<div class="tabs">' +
      sq("tree", "folder", "File tree", `aria-pressed="${tree}"`) +
      '<div class="tablist">' +
      tabs
        .map((i) =>
          btn("file:" + i, files[i], "", `aria-pressed="${file === i}"`),
        )
        .join("") +
      '</div><div class="grow"></div>' +
      sq("newTab", "add", "New tab") +
      sq("wide", "expand", wide ? "Restore panel" : "Expand panel") +
      sq("closeTab", "close", "Close active tab") +
      '</div><div class="viewer">' +
      (tree
        ? files
            .map((f, i) => option("file:" + i, "doc", f, "", file === i))
            .join("") + "<hr>"
        : "") +
      btn("copy", icon("copy") + "Copy text", "squareText") +
      "<article>" +
      views[file] +
      "</article></div>";
    p.querySelector(
      '[aria-pressed="true"][data-click^="file:"]',
    )?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}
function openFile(i) {
  file = i;
  if (!tabs.includes(i)) tabs.push(i);
  panel = "files";
  showPanel();
  $("#panel button").focus({ preventScroll: true });
}
function modal(title, body) {
  pop.hidePopover();
  $("#dialogTitle").textContent = title;
  $("#body").innerHTML = body;
  if (!dialog.open) dialog.showModal();
  (
    $("#body input") ||
    $("#body textarea") ||
    $("#body button") ||
    $("dialog .square")
  ).focus();
}
function popup(html) {
  if (dialog.open) dialog.close();
  pop.innerHTML = html;
  if (!pop.matches(":popover-open")) pop.showPopover();
  const rect =
    anchor?.isConnected && anchor.offsetWidth
      ? anchor.getBoundingClientRect()
      : $("#heading").getBoundingClientRect();
  const max = innerHeight - pop.offsetHeight - 8;
  pop.style.left =
    Math.max(8, Math.min(rect.left, innerWidth - pop.offsetWidth - 8)) + "px";
  pop.style.top =
    Math.max(
      8,
      Math.min(
        max,
        rect.bottom + 5 <= max
          ? rect.bottom + 5
          : rect.top - pop.offsetHeight - 5,
      ),
    ) + "px";
  (pop.querySelector("input") || pop.querySelector("button"))?.focus({
    preventScroll: true,
  });
}
function chooser(title, items, selected, key) {
  popup(
    "<h3>" +
      title +
      "</h3>" +
      items
        .map((v, i) => option(key + ":" + i, "check", v, "", v === selected))
        .join(""),
  );
}
function search(type = "All") {
  filter = type;
  searchItems = [...records.values()]
    .filter((s) => s.title && !s.deleted && !s.archived && !s.temporary)
    .map((s) => [
      s.title,
      s.mode === "Code" ? "Code" : "Sessions",
      "open:" + s.id,
      s.mode === "Code" ? "code" : "chat",
    ])
    .concat(
      files.map((f, i) => [f, "Artifacts", "artifact:" + i, "doc"]),
      projects.map((name, i) => [name, "Projects", "project:" + i, "folder"]),
      schedules.map((t, i) => [t, "Scheduled", "schedule:" + i, "clock"]),
    );
  modal(
    "Search",
    '<input id="query" type="search" aria-label="Search workspace" placeholder="Search sessions, files and projects…"><div class="filters"></div><div class="results"></div>',
  );
  $("#query").oninput = results;
  results();
}
function results() {
  const query = $("#query").value.trim().toLowerCase();
  $(".filters").innerHTML = [
    "All",
    "Artifacts",
    "Sessions",
    "Code",
    "Projects",
    "Scheduled",
  ]
    .map((t) => btn("filter:" + t, t, "", `aria-pressed="${filter === t}"`))
    .join("");
  $(".results").innerHTML =
    searchItems
      .filter(
        ([name, type]) =>
          (filter === "All" || type === filter) &&
          name.toLowerCase().includes(query),
      )
      .map(([name, type, id, k]) => option(id, k, name, type))
      .join("") || muted("No results. Try a different name or filter.");
}
function form(title, value, submit, large = false) {
  modal(
    title,
    (large
      ? '<textarea id="edit" rows="5" aria-label="Text"></textarea>'
      : '<input id="edit" maxlength="80" aria-label="Name">') +
      wrap(btn("close", "Cancel"), btn("confirm", "Save", "primary")),
  );
  const edit = $("#edit");
  edit.value = value;
  edit.select();
  $("#body [data-click=confirm]").onclick = () => {
    const v = edit.value.trim();
    if (!v && !large) {
      edit.placeholder = "Enter a name";
      edit.focus();
      return;
    }
    dialog.close();
    submit(v);
  };
}
function folderMenu() {
  popup(
    '<input id="projectQuery" aria-label="Search projects" placeholder="Search projects"><div id="matches"></div><hr>' +
      option("create", "add", "New project") +
      option("folders", "folder", "Add folder") +
      option("detach", "close", "No folder"),
  );
  const match = () =>
    ($("#matches").innerHTML =
      projects
        .map((p, i) =>
          p.toLowerCase().includes($("#projectQuery").value.toLowerCase())
            ? option("bind:" + i, "folder", p, "", p === active.project)
            : "",
        )
        .join("") || muted("No projects found"));
  $("#projectQuery").oninput = match;
  match();
}
function bind(name) {
  tabs = [];
  panel = "";
  wide = false;
  tree = false;
  active.project = name;
  active.permission = "Manual";
  active.patch = "Pending review";
  active.branch = "main";
  active.files = [];
  remote = false;
  render();
  toast(name ? "Project selected · Manual permissions" : "Folder removed");
}
function send() {
  const text = input.value.trim();
  if (!text) return run("voice");
  active.messages.push({ text, files: [...active.files] });
  active.draft = "";
  active.files = [];
  if (!active.title) active.title = text.slice(0, 52);
  render();
  input.focus();
}

function run(action) {
  if (action === "manager" || action.startsWith("job:"))
    return agentAction(action);
  const [key, arg] = action.split(":"),
    i = Number(arg);
  const s =
      sessionTarget && ["cloud", "permissions", "permission"].includes(key)
        ? sessionTarget
        : active,
    dev = s.mode === "Code";
  if (key !== "permissions") sessionTarget = null;
  if (key === "filter") {
    filter = arg;
    results();
    $("#query").focus();
    return;
  }
  if (key === "confirm") return;
  if (dialog.open) dialog.close();
  if (key === "rail")
    return rail(
      narrow.matches
        ? !document.body.classList.contains("drawer")
        : document.body.classList.contains("closed"),
    );
  if (key === "close") return;
  if (key === "new") return go(make("", s.mode));
  if (key === "back" || key === "forward")
    return travel(key === "back" ? -1 : 1);
  if (key === "menu")
    return popup(
      option("new", "new", "New session", "Ctrl N") +
        option("search", "search", "Search", "Ctrl K") +
        option("rail", "rail", "Toggle sidebar", "Ctrl B") +
        option("settings", "settings", "Settings", "Ctrl ,"),
    );
  if (key === "agents")
    return modal(
      "Agents",
      option("template:0", "doc", "Document assistant", "Summarize") +
        option("agentCode", "code", "Code reviewer", "Review a patch"),
    );
  if (key === "agentCode") {
    go(make("", "Code", "Storefront"));
    return run("template:3");
  }
  if (key === "overview")
    return modal(
      "Workspace overview",
      option("search", "search", "Find a session or artifact") +
        option("projects", "folder", "Browse projects") +
        option("library", "library", "View library") +
        option("plugins", "plugin", "Manage connectors"),
    );
  if (key === "more")
    return popup(
      option("agents", "spark", "Agents") +
        option("overview", "grid", "Overview") +
        option("templates", "spark", "Templates") +
        option("commands", "activity", "All commands") +
        option("archive", "archive", "Archived sessions") +
        option("incognito", "shield", "Temporary chat"),
    );
  if (key === "incognito") {
    const temp = make();
    temp.temporary = true;
    go(temp);
    return toast("Temporary preview · Excluded from history and search");
  }
  if (key === "open") return go(records.get(i));
  if (key === "options") {
    subject = records.get(i);
    sessionTarget = subject;
    return popup(
      option("pin", "pin", subject.pin ? "Unpin" : "Pin") +
        option(
          "unread",
          "chat",
          subject.unread ? "Mark as read" : "Mark as unread",
        ) +
        option("rename", "new", "Rename") +
        option("move", "folder", "Move to project") +
        option("fork", "branch", "Fork session") +
        option("cloud", "screen", "Continue in cloud") +
        option("permissions", "shield", "Permission mode", subject.permission) +
        "<hr>" +
        option("archiveOne", "archive", "Archive") +
        btn("delete", "Delete session", "option danger"),
    );
  }
  if (key === "pin" || key === "unread") {
    const prop = key === "pin" ? "pin" : "unread";
    subject[prop] = !subject[prop];
    sidebar();
    return;
  }
  if (key === "rename")
    return form("Rename session", subject.title, (v) => {
      subject.title = v;
      sidebar();
      header();
    });
  if (key === "fork") {
    const copy = structuredClone(subject);
    copy.id = ++serial;
    copy.title += " · Fork";
    copy.view = null;
    copy.pin = false;
    copy.permission = "Manual";
    records.set(copy.id, copy);
    return go(copy);
  }
  if (key === "move")
    return popup(
      projects.map((p, n) => option("moveTo:" + n, "folder", p)).join("") +
        option("moveTo:-1", "close", "No folder"),
    );
  if (key === "moveTo") {
    if (subject === active) return bind(projects[i] || "");
    subject.project = projects[i] || "";
    subject.permission = "Manual";
    subject.view = null;
    sidebar();
    return;
  }
  if (key === "archiveOne" || key === "delete") {
    const target = subject,
      remove = key === "delete";
    modal(
      remove ? "Delete session?" : "Archive session?",
      muted(target.title + " · This changes the preview only.") +
        wrap(
          btn("close", "Cancel"),
          btn(
            "confirm",
            remove ? "Delete" : "Archive",
            remove ? "danger" : "primary",
          ),
        ),
    );
    $("#body [data-click=confirm]").onclick = () => {
      dialog.close();
      target[remove ? "deleted" : "archived"] = true;
      if (target === active) go(make("", s.mode));
      else sidebar();
    };
    return;
  }
  if (key === "archive")
    return modal(
      "Archived sessions",
      [...records.values()]
        .filter((t) => t.archived && !t.deleted)
        .map((t) => option("restore:" + t.id, "archive", t.title, "Restore"))
        .join("") || muted("No archived sessions"),
    );
  if (key === "restore") {
    const target = records.get(i);
    target.archived = false;
    return go(target);
  }
  if (key === "search") return search();
  if (key === "library") return search("Artifacts");
  if (key === "projects")
    return modal(
      "Projects",
      option("create", "add", "New project") +
        "<hr>" +
        projects.map((p, n) => option("project:" + n, "folder", p)).join(""),
    );
  if (key === "project")
    return modal(
      projects[i],
      option("start:" + i, "new", "New session") +
        "<hr>" +
        [...records.values()]
          .filter(
            (r) =>
              r.project === projects[i] &&
              r.title &&
              !r.deleted &&
              !r.archived &&
              !r.temporary,
          )
          .map((r) =>
            option(
              "open:" + r.id,
              r.mode === "Code" ? "code" : "chat",
              r.title,
            ),
          )
          .join(""),
    );
  if (key === "start") return go(make("", s.mode, projects[i]));
  if (key === "create")
    return form("New project", "", (v) => {
      if (!projects.includes(v)) projects.push(v);
      bind(v);
    });
  if (key === "folder") return folderMenu();
  if (key === "folders")
    return modal(
      "Add folder",
      muted("Choose a sample folder. No disk access is requested.") +
        projects
          .slice(0, 2)
          .map((p, n) => option("bind:" + n, "folder", p, "Sample"))
          .join(""),
    );
  if (key === "bind" || key === "detach") return bind(projects[i] || "");
  if (key === "model")
    return popup(
      "<h3>Model</h3>" +
        models
          .map((m, n) =>
            option("selectModel:" + n, "spark", m, "", s.model === n),
          )
          .join("") +
        "<hr>" +
        option("effort", "activity", "Reasoning effort", s.effort),
    );
  if (key === "effort")
    return chooser(
      "Reasoning effort",
      ["Low", "Medium", "High"],
      s.effort,
      "level",
    );
  if (key === "environment")
    return popup(
      option("local", "screen", "Local", "", s.env === "Local") +
        option("cloud", "screen", "Cloud sandbox", "", s.env !== "Local") +
        option("new", "new", "New session"),
    );
  if (key === "branch")
    return chooser(
      "Preview branch",
      ["main", "fix/orders"],
      s.branch,
      "switch",
    );
  if (key === "permissions")
    return popup(
      "<h3>Permission mode</h3>" +
        ["Manual", "Auto", "Read only"]
          .map((t, n) =>
            option(
              "permission:" + n,
              "shield",
              t,
              "",
              s.permission === t,
              [
                "Ask before using a new tool",
                "Use approved tools within scope",
                "Block all file changes",
              ][n],
            ),
          )
          .join("") +
        muted("Preview only · No device access"),
    );
  if (
    ["selectModel", "level", "local", "cloud", "switch", "permission"].includes(
      key,
    )
  ) {
    if (key === "selectModel") s.model = i;
    if (key === "level") s.effort = ["Low", "Medium", "High"][i];
    if (key === "permission") s.permission = ["Manual", "Auto", "Read only"][i];
    if (key === "switch") {
      s.branch = ["main", "fix/orders"][i];
      s.patch = "Pending review";
      s.permission = "Manual";
    }
    if (key === "cloud" || key === "local") {
      s.env = key === "cloud" ? "Cloud sandbox" : "Local";
      s.permission = "Manual";
      toast("Simulated environment · Nothing transferred");
    }
    return render();
  }
  if (key === "attach")
    return popup(
      option("samples", "upload", "Add files or photos") +
        option("folders", "folder", "Add folder") +
        (dev
          ? option("commands", "activity", "Slash commands") +
            option("permissions", "shield", "Permission mode", s.permission)
          : option("library", "library", "Your artifacts") +
            option(
              "drive",
              "plugin",
              "Google Drive",
              links.has("Drive") ? "Connected" : "Connect",
            ) +
            option("templates", "spark", "Templates")) +
        option("plugins", "plugin", "Plugins"),
    );
  if (key === "commands")
    return popup(
      "<h3>Commands</h3>" +
        option("templates", "spark", "Skills & templates") +
        option(
          "model",
          "spark",
          "Model",
          models[s.model].replace("Gemini ", ""),
        ) +
        option("permissions", "shield", "Permissions", s.permission) +
        option("environment", "screen", "Environment", s.env) +
        option("plugins", "plugin", "Plugins") +
        option("search", "search", "Search workspace"),
    );
  if (key === "templates")
    return modal(
      "Start from a template",
      templates.map((v, n) => option("template:" + n, "doc", v)).join(""),
    );
  if (key === "template") {
    s.draft = templates[i] + ": ";
    controls();
    input.focus();
    return;
  }
  if (key === "samples")
    return modal(
      "Attach an example",
      muted("Choose a built-in file. No upload or disk access.") +
        files
          .map((f, n) =>
            option("attachFile:" + n, "doc", f, "", s.files.includes(n)),
          )
          .join(""),
    );
  if (key === "attachFile" || key === "remove") {
    s.files = s.files.filter((n) => n !== i);
    if (key === "attachFile") s.files.push(i);
    controls();
    input.focus();
    return;
  }
  if (key === "scheduled")
    return modal(
      "Scheduled",
      muted("Preview schedules only. Nothing runs in the background.") +
        option("scheduleNew", "add", "New schedule") +
        schedules
          .map((v, n) => option("schedule:" + n, "clock", v, "Weekly"))
          .join(""),
    );
  if (key === "scheduleNew" || key === "schedule")
    return form("Weekly task", schedules[i] || "", (v) => {
      if (key === "schedule") schedules[i] = v;
      else schedules.push(v);
      run("scheduled");
    });
  if (key === "plugins")
    return modal(
      "Connectors",
      muted("Simulated connections only.") +
        ["GitHub", "Drive", "Linear"]
          .map((name) =>
            option(
              "link:" + name,
              "plugin",
              name,
              links.has(name) ? "Connected" : "Connect",
            ),
          )
          .join(""),
    );
  if (key === "drive")
    return run(links.has("Drive") ? "samples" : "link:Drive");
  if (key === "link")
    return modal(
      arg,
      muted("This changes the status in the preview only.") +
        wrap(
          btn("close", "Cancel"),
          btn(
            "connect:" + arg,
            links.has(arg) ? "Disconnect" : "Simulate connection",
            "primary",
          ),
        ),
    );
  if (key === "connect") {
    if (links.has(arg)) links.delete(arg);
    else links.add(arg);
    showPanel();
    return toast(
      arg + (links.has(arg) ? " connected" : " disconnected") + " · Preview",
    );
  }
  if (key === "instructions" || key === "memory") {
    const id = (s.project || "Personal") + "|" + key;
    return form(
      (key === "memory" ? "Memory" : "Instructions") +
        " · " +
        (s.project || "Personal"),
      notes.get(id) || "",
      (v) => {
        notes.set(id, v);
        toast("Saved for this preview");
      },
      true,
    );
  }
  if (key === "remote")
    return modal(
      "Remote control",
      muted(
        "Simulate a connection status. No device or access permissions are involved.",
      ) +
        btn(
          "simulate",
          remote ? "Stop simulation" : "Simulate connection",
          "primary",
        ),
    );
  if (key === "simulate") {
    remote = !remote;
    return showPanel();
  }
  if (key === "settings") return openPreferences();
  if (key === "account")
    return popup(
      "<h3>Francisco L.</h3>" +
        muted("Genyxo Desktop · Offline preview") +
        option("settings", "settings", "Settings", "Ctrl ,") +
        option(
          "theme",
          "spark",
          theme() ? "Use dark theme" : "Use light theme",
        ) +
        option("permissions", "shield", "Permissions", s.permission) +
        option("shortcuts", "activity", "Keyboard shortcuts") +
        option("archive", "archive", "Archived sessions") +
        option("reset", "close", "Reset preview"),
    );
  if (key === "theme") {
    setPreferenceTheme(theme() ? "Dark" : "Light");
    return;
  }
  if (key === "shortcuts")
    return modal(
      "Keyboard shortcuts",
      muted("Ctrl / ⌘ K · Search workspace") +
        muted("Ctrl / ⌘ B · Toggle sidebar") +
        muted("Enter · Send     Shift + Enter · New line") +
        muted("/ · Commands     Esc · Close panel"),
    );
  if (key === "reset") {
    modal(
      "Reset preview?",
      muted("All changes in this window will be discarded.") +
        wrap(
          btn("close", "Cancel"),
          btn("resetNow", "Reset preview", "danger"),
        ),
    );
    return;
  }
  if (key === "resetNow") {
    location.reload();
    return;
  }
  if (key === "voice")
    return modal(
      "Voice preview",
      muted("Microphone access is off. Try a sample prompt.") +
        btn("template:0", "Insert sample prompt", "primary"),
    );
  if (key === "send") return send();
  if (key === "artifact") {
    const example = [report, orders, code, code][i];
    if (!example.deleted && !example.archived) go(example);
    return openFile(i);
  }
  if (key === "repo") return run("artifact:2");
  if (key === "activity" || key === "files" || key === "dismiss") {
    panel = panel === key || key === "dismiss" ? "" : key;
    wide = false;
    if (panel === "files" && !tabs.length) return openFile(dev ? 2 : 0);
    showPanel();
    if (!panel) input.focus();
    else $("#panel button").focus();
    return;
  }
  if (key === "fold") {
    if (folded.has(arg)) folded.delete(arg);
    else folded.add(arg);
    return showPanel();
  }
  if (key === "up" || key === "down") {
    const j = i + (key === "up" ? -1 : 1);
    [sections[i], sections[j]] = [sections[j], sections[i]];
    return showPanel();
  }
  if (key === "file") return openFile(i);
  if (key === "newTab")
    return popup(files.map((v, n) => option("file:" + n, "doc", v)).join(""));
  if (key === "tree") {
    tree = !tree;
    return showPanel();
  }
  if (key === "wide") {
    wide = !wide;
    return showPanel();
  }
  if (key === "closeTab") {
    tabs = tabs.filter((n) => n !== file);
    return tabs.length ? openFile(tabs.at(-1)) : run("dismiss");
  }
  if (key === "copy") {
    const copy = $(".viewer article").cloneNode(true);
    copy.querySelectorAll("button").forEach((b) => b.remove());
    navigator.clipboard
      ?.writeText(copy.textContent)
      .then(() => toast("Copied"))
      .catch(() => toast("Clipboard unavailable"));
    if (!navigator.clipboard) toast("Clipboard unavailable");
    return;
  }
  if (["save", "apply", "undo", "reject"].includes(key)) {
    if (s.permission === "Read only" && key !== "reject")
      return modal(
        "Read only",
        muted("File changes are disabled for this session.") +
          btn("permissions", "Review permissions"),
      );
    if (key === "save") s.saved = !s.saved;
    else
      s.patch = { apply: "Applied", undo: "Reverted", reject: "Rejected" }[key];
    if (s.title) conversation();
    showPanel();
    return toast("Updated in preview only");
  }
}

document.addEventListener("click", (event) => {
  const b = event.target.closest("button");
  if (!b) return;
  if (b.dataset.mode) {
    closeDrawer();
    if (active.mode !== b.dataset.mode) {
      const existing = trail
        .slice(0, historyIndex + 1)
        .reverse()
        .find((r) => r.mode === b.dataset.mode && !r.deleted && !r.archived);
      go(existing || make("", b.dataset.mode));
    }
    return;
  }
  if (!b.dataset.click) return;
  if (!pop.contains(b) && !dialog.contains(b)) {
    anchor = b;
    sessionTarget = null;
  }
  if (pop.matches(":popover-open") && !["projectQuery"].includes(b.id))
    pop.hidePopover();
  run(b.dataset.click);
});
input.addEventListener("input", () => {
  active.draft = input.value;
  resizeInput();
});
document.addEventListener("keydown", (e) => {
  if (e.isComposing || $("#prefs").open) return;
  if ((e.ctrlKey || e.metaKey) && e.key === "," && !dialog.open) {
    e.preventDefault();
    openPreferences();
    return;
  }
  if (dialog.open || pop.matches(":popover-open")) {
    const box = dialog.open ? dialog : pop;
    if (
      e.key === "Enter" &&
      e.target.id === "edit" &&
      e.target.tagName === "INPUT"
    ) {
      e.preventDefault();
      $("#body [data-click=confirm]").click();
    }
    if (e.key === "Enter" && ["query", "projectQuery"].includes(e.target.id)) {
      e.preventDefault();
      box.querySelector(".results button,#matches button")?.click();
    }
    if (
      ["ArrowDown", "ArrowUp"].includes(e.key) &&
      e.target.tagName !== "TEXTAREA"
    ) {
      const list = [...box.querySelectorAll("input,button:not([disabled])")];
      if (list.length) {
        e.preventDefault();
        list[
          (list.indexOf(e.target) +
            (e.key === "ArrowDown" ? 1 : -1) +
            list.length) %
            list.length
        ].focus();
      }
    }
    return;
  }
  if (e.key === "Escape") {
    if (document.body.classList.contains("drawer")) rail(false);
    else if (panel) run("dismiss");
    return;
  }
  if (e.target === input) {
    if (e.key === "/" && !input.value) {
      e.preventDefault();
      anchor = $("#skills");
      run("commands");
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (input.value.trim()) send();
      return;
    }
  }
  if (e.ctrlKey || e.metaKey) {
    const action = { k: "search", b: "rail", n: "new" }[e.key.toLowerCase()];
    if (action) {
      e.preventDefault();
      run(action);
    }
  }
});
narrow.addEventListener("change", () => {
  document.body.classList.remove("drawer", "closed");
  $("main").inert = false;
});
window.addEventListener("resize", () => {
  pop.hidePopover();
  resizeInput();
});
window.addEventListener("DOMContentLoaded", () => go(make()));
const jobs = [
  ["Frontend", "Review layout", "Browser sessions"],
  ["Backend", "Run tests", "Concurrent builds"],
  ["Research", "Compare sources", "Cloud"],
  ["Browser", "Inspect checkout", "Browser sessions"],
  ["Reviewer", "Read patch"],
  ["Documentation", "Update guide"],
  ["Accessibility", "Audit labels", "Cloud"],
];
const pausedJobs = new Set();
const stoppedJobs = new Set();

function drawAgents(confirmStop = false) {
  const available = limits
    .slice(0, 3)
    .map((label) => Number(valueOfPref(label)));
  let running = 0,
    queued = 0,
    cloud = 0;
  const rows = jobs
    .map(([name, task, kind], i) => {
      const remote = kind === "Cloud";
      const slot = limits.indexOf(kind);
      let state = "Running";
      if (stoppedJobs.has(i)) state = "Stopped";
      else if (pausedJobs.has(i)) state = "Paused";
      else if (!remote && (!available[0] || available[slot] === 0)) {
        state = "Queued";
        task = !available[0] ? "Local limit" : kind + " limit";
        queued++;
      } else {
        running++;
        if (remote) cloud++;
        else {
          available[0]--;
          if (slot > 0) available[slot]--;
        }
      }
      const label = state === "Paused" ? "Resume" : "Pause";
      return `<div class="jobLine"><div><strong>${name}</strong><small>${remote ? "Cloud" : "Local"} · ${task}</small></div><span class="jobState" data-state="${state}">${state}</span>${state === "Stopped" ? "" : btn("job:" + i, label, "soft", `aria-label="${label} ${name}"`)}</div>`;
    })
    .join("");
  const done = stoppedJobs.size === jobs.length;
  const paused = pausedJobs.size === jobs.length;
  $("#agentList").innerHTML = `
 <div class="jobLine"><div role="status"><strong>${running} running · ${queued} queued</strong><small>${running - cloud} local · ${cloud} cloud</small></div>
 ${btn("job:settings", icon("settings") + valueOfPref("Resource profile"), "soft", 'aria-label="Performance settings"')}</div>
 <div class="jobMetrics"><small>Demo · Device usage</small><label>CPU <progress value="58" max="100"></progress>58%</label><label>RAM <progress value="40" max="100"></progress>6.4 / 16 GB</label></div>
 ${rows}
 <div class="jobActions">${
   done
     ? btn("job:reset", "Reset demo")
     : confirmStop
       ? "<span>Stop all demo tasks, including queued work?</span>" +
         btn("job:cancel", "Cancel") +
         btn("job:confirm", "Confirm stop", "danger")
       : btn("job:pause", paused ? "Resume all" : "Pause all") +
         btn("job:stop", "Stop all", "danger")
 }</div>`;
}
function agentAction(action) {
  const key = action.split(":")[1];
  if (action === "manager") {
    closeDrawer();
    modal("Agent manager", '<div id="agentList"></div>');
    drawAgents();
    $("#agentList button").focus();
    return;
  }
  if (key === "settings") {
    prefs.addEventListener("close", () => $("#agentList button")?.focus(), {
      once: true,
    });
    return openPreferences("Performance");
  }
  if (key === "pause") {
    if (pausedJobs.size === jobs.length) pausedJobs.clear();
    else jobs.forEach((_, i) => pausedJobs.add(i));
  } else if (key === "confirm") jobs.forEach((_, i) => stoppedJobs.add(i));
  else if (key === "reset") {
    pausedJobs.clear();
    stoppedJobs.clear();
  } else if (Number.isInteger(+key)) {
    if (pausedJobs.has(+key)) pausedJobs.delete(+key);
    else pausedJobs.add(+key);
  }
  drawAgents(key === "stop");
  (
    $('#agentList [data-click="' + action + '"]') || $(".jobActions button")
  ).focus();
}
