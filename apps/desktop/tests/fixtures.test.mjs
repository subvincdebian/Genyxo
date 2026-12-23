import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoQueue } from '../src/queue/demo.ts';
import { emptyQueue, PROFILE_LIMITS, queueReducer, schedulePreview } from '../src/queue/workspace.ts';

const count = (s, status) => s.tasks.filter(t => t.status === status).length;
const cloudRunning = s => s.tasks.filter(t => t.status === 'running' && t.kind === 'cloud').length;
const task = (s, id) => s.tasks.find(t => t.id === id);
const apply = (state, ...actions) => actions.reduce(queueReducer, state);

test('ordinary launch contains no sample jobs; test snapshots are fresh and repeatable', () => {
  assert.deepEqual(emptyQueue().tasks, []);
  assert.equal(createDemoQueue().tasks.length, 7);
  assert.equal(new Set(createDemoQueue().tasks.map(t => t.id)).size, 7);
  assert.notEqual(createDemoQueue().tasks, createDemoQueue().tasks);
  assert.deepEqual(createDemoQueue(), createDemoQueue('balanced'));
  assert.equal(emptyQueue().profile, 'balanced');
});

test('Eco → Balanced → Performance reproduces the prototype without charging local slots for cloud jobs', () => {
  const eco = createDemoQueue('eco');
  const balanced = queueReducer(eco, { type: 'profile', profile: 'balanced' });
  const perf = queueReducer(balanced, { type: 'profile', profile: 'performance' });
  for (const [s, running, waiting] of [[eco,4,3],[balanced,6,1],[perf,7,0]]) {
    assert.equal(count(s,'running'), running);
    assert.equal(count(s,'queued'), waiting);
    assert.equal(cloudRunning(s), 2);
  }
  assert.equal(task(eco, 'demo-browser').waitReason, 'local');
  assert.equal(task(balanced, 'demo-doc').waitReason, 'local');
  assert.deepEqual(queueReducer(perf, { type: 'profile', profile: 'eco' }), eco);
  assert.deepEqual(balanced, createDemoQueue('balanced'));
});

test('an unavailable browser/build slot does not reserve a local slot', () => {
  const job = (id, kind) => ({ id, label:id, stage:id, kind, status:'queued', waitReason:null });
  for (const kind of ['build', 'browser']) {
    const tasks = [job('one',kind), job('two',kind), job('three','local'), job('remote','cloud')];
    const scheduled = schedulePreview(tasks, PROFILE_LIMITS.eco);
    assert.deepEqual(scheduled.map(t => t.status), ['running','queued','running','running']);
    assert.equal(scheduled[1].waitReason, kind);
    assert.equal(schedulePreview(scheduled, PROFILE_LIMITS.eco), scheduled);
    assert.ok(tasks.every(t => t.status === 'queued'));
  }
});

test('individual controls acknowledge once, release slots and preserve terminal states', () => {
  const initial = createDemoQueue('eco');
  const paused = queueReducer(initial,{ type:'pause',id:'demo-front' });
  assert.equal(task(paused,'demo-front').status,'paused');
  assert.equal(task(paused,'demo-browser').status,'running');
  assert.equal(queueReducer(paused,{ type:'pause',id:'demo-front' }), paused);
  assert.equal(queueReducer(paused,{ type:'finish',id:'demo-doc' }), paused);
  const resumed = queueReducer(paused,{ type:'resume',id:'demo-front' });
  assert.deepEqual(resumed,initial);
  const terminal = apply(initial, { type:'finish',id:'demo-back' }, { type:'cancel',id:'demo-research' });
  assert.equal(task(terminal,'demo-back').status,'done');
  assert.equal(task(terminal,'demo-research').status,'cancelled');
  assert.equal(queueReducer(terminal,{ type:'resume',id:'demo-research' }),terminal);
  assert.equal(queueReducer(terminal,{ type:'cancel',id:'demo-back' }),terminal);
  assert.equal(queueReducer(terminal,{ type:'pause',id:'missing' }),terminal);
  assert.deepEqual(initial, createDemoQueue('eco'));
});

test('bulk controls include queued work, skip terminal work, and never start an empty queue', () => {
  const s = queueReducer(createDemoQueue(), { type:'finish',id:'demo-front' });
  const paused = queueReducer(s,{ type:'pauseAll' });
  assert.equal(count(paused,'paused'),6);
  assert.equal(count(paused,'done'),1);
  assert.deepEqual(queueReducer(paused,{ type:'resumeAll' }), s);
  const stopped = queueReducer(paused,{ type:'cancelAll' });
  assert.equal(count(stopped,'cancelled'),6);
  assert.equal(count(stopped,'done'),1);
  assert.equal(queueReducer(stopped,{ type:'resumeAll' }), stopped);
  assert.equal(queueReducer(stopped,{ type:'cancelAll' }),stopped);
  const none = emptyQueue();
  assert.equal(queueReducer(none,{ type:'pauseAll' }),none);
});

test('custom profiles validate limits and reset atomically to a selected preset', () => {
  const state = createDemoQueue('balanced');
  const limits = {local:8,browser:1,build:2,indexing:'minimal'};
  const updated = queueReducer(state, {type:'limits', limits});
  assert.equal(updated.custom,true);
  assert.equal(task(updated,'demo-browser').waitReason,'browser');
  limits.browser = 4;
  assert.equal(updated.limits.browser,1);
  assert.equal(state.limits.browser,2);
  assert.deepEqual(queueReducer(updated,{ type:'profile',profile:'balanced' }), state);
  for (const overrides of [{local:0},{local:9},{browser:5},{browser:1.5},{build:NaN},{indexing:'other'}]) {
    assert.equal(queueReducer(state,{type:'limits',limits:{...state.limits,...overrides}}),state);
  }
});
