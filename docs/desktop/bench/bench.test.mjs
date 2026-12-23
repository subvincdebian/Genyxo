import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workload, history, replayHistory, simulate, suite } from './bench.mjs';

test('100 profiles, five unique tasks, all 30 P00 card IDs resolve', () => {
  const items = workload(), counts = new Map(), ids = new Set();
  const tasksDoc = readFileSync(new URL('../fixtures/tasks.md',import.meta.url),'utf8');
  for(const t of items) {
    assert(!ids.has(t.task)); ids.add(t.task);
    assert(tasksDoc.includes('| '+t.card+' |'),'missing P00 card '+t.card);
    counts.set(t.profile, (counts.get(t.profile)||'')+t.type);
  }
  assert.equal(items.length,500); assert.equal(counts.size,100);
  assert([...counts.values()].every(x=>x==='CDKCD'));
  assert.equal(new Set(items.map(t=>t.card)).size,30);
  assert.deepEqual(items,workload()); assert.notDeepEqual(items,workload(100,1));
});
test('10k messages across 100 conversations survive 1, 5, and 10 interleaved streams', () => {
  const rows=history();
  const results=[1,5,10].map(n=>replayHistory(rows,n));
  assert(results.every(x=>x.messages===10000 && x.conversations===100));
  assert.equal(new Set(results.map(x=>x.mergedSha256)).size,1);
  const dupe=[...rows]; dupe[100]=dupe[0]; assert.throws(()=>replayHistory(dupe,5));
});
test('no residual work or double settlement, adapter types and limits respected',() => {
  for (const mode of ['account-fixture','queue-fixture','mixed-fixture']) {
    const r=simulate({mode,streams:5});
    assert.equal(r.virtualSettlements,500); assert.equal(r.fakeCredits,200); assert.equal(r.openAtDrain,0);
    assert.equal(r.peakLanes,5); assert.equal(r.chatFirstTokenFromArrivalTicks.n,200);
    assert.equal(r.queuedAdapterTasks,mode==='account-fixture'?0:mode==='queue-fixture'?500:300);
  }
});
test('out-of-profile users, streams and modes are rejected',() => {
  for(const users of [0,101,1.2]) assert.throws(()=>workload(users));
  for(const streams of [-1,0,2,11]) assert.throws(()=>simulate({streams}));
  assert.throws(()=>simulate({mode:'real-provider'}));
});
test('scenario matrix and canonical output repeat byte-for-byte',() => {
  const r = suite(); assert.deepEqual(r,suite()); assert.equal(r.runs.length,27); assert.equal(r.repeatsPerScenario,3);
  assert.equal(new Set(r.runs.map(x=>[x.mode,x.users,x.streams].join('/'))).size,27);
  assert.equal(r.wallClockOrNativeMetrics,false);
});
