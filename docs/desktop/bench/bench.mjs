// P01 / offline-only. No network, subprocesses, account credentials or app imports.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const SEED = 12022026;
const TYPES = ['C', 'D', 'K', 'C', 'D'];
const MODES = ['account-fixture', 'queue-fixture', 'mixed-fixture'];
const digest = (value) => createHash('sha256').update(value).digest('hex');
const quantile = (sorted, p) => sorted[Math.ceil(p * sorted.length) - 1];
const stats = (sample) => {
  const s = [...sample].sort((a, b) => a - b);
  return { n: s.length, p50: quantile(s, .5), p95: quantile(s, .95), p99: quantile(s, .99), max: s.at(-1) };
};
function rng(seed) {
  let state = seed >>> 0;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
}

// Round-robin by task ordinal, not five consecutive starts for one user.
export function workload(users = 100, seed = SEED) {
  assert(Number.isInteger(users) && users >= 1 && users <= 100);
  const next = rng(seed);
  return Array.from({ length: users * 5 }, (_, i) => {
    const ordinal = Math.floor(i / users);
    const user = i % users;
    const profile = 'U' + String(user + 1).padStart(3, '0');
    const type = TYPES[ordinal];
    return { task: profile + '/T' + (ordinal + 1), profile, type,
      card: type + String(1 + ((user + ordinal) % 10)).padStart(2, '0'),
      serviceTicks: 2 + (next() % 7), fakeCost: type === 'C' ? 1 : 0 };
  });
}
export function history(seed = SEED) {
  const next = rng(seed);
  return Array.from({length: 10_000}, (_, i) => ({
    id: i + 1, conversation: 1 + i % 100, role: Math.floor(i / 100) % 2 ? 'assistant' : 'user',
    text: 'fixture-' + next().toString(16)
  }));
}
export function simulate({users = 100, streams = 1, mode = MODES[0], seed = SEED} = {}) {
  assert([1, 5, 10].includes(streams)); assert(MODES.includes(mode));
  const tasks = workload(users, seed);
  // All arrive at virtual tick zero. Fixed per-slot durations are synthetic, NOT milliseconds.
  const starts = [], chatStart = [], waits = [], ttft = [], ends = [];
  const open = new Map(), settled = new Set(), ledger = new Map();
  const remaining = [...tasks]; let tick = 0, peak = 0, emitted = 0, queueJobs = 0;
  while (remaining.length || open.size) {
    for (const [key, run] of open) {
      if (run.end !== tick) continue;
      assert(!settled.has(key)); settled.add(key);
      ledger.set(run.task.profile, (ledger.get(run.task.profile) || 0) + run.task.fakeCost);
      ends.push(tick); open.delete(key);
    }
    // In mixed mode reserve one free lane for pending chat, without starving other tasks.
    while (open.size < streams && remaining.length) {
      let ix = 0;
      if (mode === 'mixed-fixture' && streams > 1 && ![...open.values()].some(v => v.task.type === 'C')) {
        const c = remaining.findIndex(t => t.type === 'C'); if (c >= 0) ix = c;
      }
      const task = remaining.splice(ix, 1)[0];
      const queued = mode === 'queue-fixture' || (mode === 'mixed-fixture' && task.type !== 'C');
      const dispatch = queued ? 1 : 0;
      queueJobs += Number(queued); waits.push(tick); starts.push(task.task);
      if (task.type === 'C') { chatStart.push(task.profile); ttft.push(tick + dispatch + 1); }
      assert(!open.has(task.task) && !settled.has(task.task));
      open.set(task.task,{task, end: tick + dispatch + task.serviceTicks});
    }
    peak = Math.max(peak, open.size);
    // Interleave one synthetic progress event per active lane per virtual tick.
    emitted += open.size;
    if (open.size) tick++;
  }
  assert.equal(settled.size, tasks.length); assert.equal(open.size, 0);
  assert.equal(new Set(starts).size,tasks.length); assert.equal(new Set(chatStart).size, users);
  assert(peak <= streams);
  for (const {profile} of tasks) assert.equal(ledger.get(profile), 2);
  return {mode, users, streams, logicalTasks: tasks.length, queuedAdapterTasks: queueJobs,
    peakLanes: peak, virtualElapsedTicks: tick, syntheticProgressEvents: emitted,
    queueWaitTicks: stats(waits), chatFirstTokenFromArrivalTicks: stats(ttft),
    completeFromArrivalTicks: stats(ends), virtualSettlements: settled.size, fakeCredits: 2 * users,
    openAtDrain: open.size, startOrderSha256: digest(starts.join('\n'))};
}
export function replayHistory(rows, lanes) {
  assert([1,5,10].includes(lanes)); assert.equal(rows.length, 10_000);
  const packets = Array.from({length:lanes}, () => []);
  for (const row of rows) packets[(row.conversation - 1) % lanes].push(row);
  const byConversation = new Map(), seen = new Set();
  for (let i = 0, remaining = rows.length; remaining; i++) {
    for (const pipe of packets) {
      const row = pipe[i]; if (!row) continue; remaining--;
      assert(!seen.has(row.id)); seen.add(row.id);
      const thread = byConversation.get(row.conversation) || [];
      assert(!thread.length || thread.at(-1).id < row.id);
      thread.push(row); byConversation.set(row.conversation,thread);
    }
  }
  assert.equal(seen.size,10000); assert.equal(byConversation.size,100);
  const canonical = [...byConversation.entries()].sort((a,b)=>a[0]-b[0]);
  for (const [,items] of canonical) assert.equal(items.length,100);
  return {lanes, messages:seen.size, conversations:byConversation.size,
    mergedSha256:digest(JSON.stringify(canonical))};
}
export function suite() {
  const catalog = workload(); const transcript = history();
  const unique = new Set(catalog.map(t=>t.task)); assert.equal(unique.size,500);
  assert.equal(new Set(catalog.map(t=>t.card)).size,30);
  assert.equal(transcript.length,10_000); assert.equal(new Set(transcript.map(m=>m.id)).size,10_000);
  const counts = {};
  for(const t of catalog) counts[t.type]=(counts[t.type]||0)+1;
  const runs = [];
  // 10-user warm-up excluded from reports. Each ramp is a fresh virtual stand.
  for (const streams of [1,5,10]) for (const mode of MODES) {
    simulate({users:10,streams,mode});
    for (const users of [25,50,100]) {
      const one = simulate({users,streams,mode});
      for (let i = 1; i < 3; i++) assert.deepEqual(simulate({users,streams,mode}),one);
      runs.push(one);
    }
  }
  const historyRuns = [1,5,10].map(n=>replayHistory(transcript,n)); assert.equal(new Set(historyRuns.map(r=>r.mergedSha256)).size,1);
  return {schema:1,historyRuns,adapter:'in-memory-only',seed:SEED,counts,historyMessages:transcript.length,
    historySha256:digest(JSON.stringify(transcript)), tasksSha256:digest(JSON.stringify(catalog)),
    repeatsPerScenario:3, wallClockOrNativeMetrics:false, runs};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const arg = process.argv[2] || '--summary';
  if (arg === '--tasks' || arg === '--history') {
    for(const item of arg === '--tasks' ? workload() : history()) console.log(JSON.stringify(item));
  } else if (arg === '--summary' || arg === '--json') {
    const report=suite();
    console.log(arg === '--json' ? JSON.stringify(report,null,2) : JSON.stringify({
      seed: report.seed, tasks:500, taskTypes:report.counts, history:report.historyMessages,
      historySha256:report.historySha256,tasksSha256:report.tasksSha256,
      historyLanes:report.historyRuns.map(r=>r.lanes), mergedHistorySha256:report.historyRuns[0].mergedSha256,
      scenarios:report.runs.length, repeats:3, maxOpen:Math.max(...report.runs.map(x=>x.peakLanes)),
      unclosed:report.runs.reduce((n,r)=>n+r.openAtDrain,0), reportSha256:digest(JSON.stringify(report))
    },null,2));
  } else { console.error('Use --summary, --json, --tasks or --history'); process.exitCode=2; }
}

