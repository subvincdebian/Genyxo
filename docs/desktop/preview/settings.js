// Each entry describes one control in the offline preview. No credentials or OS APIs.
const profiles = {
  Balanced: ["4", "2", "1", "Adaptive"],
  Eco: ["2", "1", "1", "Minimal"],
  Performance: ["8", "4", "2", "Full"],
};
const limits = [
  "Local agents",
  "Browser sessions",
  "Concurrent builds",
  "Background indexing",
];
const prefSections = [
  [
    "Account",
    "shield",
    {
      Profile: [
        ["Profile photo", "@Choose", "Choose a sample avatar"],
        ["Display name", "=Francisco"],
        ["Greet me by name", true],
        ["Organization ID", "@View", "Personal workspace"],
      ],
      "Sign-in and security": [
        ["Two-step verification", "@Set up"],
        ["Where you’re logged in", "@Manage"],
        ["Sign out of all devices", "!Sign out"],
        ["Code sign-ins", "@Manage"],
        ["End all Code sessions", "!End all"],
      ],
      "Trusted devices": [
        ["Trusted devices", "@Manage"],
        ["Passkeys", "@Add"],
        ["Remove all keys", "!Remove"],
        ["Require trusted devices", false],
        ["Local devices", "@View"],
      ],
      "Account management": [["Delete account", "!Delete"]],
    },
  ],
  [
    "Billing",
    "doc",
    {
      Plan: [
        ["Current plan", "@Compare", "Genyxo Pro · Example subscription"],
        ["Payment methods", "@Manage", "Test card ending in 4242"],
        ["Add payment method", "@Add"],
        ["Billing details", "@Update"],
        ["Automatic payments", false],
        ["Tax ID", "@Add"],
      ],
      "Payment history": [
        ["Invoices", "@View", "Sample invoices and payment status"],
      ],
      Subscription: [["Cancel subscription", "!Cancel plan"]],
    },
  ],
  [
    "Usage",
    "activity",
    {
      "Plan limits": [
        ["Session usage", "%34", "34% used · Example data"],
        ["This week", "%62", "62% used · Example data"],
        ["Included usage", "@View", "Promotional allowance and bonus credits"],
        ["Limit resets", "@Reset"],
        ["Refresh usage", "@Refresh"],
      ],
      "Usage credits": [
        ["Monthly spend limit", "$25"],
        ["Auto-reload", false],
        ["Reload amount", "$10"],
        ["Guest passes", "@View", "Preview an invitation without sending it"],
      ],
    },
  ],
  [
    "Appearance",
    "spark",
    {
      General: [
        ["Theme", ["Dark", "Light", "System"]],
        ["Interface font", ["Inter", "System", "Serif"]],
        ["Response font", ["Match interface", "Serif", "Mono"]],
        ["Transcript width", ["Standard", "Narrow", "Wide"]],
        ["Zoom", ["100%", "90%", "110%", "125%", "150%"]],
      ],
      Accessibility: [
        ["Motion", ["System", "Reduced", "Full"]],
        ["Contrast", ["System", "High", "Standard"]],
        ["Popups", ["Auto-dismiss", "Keep visible"]],
        [
          "Dynamic conversations",
          true,
          "Render only visible messages in long sessions",
        ],
        ["Conversation outline", "@Open"],
        ["Scroll to bottom on send", true],
        ["Single-key shortcuts", true],
      ],
      "Code appearance": [
        ["Light code theme", ["Genyxo Light", "Paper", "Solar"]],
        ["Dark code theme", ["Genyxo Dark", "Midnight", "Graphite"]],
        ["Code font", ["Consolas", "Menlo", "Monospace"]],
        ["Code font size", ["13 px", "14 px", "16 px", "18 px"]],
      ],
    },
  ],
  [
    "Your Genyxo",
    "chat",
    {
      Personalization: [
        [
          "Instructions for Genyxo",
          "~",
          "Writing style and preferences for this workspace",
        ],
      ],
      Memory: [
        ["Search and reference chats", false],
        ["Generate memory from sessions", false],
        ["Genyxo memory", "~", "Review, edit or clear example memories"],
        ["Apps with memory", "@Manage"],
        ["Reset memory", "!Reset"],
      ],
    },
  ],
  [
    "Capabilities",
    "grid",
    {
      "Tools and files": [
        ["Charts and diagrams in chat", true],
        ["Create and edit files", true],
        ["Internet while creating files", false],
        ["Allowed websites", "@Manage"],
        [
          "Credentials",
          "@Manage",
          "Sample references only. Never enter a real key.",
        ],
        ["Design systems", "@Manage"],
        ["Cloud sandboxes", "@Manage"],
        ["Allow credentials from any organization", false],
      ],
      Voice: [
        ["Microphone", ["System default", "Built-in microphone"]],
        ["Spoken language", ["English", "Українська", "Русский"]],
        ["Dictation language", ["Auto", "English", "Українська", "Русский"]],
        ["Hold to record", false],
        ["Voice style", ["Warm", "Clear", "Calm"]],
        ["Voice speed", ["Normal", "Slow", "Fast"]],
        ["Approve by voice", false],
      ],
      "Computer use": [
        ["Enable computer use", false],
        ["Unhide apps after tasks", true],
        ["Interaction mode", ["Background", "Full control"]],
        ["Denied apps", "@Manage"],
        ["Add blocked app", "@Add"],
        ["Preferred browser", ["System default", "Chrome", "Edge", "Built-in"]],
      ],
      Advanced: [
        ["Connectors in new chats", ["As needed", "Always", "Never"]],
        ["Suggest connectors", true],
        ["Switch models on flagged messages", false],
        ["Allow model switching in Code", false],
        ["Research tools beta", false],
      ],
      Projects: [
        ["Coordinator model", models],
        ["Thread model", models],
        ["Thread effort", ["Medium", "Low", "High"]],
        ["Reset active threads", "!Reset"],
      ],
      "Site permissions": [
        ["Default site policy", ["Ask", "Block", "Allow listed"]],
        ["Website exceptions", "@Manage"],
        ["Genyxo in other apps", "@Manage"],
      ],
    },
  ],
  [
    "Notifications",
    "activity",
    {
      "Push notifications": [
        ["Finished responses", true],
        ["Scheduled tasks", true],
        ["Code session updates", true],
        ["Code permission requests", true],
        ["Project activity", false],
      ],
      Email: [
        ["Scheduled task emails", false],
        ["Mentions and replies", false],
        ["Comments on artifacts", false],
        ["Artifacts shared with you", false],
      ],
      "On this computer": [
        ["Permission requests", ["Banners", "Off"]],
        ["Questions", ["Banners", "Off"]],
        ["Task complete", ["Banners", "Off"]],
        ["Notification sound", ["System sound", "Soft", "None"]],
      ],
    },
  ],
  [
    "Privacy",
    "shield",
    {
      "Data preferences": [
        ["Data protection", "@View"],
        ["Data use", "@View"],
        ["Location metadata", false],
        ["Cookie preferences", "@Manage"],
        ["Help improve AI models", false],
      ],
      "Your data": [
        ["Export data", "@Preview"],
        ["Shared chats", "@Manage"],
        ["Shared artifacts", "@Manage"],
        ["Uploaded files", "@Manage"],
        ["Your feedback", "@View"],
        ["Quick write data", "@Manage"],
        ["Memory preferences", ">Your Genyxo"],
        ["Shared Code sessions", "@Manage"],
        ["Delete stored sessions", "!Delete"],
      ],
    },
  ],
  [
    "Wellbeing",
    "clock",
    {
      "Time and focus": [
        [
          "Break reminders",
          [
            "None",
            "15 minutes",
            "30 minutes",
            "45 minutes",
            "1 hour",
            "2 hours",
          ],
        ],
        ["Quiet hours", false],
        ["Start time", ":22:00"],
        ["End time", ":07:00"],
        ["Days", "days"],
      ],
      Reflect: [["Your report", "@View", "Sample activity and focus time"]],
    },
  ],
  [
    "Plugins",
    "plugin",
    {
      "Your plugins": [["Browse plugins", "plugins"]],
    },
  ],
  [
    "Code",
    "code",
    {
      "Your setup": [
        ["Personal instructions", "~"],
        ["Output style", ["Default", "Concise", "Explanatory"]],
        [
          "All Code settings",
          "~",
          "Local preview · No configuration is applied",
        ],
        ["Branch prefix", "=feat/"],
        ["Label sessions by status", false],
        ["Default transcript view", ["Normal", "Focus", "Thinking", "Verbose"]],
        ["Code theme and font", ">Appearance"],
        ["Import from another editor", "@Import"],
        ["Code memory", ">Your Genyxo"],
        ["Code sign-in devices", ">Account"],
        ["Dynamic workflows", false],
        ["Prompt suggestions", true],
        ["Summary and next steps", true],
        ["Unrelated task", ["Ask me", "New session", "Keep here"]],
      ],
      "Pull requests": [
        [
          "Open pull requests automatically",
          ["Off", "Draft only", "Ready for review"],
        ],
        ["Auto-fix pull requests", false],
        ["Archive after merge or close", false],
      ],
      Tools: [
        ["Use built-in browser", false],
        ["Auto-open files", true],
        ["Keep cookies", ["Until quit", "Per session", "Shared"]],
        ["Allowed sites", "@Manage"],
      ],
      "Local development": [
        [
          "Bypass permissions mode",
          false,
          "Visual simulation only. No permissions are bypassed.",
        ],
        ["Archive inactive sessions", ["Never", "7 days", "30 days"]],
        ["Worktree location", ["Inside project", "Separate folder"]],
        ["Remote control", ["Off", "Start only", "Manage session"]],
      ],
      Folders: [
        ["Project folders", "@Manage"],
        ["Add folder", "@Add"],
        ["Use a separate Git worktree", true],
        ["Max sessions per folder", "#4"],
        ["Always list folder", true],
        ["Allow sessions without a folder", true],
      ],
      "Cloud and sleep": [
        ["Allow cloud sessions to use this computer", false],
        ["Keep awake for Code", ["While working", "Never", "Always"]],
        ["Cloud environments", "@Manage"],
        ["Add environment", "@Add"],
      ],
    },
  ],
  [
    "Desktop app",
    "screen",
    {
      Application: [
        ["Desktop version", "@Details", "Genyxo Desktop · Interactive preview"],
        ["Release channel", ["Latest", "Stable", "Preview"]],
        ["Run on startup", false],
        ["Keep running in system tray", false],
        ["Keep computer awake", false],
      ],
      "Keyboard shortcuts": [
        ["Quick entry shortcut", "=Ctrl+Alt+Space"],
        ["Dictation shortcut", "=Ctrl+D"],
        ["Keyboard shortcuts", "@Manage"],
      ],
      "Downloads and storage": [
        ["Pause downloads on metered connections", true],
        ["Ask where to save downloads", true],
        ["Storage usage", "@View"],
        ["Storage folder", "@Change"],
        ["Trusted folders", "@Manage"],
      ],
      "Desktop tools": [
        ["Broadcast mode", false],
        ["Quick write", false],
        ["Dictate anywhere", false],
      ],
      "Browser use": [
        ["Connected browsers", "@Recheck"],
        ["Open links in built-in browser", false],
        ["Browser allowed sites", "@Manage"],
        ["Extensions", "@Manage"],
      ],
    },
  ],
  [
    "Performance",
    "spark",
    {
      "Device profile": [
        [
          "Resource profile",
          [...Object.keys(profiles), "Custom"],
          "Applies to this device. Cloud tasks keep their own limits.",
        ],
      ],
      "Local limits": [
        [
          limits[0],
          ["4", "1", "2", "3", "6", "8"],
          "Includes browsers and builds",
        ],
        [limits[1], ["2", "1", "3", "4"]],
        [limits[2], ["1", "2"]],
        [
          limits[3],
          ["Adaptive", "Minimal", "Full"],
          "Indexing policy · Preview only",
        ],
      ],
    },
  ],
];
const prefs = $("#prefs"),
  page = $("#prefPage"),
  prefDetail = $("#prefDetail"),
  query = $("#prefSearch");
const prefValues = new Map(),
  examples = new Map();
const prefRows = prefSections.flatMap(([name, , groups], section) =>
  Object.entries(groups).flatMap(([group, items]) =>
    items.map(([label, type, desc = ""]) => {
      const initial = Array.isArray(type)
        ? type[0]
        : typeof type === "boolean"
          ? type
          : type.slice(1);
      prefValues.set(label, initial);
      return { name, section, group, label, type, desc };
    }),
  ),
);
const valueOfPref = (name) => prefValues.get(name);
let category = 0;
const systemLight = matchMedia("(prefers-color-scheme: light)");
function greetingText() {
  return valueOfPref("Greet me by name")
    ? "Good evening, <span>" +
        esc(valueOfPref("Display name").trim().split(" ")[0] || "there") +
        "</span>"
    : "What can we <span>create together?</span>";
}
function setPreferenceTheme(name) {
  prefValues.set("Theme", name);
  document.documentElement.classList.toggle(
    "light",
    name === "Light" || (name === "System" && systemLight.matches),
  );
}
systemLight.addEventListener("change", () =>
  setPreferenceTheme(valueOfPref("Theme")),
);
function applyPrefs() {
  const v = valueOfPref;
  setPreferenceTheme(v("Theme"));
  const root = document.documentElement;
  root.style.setProperty(
    "--reading",
    { Narrow: "660px", Standard: "800px", Wide: "980px" }[
      v("Transcript width")
    ],
  );
  root.style.fontFamily = {
    Inter: "Inter,system-ui,sans-serif",
    System: "system-ui",
    Serif: "Georgia,serif",
  }[v("Interface font")];
  root.style.setProperty(
    "--response",
    { "Match interface": "inherit", Serif: "Georgia,serif", Mono: "monospace" }[
      v("Response font")
    ],
  );
  root.style.setProperty("--codeSize", parseInt(v("Code font size")) + "px");
  root.style.setProperty("--codeFamily", v("Code font") + ",monospace");
  root.style.fontSize = v("Zoom");
  root.classList.toggle("reduce", v("Motion") === "Reduced");
  root.classList.toggle("contrast", v("Contrast") === "High");
  root.dataset.darkCode = v("Dark code theme");
  root.dataset.lightCode = v("Light code theme");
  if (active && !active.title) home();
  $(".account span:nth-child(2)").firstChild.textContent =
    (v("Display name").trim() || "Francisco") + " ";
  $(".avatar").textContent =
    examples.get("Profile photo")?.[0] ||
    v("Display name").trim().slice(0, 1).toUpperCase() ||
    "F";
}
function openPreferences(name) {
  closeDrawer();
  pop.hidePopover();
  if (name) category = prefSections.findIndex((s) => s[0] === name);
  query.value = "";
  drawSettings();
  prefs.showModal();
  query.focus();
}
function prefButton(id, content, cls = "soft") {
  return `<button class="${cls}" data-pref="${id}">${content}</button>`;
}
function drawSettings() {
  const term = query.value.trim().toLowerCase();
  const rows = prefRows.filter((r) =>
    term
      ? [r.name, r.group, r.label, r.desc]
          .join(" ")
          .toLowerCase()
          .includes(term)
      : r.section === category,
  );
  $("#prefNav").innerHTML = prefSections
    .map(
      ([name, k], i) =>
        `<button data-pref="tab:${i}" aria-current="${!term && category === i}">${icon(k)}${name}</button>`,
    )
    .join("");
  const title = term ? "Search results" : prefSections[category][0];
  let last = "";
  let html = `<div class="prefHead"><h2>${title}</h2><small>Preview · This window only</small></div>`;
  if (!rows.length) html += muted("No settings found. Try a different search.");
  for (const row of rows) {
    const group = term ? row.name + " / " + row.group : row.group;
    if (group !== last) {
      if (last) html += "</section>";
      html += "<section><h3>" + group + "</h3>";
      last = group;
      if (group === "General") html += themeSamples();
    }
    html += prefControl(row);
  }
  page.innerHTML = html + (last ? "</section>" : "");
  page.scrollTop = 0;
  if ($("#pluginFilter")) drawPlugins();
}
function themeSamples() {
  return (
    '<div class="samples">' +
    ["Dark", "Light", "System"]
      .map(
        (t) =>
          `<button data-pref="theme:${t}" aria-pressed="${valueOfPref("Theme") === t}"><span class="sample ${t}"><i></i><b></b><em></em></span>${t}</button>`,
      )
      .join("") +
    "</div>"
  );
}
function prefControl(row) {
  const { label, type, desc } = row,
    n = prefRows.indexOf(row),
    val = valueOfPref(label),
    attr = `aria-label="${label}" data-setting="${n}"`;
  let ctrl;
  if (typeof type === "boolean")
    ctrl = `<button role="switch" ${attr} aria-checked="${val}" data-pref="switch:${n}"></button>`;
  else if (Array.isArray(type))
    ctrl = `<select ${attr}>${type.map((t) => `<option ${val === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  else if (type === "plugins")
    return '<input type="search" id="pluginFilter" aria-label="Filter plugins" placeholder="Filter plugins"><div class="filters" id="pluginTypes"></div><div id="pluginRows"></div>';
  else if (type === "days")
    ctrl =
      '<div class="days">' +
      ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
        .map(
          (d) =>
            `<button data-pref="day" aria-pressed="${!prefValues.get("skip" + d)}">${d}</button>`,
        )
        .join("") +
      "</div>";
  else if (type.startsWith("%"))
    ctrl = `<progress aria-label="${label}" value="${val}" max="100"></progress>`;
  else if ("=:$#".includes(type[0]))
    ctrl = `<input ${attr} type="${type[0] === ":" ? "time" : "$#".includes(type[0]) ? "number" : "text"}" min="${type[0] === "#" ? 1 : 0}" maxlength="60" value="${esc(val)}">`;
  else
    ctrl = prefButton(
      "detail:" + n,
      type === "~" ? "Edit" : type.startsWith(">") ? "Open" : type.slice(1),
      type.startsWith("!") ? "danger" : "soft",
    );
  return `<div class="setting"><div>${label}${desc ? "<small>" + esc(desc) + "</small>" : ""}</div>${ctrl}</div>`;
}
let pluginType = "All";
const pluginList = [
  ["GitHub", "Connectors"],
  ["Drive", "Connectors"],
  ["Browser", "Connectors"],
  ["Computer use", "Connectors"],
  ["Linear", "Connectors"],
  ["Document assistant", "Skills"],
  ["Code reviewer", "Skills"],
  ["Local MCP server", "Local"],
  ["Workspace hooks", "Local"],
];
function drawPlugins() {
  const term = $("#pluginFilter").value.toLowerCase();
  $("#pluginTypes").innerHTML = ["All", "Connectors", "Skills", "Local"]
    .map(
      (t) =>
        `<button data-pref="filter:${t}" aria-pressed="${pluginType === t}">${t}</button>`,
    )
    .join("");
  $("#pluginRows").innerHTML =
    pluginList
      .map(([name, kind], i) =>
        (pluginType === "All" || pluginType === kind) &&
        name.toLowerCase().includes(term)
          ? `<div class="setting"><div>${name}<small>${kind} · ${links.has(name) ? "Active" : "Inactive"}</small></div>${prefButton("plugin:" + i, "Manage")}</div>`
          : "",
      )
      .join("") || muted("No matching plugins");
}
const samples = {
  "Code sign-ins": ["Code · Windows demo", "CLI · Example device"],
  Passkeys: ["This device", "External security key"],
  "Add payment method": ["Demo credit card", "Demo debit card"],
  "Billing details": ["Personal billing", "Company billing"],
  "Tax ID": ["Demo business profile", "Personal profile"],
  "Included usage": ["Base allowance · 500 credits", "Promotion · 50 credits"],
  "Limit resets": ["Session reset", "Weekly reset"],
  "Refresh usage": ["Last synced · Offline example"],
  "Guest passes": ["Guest invitation · Not sent"],
  Credentials: ["Example API reference", "Example service identity"],
  "Design systems": ["Genyxo UI", "Project tokens"],
  "Cloud sandboxes": ["Isolated Linux", "No-network workspace"],
  "Denied apps": ["Password manager", "Private browser"],
  "Add blocked app": ["Sample mail app", "Sample calendar app"],
  "Genyxo in other apps": ["Browser extension", "IDE integration"],
  "Your feedback": ["No feedback in this preview"],
  "Quick write data": ["Example draft"],
  "Add environment": ["Linux · Read only", "Linux · Isolated tests"],
  Extensions: ["Browser integration", "Editor integration"],
  "Website exceptions": ["docs.example.org", "assets.example.org"],
  "Browser allowed sites": ["docs.example.org", "assets.example.org"],
  "Shared Code sessions": ["Example code review"],
  "Add folder": ["Reports", "Storefront"],
  "Storage folder": ["Genyxo demo storage", "Custom demo storage"],

  "Profile photo": ["F", "G", "A"],
  "Organization ID": ["demo-workspace"],
  "Where you’re logged in": [
    "Desktop · Current preview",
    "Browser · Example session",
  ],
  "Trusted devices": ["Windows · Example", "macOS · Example"],
  "Local devices": ["Desktop · Offline"],
  Invoices: ["March · 20 credits · Paid", "February · 20 credits · Paid"],
  "Current plan": ["Personal", "Pro", "Team"],
  "Your report": ["Focused time · 42 min", "Breaks · 2"],
  "Keyboard shortcuts": [
    "Search · Ctrl K",
    "Toggle sidebar · Ctrl B",
    "Settings · Ctrl ,",
  ],
  "Storage usage": ["Cached files · 12 MB", "Documents · 4 MB"],
  "Conversation outline": ["Prompt", "Activity", "Result"],
  "Export data": ["Conversations", "Artifacts", "Preferences"],
  "Payment methods": ["Demo card · 4242"],
  "Two-step verification": ["Authenticator app", "Security key"],
  "Import from another editor": ["VS Code", "Cursor"],
  "Connected browsers": ["Edge · Example", "Chrome · Example"],
  "Project folders": ["Reports", "Storefront"],
  "Allowed websites": ["Standard download sites", "No external sites"],
  "Data protection": [
    "Separate workspace data",
    "Review access before sharing",
  ],
  "Data use": ["Offline mock data only"],
  "Desktop version": ["Genyxo Desktop · Design preview"],
  "Shared artifacts": ["March report.md"],
  "Uploaded files": ["orders.csv"],
  "Cloud environments": ["Example sandbox"],
  "Apps with memory": ["Genyxo", "Code"],
  "Cookie preferences": ["Essential", "Optional"],
  "Usage credits": ["Example monthly balance"],
};
function detail(title, content, label, callback) {
  prefDetail.innerHTML =
    '<h2 id="prefTitle">' +
    esc(title) +
    "</h2>" +
    muted(
      "Offline preview. No account, system, billing or security changes will be made.",
    ) +
    content +
    wrap(
      prefButton("cancel", "Close"),
      callback ? prefButton("save", label, "primary") : "",
    );
  prefDetail.showModal();
  if (callback)
    prefDetail.querySelector('[data-pref="save"]').onclick = () => {
      callback();
      prefDetail.close();
      applyPrefs();
    };
}
function showPrefDetail(r) {
  const { label, type } = r;
  if (type.startsWith(">")) {
    category = prefSections.findIndex((t) => t[0] === type.slice(1));
    query.value = "";
    drawSettings();
    page.focus();
    return;
  }
  if (type === "~") {
    detail(
      label,
      '<textarea aria-label="Edit preference" rows="6" maxlength="3000" placeholder="Use sample text only">' +
        esc(valueOfPref(label)) +
        "</textarea>",
      "Save in preview",
      () => prefValues.set(label, $("#prefDetail textarea").value),
    );
    return;
  }
  if (type.startsWith("!")) {
    detail(
      label,
      muted("Confirm this action for the demonstration only."),
      "Confirm preview",
      () => {
        if (label === "Reset memory") prefValues.set("Genyxo memory", "");
        toast("Simulated only");
      },
    );
    return;
  }
  const items =
    samples[label] ??
    (/site|browser/i.test(label)
      ? ["example.org"]
      : /folder/i.test(label)
        ? ["Reports", "Storefront"]
        : /session|chat/i.test(label)
          ? ["Example session"]
          : [label + " · Example workspace"]);
  const readonly =
    ["View", "Details", "Preview", "Refresh", "Recheck"].includes(
      type.slice(1),
    ) || label === "Invoices";
  const content =
    '<div class="sampleList">' +
    items
      .map(
        (t, i) =>
          `<label>${readonly ? "" : `<input type="${label === "Profile photo" ? "radio" : "checkbox"}" name="demo" value="${i}" ${(label !== "Profile photo" && (!examples.has(label) || examples.get(label).includes(t))) || (label === "Profile photo" && t === (examples.get(label)?.[0] || "F")) ? "checked" : ""}>`}${esc(t)}</label>`,
      )
      .join("") +
    "</div>";
  detail(
    label,
    content,
    "Apply in preview",
    readonly
      ? null
      : () => {
          const chosen = [...prefDetail.querySelectorAll("input:checked")].map(
            (e) => items[+e.value],
          );
          examples.set(
            label,
            label === "Profile photo"
              ? [...new Set([...chosen, ...items])]
              : chosen,
          );
        },
  );
}
prefs.addEventListener("click", (e) => {
  const b = e.target.closest("[data-pref]");
  if (!b) return;
  const [key, arg] = b.dataset.pref.split(":");
  if (key === "exit") return prefs.close();
  if (key === "tab") {
    category = +arg;
    query.value = "";
    drawSettings();
    $("#prefNav [aria-current=true]").focus();
    return;
  }
  if (key === "theme") {
    setPreferenceTheme(arg);
    page
      .querySelectorAll(".samples button")
      .forEach((t) => t.setAttribute("aria-pressed", String(t === b)));
    page.querySelector('select[aria-label="Theme"]').value = arg;
    return;
  }
  if (key === "day") {
    const next = b.getAttribute("aria-pressed") !== "true";
    prefValues.set("skip" + b.textContent, !next);
    b.setAttribute("aria-pressed", next);
    return;
  }
  if (key === "filter") {
    pluginType = arg;
    drawPlugins();
    return;
  }
  if (key === "plugin") {
    const [name, kind] = pluginList[+arg];
    detail(
      name,
      muted(kind + " · " + (links.has(name) ? "Active" : "Inactive")),
      links.has(name) ? "Deactivate in preview" : "Activate in preview",
      () => {
        if (links.has(name)) links.delete(name);
        else links.add(name);
        drawPlugins();
        showPanel();
      },
    );
    return;
  }
  const row = prefRows[+arg];
  if (key === "switch") {
    const val = !valueOfPref(row.label);
    prefValues.set(row.label, val);
    b.setAttribute("aria-checked", val);
    applyPrefs();
  }
  if (key === "detail") showPrefDetail(row);
});
prefDetail.addEventListener("click", (e) => {
  if (e.target.dataset.pref === "cancel") prefDetail.close();
});
query.oninput = drawSettings;
prefs.addEventListener("input", (e) => {
  if (e.target.id === "pluginFilter") drawPlugins();
});
prefs.addEventListener("change", (e) => {
  const el = e.target,
    r = prefRows[Number(el.dataset.setting)];
  if (!r) return;
  if (!el.validity.valid || (el.type === "number" && !el.value)) {
    el.value = valueOfPref(r.label);
    return;
  }
  prefValues.set(r.label, el.value);
  if (r.name === "Performance") {
    if (limits.includes(r.label)) prefValues.set("Resource profile", "Custom");
    else if (profiles[el.value])
      limits.forEach((label, i) =>
        prefValues.set(label, profiles[el.value][i]),
      );
    for (const select of page.querySelectorAll("select[data-setting]")) {
      const row = prefRows[Number(select.dataset.setting)];
      if (row.name === "Performance") select.value = valueOfPref(row.label);
    }
    if ($("#agentList")) drawAgents();
  }
  applyPrefs();
  if (r.label === "Theme") {
    page
      .querySelectorAll(".samples button")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(b.textContent === el.value)),
      );
  }
});
