import assert from 'node:assert/strict';
import test from 'node:test';
import { replayTeamReview } from '../src/team-review/index.ts';

const scope = { tenantId: 'team-a', projectId: 'reports' };
const teamB = { ...scope, tenantId: 'team-b' };
const otherProject = { ...scope, projectId: 'private-reports' };
const artifact = { ...scope, artifactId: 'xlsx-1' };
const versionOne = { ...artifact, versionId: 'version-1' };
const versionTwo = { ...artifact, versionId: 'version-2' };
const task = { ...scope, taskId: 'job-1' };
const as = (accountId, where = scope) => ({ ...where, accountId });
const role = (accountId, value) => ({ kind: 'role', accountId, role: value });
const author = as('owner');
const reviewer = as('reviewer');
const observer = as('observer');
const outsider = as('other-editor');
const unknown = as('unknown');
const share = {
  kind: 'artifact-created', artifactId: artifact.artifactId, versionId: versionOne.versionId,
  authorId: author.accountId, reviewers: [reviewer.accountId, unknown.accountId], observers: [observer.accountId],
};
const approve = { kind: 'approved', artifactId: artifact.artifactId, versionId: versionOne.versionId, reviewerId: reviewer.accountId };
const makeTask = { kind: 'task-created', taskId: task.taskId, ownerId: author.accountId };
const stop = { ...makeTask, kind: 'task-stopped' };
const edit = { kind: 'version-created', artifactId: artifact.artifactId, versionId: versionTwo.versionId, authorId: author.accountId };
const start = [role('owner', 'author'), role('reviewer', 'reviewer'), role('observer', 'observer'),
  role('other-editor', 'author'), role('unknown', 'future-role'), share, makeTask];
function stamp(events, where = scope) {
  return events.map((e, i) => ({ ...e, ...where, sequence: i + 1, eventId: 'event-' + (i + 1) }));
}
function replay(events, where = scope) {
  return replayTeamReview(where, stamp(events, where));
}

test('tenant/project/account and per-object grants deny silent cross-space reads', () => {
  const state = replay(start);
  const b = replay(start, teamB);
  const refB = { ...artifact, ...teamB };
  assert.equal(b.readArtifact(as(author.accountId, teamB), refB)?.tenantId, teamB.tenantId);
  for (const who of [outsider, unknown, as('not-a-member'), as(author.accountId, teamB), as(author.accountId, otherProject),
    { ...unknown, role: 'author' }]) {
    assert.equal(state.readArtifact(who, artifact), undefined);
    assert.equal(state.auditArtifact(who, artifact), undefined);
    assert.equal(state.canApprove(who, versionOne), false);
  }
  assert.equal(state.readArtifact(author, refB), undefined);
  assert.equal(b.readArtifact(author, refB), undefined);
  assert.equal(state.readArtifact(author, { ...artifact, artifactId: 'not-found' }), undefined);
  assert.equal(state.readArtifact(author, artifact)?.role, 'author');
  assert.equal(state.readArtifact(reviewer, artifact)?.role, 'reviewer');
  assert.equal(state.readArtifact(observer, artifact)?.role, 'observer');
  assert.equal(state.readVersion(observer, versionTwo), undefined);
  assert.equal(state.auditArtifact(observer, artifact), undefined);
  assert.equal(state.canApprove(author, versionOne), false);
  assert.equal(state.canApprove(observer, versionOne), false);
  assert.equal(state.canApprove(reviewer, versionOne), true);
});

test('task read and stop are restricted to current owner and author role', () => {
  const state = replay(start);
  assert.equal(state.readTask(author, task)?.status, 'queued');
  assert.equal(state.canStopTask(author, task), true);
  for (const who of [reviewer, observer, outsider, unknown, as(author.accountId, teamB), as(author.accountId, otherProject)]) {
    assert.equal(state.readTask(who, task), undefined);
    assert.equal(state.canStopTask(who, task), false);
  }
  assert.equal(state.readTask(author, { ...task, ...teamB }), undefined);
  assert.throws(() => replay([...start, { ...stop, ownerId: outsider.accountId }]), /owner or state/);
  assert.throws(() => replay([...start, { ...stop, ownerId: reviewer.accountId }]), /owner access/);
  const revoked = replay([...start, role(author.accountId, null)]);
  assert.equal(revoked.readTask(author, task), undefined);
  assert.equal(revoked.canStopTask(author, task), false);
  assert.throws(() => replay([...start, role(author.accountId, null), stop]), /owner access/);
  const stopped = replay([...start, stop]);
  assert.equal(stopped.readTask(author, task)?.status, 'stopped');
  assert.equal(stopped.canStopTask(author, task), false);
  assert.throws(() => replay([...start, stop, stop]), /owner or state/);
});

test('approval is version-bound and editing invalidates it with author/reviewer audit', () => {
  const approved = replay([...start, approve]);
  const current = approved.readVersion(author, versionOne);
  assert.deepEqual(current.approvals, [{ accountId: reviewer.accountId, versionId: versionOne.versionId, sequence: 8 }]);
  assert.equal(approved.canApprove(reviewer, versionOne), false);
  assert.equal(approved.canApprove(reviewer, versionTwo), false);
  const updated = replay([...start, approve, edit]);
  assert.equal(updated.readVersion(author, versionOne), undefined);
  assert.deepEqual(updated.readVersion(author, versionTwo).approvals, []);
  assert.equal(updated.canApprove(reviewer, versionOne), false);
  assert.equal(updated.canApprove(reviewer, versionTwo), true);
  assert.deepEqual(updated.auditArtifact(reviewer, artifact).slice(-2), [
    { sequence: 9, accountId: reviewer.accountId, versionId: versionOne.versionId, action: 'approval-invalidated', reason: 'version' },
    { sequence: 9, accountId: author.accountId, versionId: versionTwo.versionId, action: 'version-created' },
  ]);
  assert.throws(() => replay([...start, approve, edit, approve]), /Approval denied/);
  assert.throws(() => replay([...start, approve, edit, { ...edit, versionId: versionOne.versionId }]), /cannot be reused/);
  assert.throws(() => replay([...start, { ...approve, reviewerId: observer.accountId }]), /Approval denied/);
  assert.throws(() => replay([...start, { ...approve, reviewerId: unknown.accountId }]), /Approval denied/);
  assert.throws(() => replay([...start, { ...approve, reviewerId: author.accountId }]), /Approval denied/);
  const withdrawn = replay([...start, approve, { ...approve, kind: 'approval-withdrawn' }]);
  assert.deepEqual(withdrawn.readVersion(author, versionOne).approvals, []);
  assert.equal(withdrawn.canApprove(reviewer, versionOne), true);
});

test('role changes, unknown roles and regrants never resurrect an earlier approval', () => {
  const initial = [...start, approve];
  for (const nextRole of [null, 'observer', 'author', 'not-supported']) {
    const revoked = [...initial, role(reviewer.accountId, nextRole)];
    const state = replay(revoked);
    assert.equal(state.readArtifact(reviewer, artifact), undefined);
    assert.equal(state.auditArtifact(reviewer, artifact), undefined);
    assert.equal(state.canApprove(reviewer, versionOne), false);
    assert.deepEqual(state.readArtifact(author, artifact).approvals, []);
    assert.deepEqual(state.auditArtifact(author, artifact).at(-1), {
      sequence: 9, accountId: reviewer.accountId, versionId: versionOne.versionId, action: 'approval-invalidated', reason: 'role',
    });
    assert.throws(() => replay([...revoked, approve]), /Approval denied/);
    const again = replay([...revoked, role(reviewer.accountId, 'reviewer')]);
    assert.deepEqual(again.readVersion(reviewer, versionOne).approvals, []);
    assert.equal(again.canApprove(reviewer, versionOne), true);
  }
  const fresh = replay([...initial, role(reviewer.accountId, null), role(reviewer.accountId, 'reviewer'), approve]);
  assert.deepEqual(fresh.readVersion(author, versionOne).approvals.map(a => a.sequence), [11]);
});

test('removing recipients clears their approvals only, and re-adding them needs a fresh decision', () => {
  const secondReviewer = 'second-reviewer';
  const pre = [...start.slice(0, 5), role(secondReviewer, 'reviewer'),
    { ...share, reviewers: [...share.reviewers, secondReviewer] }, makeTask, approve, { ...approve, reviewerId: secondReviewer }];
  const unshare = { kind: 'sharing-changed', authorId: author.accountId, artifactId: artifact.artifactId,
    reviewers: [secondReviewer], observers: [] };
  const changed = replay([...pre, unshare]);
  assert.equal(changed.readVersion(reviewer, versionOne), undefined);
  assert.equal(changed.readArtifact(observer, artifact), undefined);
  assert.deepEqual(changed.readArtifact(author, artifact).approvals.map(a => a.accountId), [secondReviewer]);
  assert.deepEqual(changed.auditArtifact(author, artifact).slice(-2).map(a => [a.action, a.reason]),
    [['approval-invalidated', 'sharing'], ['sharing-changed', undefined]]);
  const back = replay([...pre, unshare, { ...unshare, reviewers: [reviewer.accountId, secondReviewer] }]);
  assert.equal(back.canApprove(reviewer, versionOne), true);
  assert.deepEqual(back.readArtifact(reviewer, artifact).approvals.map(a => a.accountId), [secondReviewer]);
});

test('replay/dedupe is deterministic and fails closed on tampering, gaps or other tenant streams', () => {
  const baseline = stamp([...start, approve, edit]);
  const duplicate = { ...baseline[5], reviewers: [...baseline[5].reviewers].reverse() };
  const withDuplicates = [...baseline.slice(0, 6), duplicate, ...baseline.slice(6), baseline[7]];
  const dry = replayTeamReview(scope, baseline);
  const retried = replayTeamReview(scope, JSON.parse(JSON.stringify(withDuplicates)));
  assert.equal(retried.sequence, dry.sequence);
  assert.deepEqual(retried.auditArtifact(author, artifact), dry.auditArtifact(author, artifact));
  assert.deepEqual(retried.readArtifact(author, artifact), dry.readArtifact(author, artifact));
  assert.throws(() => { retried.readArtifact(author, artifact).versionId = 'tampered'; }, TypeError);
  assert.throws(() => { retried.auditArtifact(author, artifact)[0].accountId = 'tampered'; }, TypeError);
  assert.throws(() => replayTeamReview(scope, [...baseline, { ...baseline[0], role: 'observer' }]), /Conflicting duplicate/);
  assert.throws(() => replayTeamReview(scope, [...baseline, { ...baseline[0], ...teamB }]), /Cross-scope/);
  assert.throws(() => replayTeamReview(scope, baseline.filter(e => e.sequence !== 2)), /missing sequence/);
  assert.throws(() => replayTeamReview(scope, [...baseline, { ...baseline[0], eventId: 'other-id' }]), /Out-of-order/);
});
