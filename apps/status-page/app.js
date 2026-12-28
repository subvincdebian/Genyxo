const STATUS_URL = "./data/status.json";
const STALE_AFTER_MS = 60 * 60 * 1000;
const STATUS_WORDS = { operational: "Working", degraded: "Slow", outage: "Down", unknown: "No data yet" };

const el = (id) => document.getElementById(id);

const text = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
const word = (value) => String(value ?? "").replace(/[^\w-]/g, "");

function formatPct(v) {
  if (typeof v !== "number" || Number.isNaN(v)) return "No data";
  return `${v.toFixed(v === 100 ? 2 : 3)}%`;
}

function formatMs(v) {
  if (typeof v !== "number" || Number.isNaN(v) || v <= 0) return "No data";
  return `${Math.round(v)} ms`;
}

function formatDate(iso) {
  if (!iso) return "No data";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function checksIn(history) {
  return (history || []).reduce((sum, bucket) => sum + (Number(bucket.total) || 0), 0);
}

function isStale(iso) {
  const time = new Date(iso || "").getTime();
  return Number.isNaN(time) || Date.now() - time > STALE_AFTER_MS;
}

function overallState(data) {
  if (!data.sla || !data.sla.totalChecks90d) return "unknown";
  if (isStale(data.generatedAt)) return "stale";
  return STATUS_WORDS[data.overallStatus] ? data.overallStatus : "unknown";
}

function pad90Days(history) {
  const byDate = new Map((history || []).map((b) => [b.date, b]));
  const days = [];
  const now = new Date();
  for (let i = 89; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const key = d.toISOString().slice(0, 10);
    days.push(byDate.get(key) || { date: key, total: 0, success: 0, uptime: null, avgLatencyMs: 0, maxLatencyMs: 0 });
  }
  return days;
}

function barClass(bucket) {
  if (!bucket || bucket.total === 0 || bucket.uptime === null) return "bar";
  if (bucket.uptime >= 99.9) return "bar bar-op";
  if (bucket.uptime >= 99.0) return "bar bar-deg";
  return "bar bar-out";
}

function setupTooltip(bar, bucket) {
  const tip = el("tooltip");
  bar.addEventListener("mouseenter", (e) => {
    const body =
      bucket.total === 0
        ? `${bucket.date}\nNo checks recorded`
        : `${bucket.date}\nUptime: ${formatPct(bucket.uptime)}\nChecks: ${bucket.success}/${bucket.total}\nAvg: ${formatMs(bucket.avgLatencyMs)} · Max: ${formatMs(bucket.maxLatencyMs)}`;
    tip.textContent = body;
    tip.style.whiteSpace = "pre-line";
    tip.hidden = false;
    positionTooltip(e, tip);
  });
  bar.addEventListener("mousemove", (e) => positionTooltip(e, tip));
  bar.addEventListener("mouseleave", () => {
    tip.hidden = true;
  });
}

function positionTooltip(e, tip) {
  const x = Math.min(window.innerWidth - 250, e.clientX + 12);
  const y = Math.max(12, e.clientY - 76);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

function render(data) {
  const state = overallState(data);
  const measured = state !== "unknown";
  el("region-pill").textContent = `Checked from ${data.region || "one region"}`;
  el("region-pill").hidden = !measured;
  el("updated-pill").textContent = measured ? `Updated ${formatDate(data.generatedAt)}` : "Not checked yet";

  el("overall-banner").className = `banner banner-${state}`;
  const titles = {
    operational: "Everything is working",
    degraded: "Some services are slow",
    outage: "Some services are down",
    stale: "The data is out of date",
    unknown: "No data yet",
  };
  const descs = {
    operational: "All automatic checks passed.",
    degraded: "Some checks took longer than usual.",
    outage: "Some automatic checks failed. Details are below.",
    stale: `The last check was on ${formatDate(data.generatedAt)}. The state may have changed since then.`,
    unknown: "Automatic checks have not run yet, so the state of the services is not known.",
  };
  el("overall-title").textContent = titles[state];
  el("overall-desc").textContent = descs[state];

  const sla = data.sla || {};
  const target = sla.targetPercent || 99.95;
  const share = (value) => (measured ? formatPct(value) : "No data");
  el("kpi-24h").textContent = share(sla.uptime24hPercent);
  el("kpi-30d").textContent = share(sla.uptime30dPercent);
  el("kpi-90d").textContent = share(sla.uptime90dPercent);
  el("kpi-target").textContent = `${target}%`;
  el("kpi-checks").textContent = `Checks: ${(sla.totalChecks90d || 0).toLocaleString("en")}`;

  const list = el("components-list");
  list.innerHTML = "";
  (data.components || []).forEach((comp) => {
    const checked = checksIn(comp.history) > 0;
    const status = checked && STATUS_WORDS[comp.status] ? comp.status : "unknown";
    const uptime = checked ? formatPct(comp.uptime90d) : "No data";
    const row = document.createElement("div");
    row.className = "component-row";

    const top = document.createElement("div");
    top.className = "component-top";
    top.innerHTML = `
      <div>
        <span class="component-name">${text(comp.name)}</span>
        <span class="component-group">${text(comp.group)}</span>
      </div>
      <div class="component-stats">
        ${checked ? `<span>${formatMs(comp.lastLatencyMs)}</span>` : ""}
        <span class="badge badge-${status}">${STATUS_WORDS[status]}</span>
      </div>
    `;
    row.appendChild(top);

    const bars = document.createElement("div");
    bars.className = "uptime-bars";
    bars.setAttribute("role", "img");
    bars.setAttribute("aria-label", `${comp.name}, last 90 days: ${uptime}`);
    pad90Days(comp.history).forEach((bucket) => {
      const bar = document.createElement("div");
      bar.className = barClass(bucket);
      setupTooltip(bar, bucket);
      bars.appendChild(bar);
    });
    row.appendChild(bars);

    const axis = document.createElement("div");
    axis.className = "bar-axis";
    axis.innerHTML = `<span>90 days ago</span><span>${uptime}</span><span>Today</span>`;
    row.appendChild(axis);

    list.appendChild(row);
  });

  const tbody = el("models-tbody");
  tbody.innerHTML = "";
  const models = data.models || [];
  if (models.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No measurements yet.</td></tr>`;
  } else {
    const maxP95 = Math.max(1500, ...models.map((m) => m.p95Ms || m.lastDurationMs || 0));
    models.forEach((m) => {
      const tr = document.createElement("tr");
      const pct = Math.min(100, Math.round(((m.p95Ms || m.lastDurationMs || 0) / maxP95) * 100));
      tr.innerHTML = `
        <td class="mono">${text(m.model)}</td>
        <td><span class="badge badge-${word(m.status)}">${text(STATUS_WORDS[m.status] || m.status)}</span></td>
        <td class="mono">${formatMs(m.lastTtftMs)}</td>
        <td class="mono">${formatMs(m.p50Ms || m.lastDurationMs)}</td>
        <td class="mono">${formatMs(m.p95Ms || m.lastDurationMs)}</td>
        <td>
          <div class="latency-track" title="p95: ${formatMs(m.p95Ms || m.lastDurationMs)}">
            <div class="latency-fill" style="width:${pct}%"></div>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  const incList = el("incidents-list");
  incList.innerHTML = "";
  const incidents = data.incidents || [];
  if (incidents.length === 0) {
    incList.innerHTML = `<div class="empty-state">${measured ? "No incidents recorded." : "No checks yet, so no incidents could be recorded."}</div>`;
  } else {
    incidents.forEach((inc) => {
      const card = document.createElement("div");
      card.className = "incident-card";
      card.innerHTML = `
        <div class="incident-top">
          <span class="incident-title">${text(inc.title)}</span>
          <span class="badge badge-${inc.status === "resolved" ? "operational" : "outage"}">${text(inc.status)}</span>
        </div>
        <div class="incident-meta">
          Started: ${text(formatDate(inc.startedAt))}${inc.resolvedAt ? ` · Resolved: ${text(formatDate(inc.resolvedAt))}` : ""}
        </div>
        ${inc.details ? `<div class="incident-meta">${text(inc.details)}</div>` : ""}
      `;
      incList.appendChild(card);
    });
  }
}

async function loadStatus() {
  try {
    const resp = await fetch(`${STATUS_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    render(data);
  } catch {
    el("overall-banner").className = "banner banner-unknown";
    el("overall-title").textContent = "Status could not be loaded";
    el("overall-desc").textContent = "Reload the page in a minute. The services themselves may still be working.";
  }
}

loadStatus();
setInterval(loadStatus, 60000);
