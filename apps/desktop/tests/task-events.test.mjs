import assert from 'node:assert/strict';
import test from 'node:test';
import {
  newProjection, observeEvent, reconcileSnapshot, requestProjectionStop,
  interruptProjection, projectionActions, PROJECTION_LIMITS,
} from '../src/task-events/index.ts';

const scope = {profileId:'p-1', projectId:'project', conversationId:'chat', taskId:'task', runId:'r-1'};
const initial = () => newProjection(scope);
const event = (seq, data) => ({ ...scope, seq, at:1000+seq, ...data });
const phase = (seq, value) => event(seq,{kind:'transition',phase:value});
const run = () => [phase(1,'preparing'),phase(2,'awaiting_consent'),phase(3,'running')].reduce(observeEvent,initial());
const snapshot = (s, seq, overrides = {}) => ({...s.scope, seq, at:seq ? 1000+seq : null,
  phase:s.phase, step:s.step, usage:s.usage, limits:null, ...overrides});

test('records a normal acknowledged review/apply lifecycle without mutating inputs', () => {
  const running = run();
  const completed = [
    event(4,{kind:'step',step:'propose'}), phase(5,'review'), phase(6,'applying'), phase(7,'completed'),
    event(8,{kind:'usage',usage:{operations:2,credits:3}}),
  ].reduce(observeEvent,running);
  assert.equal(completed.phase,'completed');
  assert.equal(completed.seq,8);
  assert.equal(completed.step,'propose');
  assert.deepEqual(completed.usage,{operations:2,credits:3});
  assert.equal(completed.entries.length,8);
  assert.equal(running.entries.length,3);
  assert.equal(running.step,null);
  assert.equal(projectionActions(completed).autoExecute,false);
});

test('rejects crossing any identity boundary and discards free-form data', () => {
  const s = run();
  for (const key of Object.keys(scope)) {
    const other = key === 'projectId' ? null : 'other';
    assert.equal(observeEvent(s,{...phase(4,'completed'),[key]:other}),s);
    assert.equal(reconcileSnapshot(s,{...snapshot(s,4),[key]:other}),s);
  }
  const secret = 'ignored synthetic user text';
  const a = newProjection({...scope, unknown:secret});
  const b = observeEvent(a,event(1,{kind:'transition',phase:'preparing',credentials:secret,message:secret}));
  const c = reconcileSnapshot(b,snapshot(b,3,{phase:'running',usage:{credits:1,operations:2,path:secret},extra:secret}));
  assert.equal(c.phase,'running');
  assert.ok(!JSON.stringify(c).includes(secret));
  assert.throws(() => newProjection({...scope,taskId:'some/file'}), /Invalid projection identity/);
  assert.throws(() => newProjection({...scope,runId:'x'.repeat(65)}), /Invalid projection identity/);
  assert.doesNotThrow(() => newProjection({...scope,projectId:null}));
});

test('replay is a no-op; gaps stop incremental updates until a full snapshot covers the high water mark', () => {
  const s = run();
  assert.equal(observeEvent(s,phase(3,'running')),s);
  assert.equal(observeEvent(s,phase(2,'completed')),s);
  let blocked = observeEvent(s,phase(6,'completed'));
  assert.equal(blocked.sync,'needs_snapshot');
  assert.equal(blocked.seq,3);
  assert.equal(blocked.requiredSeq,6);
  assert.equal(observeEvent(blocked,phase(4,'review')),blocked);
  blocked = observeEvent(blocked,event(8,{kind:'step',step:'review'}));
  assert.equal(blocked.requiredSeq,8);
  assert.equal(reconcileSnapshot(blocked,snapshot(blocked,7)),blocked);
  const recovered = reconcileSnapshot(blocked,snapshot(blocked,8,{phase:'completed',step:'review'}));
  assert.equal(recovered.phase,'completed');
  assert.equal(recovered.sync,'confirmed');
  assert.equal(recovered.entries.length,3);
  assert.equal(observeEvent(recovered,phase(6,'completed')),recovered);
});

test('a local stop is idempotent intent; confirmed done wins over intent and stop-in-progress', () => {
  const s = run();
  const stop = requestProjectionStop(s);
  assert.equal(stop.phase,'running');
  assert.equal(stop.seq,3);
  assert.equal(requestProjectionStop(stop),stop);
  assert.equal(projectionActions(stop).requestStop,false);
  const stopping = observeEvent(stop,phase(4,'stopping'));
  assert.equal(stopping.phase,'stopping');
  for (const result of ['completed','cancelled']) {
    const last = observeEvent(stopping,phase(5,result));
    assert.equal(last.phase,result);
    assert.equal(last.stopRequested,false);
  }
  assert.equal(observeEvent(stop,phase(4,'completed')).phase,'completed');
  const blocked = interruptProjection(stop);
  assert.equal(projectionActions(blocked).requestSnapshot,true);
  assert.equal(blocked.phase,'running');
  assert.equal(reconcileSnapshot(blocked,snapshot(blocked,3)).stopRequested,true);
  assert.equal(reconcileSnapshot(blocked,snapshot(blocked,5,{phase:'cancelled'})).phase,'cancelled');
});

test('malformed or impossible updates cannot regress confirmed state or activate work', () => {
  const s = run();
  for (const bad of [
    phase(4,'applying'), phase(4,'nonsense'), event(4,{kind:'step',step:'free text'}),
    event(4,{kind:'usage',usage:{operations:2.5,credits:1}}),event(4,{kind:'command'}),
    {...phase(4,'review'),at:-3},{...phase(4,'review'),seq:NaN},
  ]) {
    const rejected = observeEvent(s,bad);
    assert.equal(rejected.sync,'needs_snapshot');
    assert.equal(rejected.seq,3);
    assert.equal(rejected.phase,'running');
    assert.equal(projectionActions(rejected).autoExecute,false);
  }
  for (const bad of [snapshot(s,2),snapshot(s,3,{phase:'review'}), snapshot(s,4,{phase:'draft'}),
    snapshot(s,4,{phase:'failed'}),snapshot(s,4,{step:'unknown'}),snapshot(s,4,{limits:{credits:-1,operations:3}})]) {
    assert.equal(reconcileSnapshot(s,bad),s);
  }
  const completed = observeEvent(s,phase(4,'completed'));
  assert.equal(reconcileSnapshot(completed,snapshot(completed,5,{phase:'running'})),completed);
});

test('refusal and failed reconciliation stay closed, expense caps are descriptive not execution permission', () => {
  const s = run();
  const rejected = [phase(4,'review'),phase(5,'rejected')].reduce(observeEvent,s);
  const failed = [phase(4,'reconciling'),phase(5,'failed')].reduce(observeEvent,s);
  for (const p of [rejected,failed]) {
    assert.equal(projectionActions(p).showReview,false);
    assert.equal(projectionActions(p).requestStop,false);
    assert.equal(projectionActions(p).autoExecute,false);
  }
  const capped = reconcileSnapshot(s,snapshot(s,4,{limits:{operations:2,credits:4},usage:{operations:1,credits:2}}));
  const reached = observeEvent(capped,event(5,{kind:'usage',usage:{operations:2,credits:3}}));
  assert.equal(projectionActions(capped).budgetReached,false);
  assert.equal(projectionActions(reached).budgetReached,true);
  assert.equal(projectionActions(reached).autoExecute,false);
  assert.equal(observeEvent(reached,event(6,{kind:'usage',usage:{operations:1,credits:0}})).sync,'needs_snapshot');
  assert.equal(reconcileSnapshot(reached,snapshot(reached,6,{usage:{operations:0,credits:1}})),reached);
});

test('long-running journal is bounded; seq, not wall-clock order, establishes replay identity', () => {
  let p = run();
  for (let i=4;i<=350;i++) p = observeEvent(p,{...event(i,{kind:'step',step:'read'}),at:1000-i});
  assert.equal(p.seq,350);
  assert.equal(p.entries.length,PROJECTION_LIMITS.retainedEntries);
  assert.equal(p.entries[0].seq,350-PROJECTION_LIMITS.retainedEntries+1);
  assert.equal(p.lastEventAt,650);
  assert.equal(observeEvent(p,phase(1,'preparing')),p);
});
