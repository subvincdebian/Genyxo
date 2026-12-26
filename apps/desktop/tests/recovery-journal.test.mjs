import assert from 'node:assert/strict';
import test from 'node:test';
import { replayRecoveryJournal } from '../src/recovery-journal/index.ts';

const scope = { workspaceId: 'space', runId: 'run', agentId: 'agent', operationId: 'op' };
const ver = (snapshotId, fingerprint) => ({ snapshotId, fingerprint });
const change = (fileId) => ({ fileId, before: ver(fileId + ':v1', fileId + ':before'),
  after: ver(fileId + ':v2', fileId + ':after'), backupId: fileId + ':backup', stagedId: fileId + ':staged' });
const a = change('report'), b = change('export');
const backup = (file) => ({ artifactId: file.backupId, sourceVersion: file.before });
const staged = (file) => ({ artifactId: file.stagedId, sourceVersion: file.after });
const consent = (file) => ({ ...scope, choice: 'replace-original', fileId: file.fileId, before: file.before, after: file.after });
const prepare = (file) => ({ fileId: file.fileId, kind: 'prepared', backup: backup(file), staged: staged(file) });
const begin = (file) => ({ ...prepare(file), kind: 'write-started', consent: consent(file), observed: file.before });
const confirm = (file) => ({ fileId: file.fileId, kind: 'write-confirmed', observed: file.after });
const restore = (file) => ({ fileId: file.fileId, kind: 'restore-started', observed: file.after, backup: backup(file) });
const observe = (file, current = file.before, replaceSafety = 'verified') => ({
  ...scope, fileId: file.fileId, backup: backup(file), staged: staged(file),
  target: { state: 'present', version: current, replaceSafety },
});
const stamp = (events) => events.map((e, n) => ({ ...scope, ...e, sequence: n + 1 }));
const replay = (events, changes = [a, b]) => replayRecoveryJournal(scope, changes, stamp(events));

test('only a prepared, observed, consented exact snapshot can be replaced; default is a new copy', () => {
  const ready = replay([prepare(a)]);
  assert.deepEqual(ready.planWrite(observe(a)), {
    kind: 'copy-only', fileId: a.fileId, source: staged(a), reason: 'copy-default', mustCreateNewDestination: true,
  });
  assert.deepEqual(ready.planWrite(observe(a), consent(a)), {
    kind: 'replace-original', fileId: a.fileId, source: staged(a), expectedCurrent: a.before, mustAtomicallyCheckVersion: true,
  });
  assert.equal(replay([]).planWrite(observe(a), consent(a)).reason, 'not-prepared');
  assert.equal(ready.planWrite(observe(a, a.before, 'locked'), consent(a)).reason, 'unsafe-target');
  assert.equal(ready.planWrite(observe(a, a.before, 'unverified'), consent(a)).kind, 'copy-only');
  assert.equal(ready.planWrite(observe(a, ver('newer', a.before.fingerprint)), consent(a)).reason, 'stale-target');
  assert.equal(ready.planWrite(observe(a, ver(a.before.snapshotId, 'other-bytes')), consent(a)).reason, 'stale-target');
  assert.equal(ready.planWrite({ ...observe(a), backup: undefined }, consent(a)).kind, 'copy-only');
  assert.equal(ready.planWrite({ ...observe(a), staged: { ...staged(a), sourceVersion: a.before } }, consent(a)).kind, 'blocked');
  for (const refusal of [{ ...consent(a), agentId: 'other' }, { ...consent(a), fileId: b.fileId },
    { ...consent(a), after: ver('old-approval', a.after.fingerprint) }])
    assert.throws(() => ready.planWrite(observe(a), refusal), /Stale or out-of-scope/);
});

test('failure after file one yields partial state and restores only a selected confirmed version', () => {
  const sequence = [prepare(a), prepare(b), begin(a), confirm(a), begin(b),
    { fileId: b.fileId, kind: 'write-failed', reason: 'no-space' }];
  const journal = replay(sequence);
  assert.deepEqual(journal.files, [{ fileId: a.fileId, phase: 'applied' }, { fileId: b.fileId, phase: 'write-failed', failure: 'no-space' }]);
  assert.deepEqual(journal.planUndo([observe(b)]), [{ kind: 'unchanged', fileId: b.fileId, reason: 'not-written' }]);
  assert.deepEqual(journal.planUndo([observe(a, a.after)]), [{
    kind: 'restore-original', fileId: a.fileId, source: backup(a), expectedCurrent: a.after, mustAtomicallyCheckVersion: true,
  }]);
  assert.deepEqual(journal.planUndo([observe(a, a.after), observe(b)]), [
    ...journal.planUndo([observe(a, a.after)]), ...journal.planUndo([observe(b)]),
  ]);
  assert.deepEqual(journal.planUndo([]), []);
  assert.equal(journal.planWrite(observe(b), consent(b)).reason, 'write-state');
  assert.deepEqual(replay(JSON.parse(JSON.stringify(sequence))).files, journal.files);
});

test('later edits, disappearance and unsafe observations cannot trigger an in-place undo', () => {
  const journal = replay([prepare(a), begin(a), confirm(a)]);
  for (const current of [ver('new-version', a.after.fingerprint), ver(a.after.snapshotId, 'different-bytes'), a.before]) {
    const [plan] = journal.planUndo([observe(a, current)]);
    assert.deepEqual(plan, { kind: 'copy-only', fileId: a.fileId, source: backup(a),
      reason: 'stale-target', mustCreateNewDestination: true });
  }
  for (const target of [{ state: 'missing' }, { state: 'unreadable' }])
    assert.equal(journal.planUndo([{ ...observe(a), target }])[0].reason, 'stale-target');
  assert.equal(journal.planUndo([observe(a, a.after, 'locked')])[0].reason, 'unsafe-target');
  for (const evidence of [undefined, backup(b), { ...backup(a), sourceVersion: ver('other', a.before.fingerprint) }])
    assert.equal(journal.planUndo([{ ...observe(a, a.after), backup: evidence }])[0].kind, 'blocked');
});

test('cancel before writing preserves old file; crashes in write or undo cannot manufacture success', () => {
  const prepared = replay([prepare(a)]);
  assert.equal(prepared.planUndo([observe(a)])[0].reason, 'not-written');
  const writing = replay([prepare(a), begin(a)]);
  assert.equal(writing.planUndo([observe(a)])[0].reason, 'not-written');
  const uncertain = writing.planUndo([observe(a, a.after)])[0];
  assert.equal(uncertain.kind, 'copy-only'); assert.equal(uncertain.reason, 'uncertain-write');
  for (const reason of ['cancelled', 'locked', 'no-space', 'unknown']) {
    const interrupted = replay([prepare(a), begin(a), { fileId: a.fileId, kind: 'write-failed', reason }]);
    assert.equal(interrupted.files[0].failure, reason);
    assert.equal(interrupted.planUndo([observe(a, a.after)])[0].reason, 'uncertain-write');
  }
  const step = [prepare(a), begin(a), confirm(a), restore(a)];
  const restoredVersion = ver('restored-fresh-id', a.before.fingerprint);
  const current = observe(a, restoredVersion);
  assert.equal(replay(step).planUndo([current])[0].reason, 'uncertain-restore');
  const failed = replay([...step, { fileId: a.fileId, kind: 'restore-failed', reason: 'unknown' }]);
  assert.equal(failed.planUndo([observe(a, a.after)])[0].reason, 'uncertain-restore');
  const restored = replay([...step, { fileId: a.fileId, kind: 'restore-confirmed', observed: restoredVersion }]);
  assert.equal(restored.files[0].phase, 'restored');
  assert.equal(restored.planUndo([current])[0].reason, 'already-restored');
  assert.equal(restored.planUndo([observe(a, ver('user-newer', restoredVersion.fingerprint))])[0].reason, 'stale-target');
});

test('out-of-order journal facts, missing prep, tampered versions and identity reuse fail closed', () => {
  assert.throws(() => replay([begin(a)]), /prior preparation/);
  assert.throws(() => replay([confirm(a)]), /exact proposed version/);
  assert.throws(() => replay([prepare(a), begin(a), restore(a)]), /confirmed/);
  assert.throws(() => replay([{ ...prepare(a), backup: backup(b) }]), /exact backup/);
  assert.throws(() => replay([prepare(a), { ...begin(a), staged: staged(b) }]), /prior preparation/);
  assert.throws(() => replay([prepare(a), begin(a), { ...confirm(a), observed: a.before }]), /exact proposed version/);
  assert.throws(() => replay([prepare(a), begin(a), confirm(a), { ...restore(a), backup: backup(b) }]), /confirmed/);
  assert.throws(() => replay([prepare(a), begin(a), confirm(a), restore(a),
    { fileId: a.fileId, kind: 'restore-confirmed', observed: a.before }]), /new snapshot identity/);
  assert.throws(() => replay([prepare(a), { ...begin(a), operationId: 'other' }]), /operation scope/);
  assert.throws(() => replayRecoveryJournal(scope, [a], [{ ...stamp([prepare(a)])[0], sequence: 2 }]), /event sequence/);
  assert.throws(() => replay([], [a, a]), /Overlapping/);
  assert.throws(() => replay([], [a, { ...b, backupId: a.stagedId }]), /Overlapping/);
  const journal = replay([]);
  assert.throws(() => journal.planUndo([observe(a), observe(a)]), /duplicate undo/);
  assert.throws(() => journal.planUndo([{ ...observe(a), workspaceId: 'other' }]), /operation scope/);
});

test('journal and plans are immutable; native observations are not carried forward from planning', () => {
  const input = structuredClone([a, b]);
  const obs = structuredClone(observe(a));
  const journal = replay([prepare(a)], input);
  const plan = journal.planWrite(obs, consent(a));
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.expectedCurrent) && Object.isFrozen(plan.source.sourceVersion));
  assert.throws(() => { plan.expectedCurrent.snapshotId = 'replace-any'; }, TypeError);
  input[0].before.snapshotId = 'tampered-input';
  assert.equal(journal.planWrite(obs, consent(a)).kind, 'replace-original');
  obs.target.version.snapshotId = 'changed-after-plan';
  assert.equal(journal.planWrite(obs, consent(a)).kind, 'copy-only');
  assert.equal(plan.expectedCurrent.snapshotId, a.before.snapshotId);
  assert.equal(plan.mustAtomicallyCheckVersion, true);
});
