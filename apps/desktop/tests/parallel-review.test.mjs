import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewParallelRuns, previewReservations } from '../src/parallel-review/index.ts';

const base = Object.freeze({
  projectId:'p:1', repositoryId:'repo-1', branch:'refs/heads/main', revision:'rev-1', snapshotId:'snapshot-1',
});
const run = (id, changes, source = base) => ({id, base:source, changes});
const edit = (path, ...hunks) => ({path, kind:'edit', baseLines:100, hunks});
const h = (start, removed, added = 1) => ({start, removed, added});

test('same path remains manual even when hunks are disjoint; different paths do not conflict', () => {
  const input = Object.freeze([
    run('a',[edit('app/file.ts',h(10,2)),edit('other.ts',h(3,1))]),
    run('b',[edit('app/file.ts',h(12,2)),edit('third.ts',h(3,1))]),
  ]);
  const result = reviewParallelRuns(base,input);
  assert.equal(result.canAutoApply,false);
  assert.deepEqual(result.conflicts,[{
    reason:'shared-path', path:'app/file.ts', pathKeys:['app/file.ts'], runs:['a','b'], resolution:'manual-only',
  }]);
  assert.deepEqual(result.runs.map(r => [r.runId,r.changes.map(c => c.path)]),[
    ['a',['app/file.ts','other.ts']],['b',['app/file.ts','third.ts']],
  ]);
  assert.equal(reviewParallelRuns(base,[input[0]]).conflicts.length,0);
});

test('cross-run replace and insertion conflicts are found in base coordinates', () => {
  for (const pair of [[h(10,3),h(12,2)],[h(10,0),h(10,0)],[h(10,3),h(13,0)],[h(10,0),h(10,3)]]) {
    assert.equal(reviewParallelRuns(base,[run('a',[edit('f.ts', pair[0])]),run('b',[edit('f.ts', pair[1])])])
      .conflicts[0].reason,'hunk-overlap');
  }
  const result = reviewParallelRuns(base,[run('a',[edit('f.ts',h(2,3),h(10,2))]),run('b',[{path:'f.ts',kind:'delete'}])]);
  assert.equal(result.conflicts[0].reason,'whole-file');
});

test('all identified file aliases and file/directory collisions require manual review', () => {
  const result = reviewParallelRuns(base, [
    run('a',[edit('Src/CAFÉ.ts',h(4,1)),{path:'dir/Item',kind:'add'}]),
    run('b',[edit('src/cafe\u0301.ts',h(60,1)),{path:'dir/item/child.ts',kind:'add'}]),
  ]);
  assert.deepEqual(result.conflicts.map(c => [c.reason,c.pathKeys,c.runs]),[
    ['file-directory',['dir/item','dir/item/child.ts'],['a','b']],
    ['path-alias',['src/café.ts'],['a','b']],
  ]);
});

test('divergent revisions, branches, snapshots, repositories or projects are excluded without reading changes', () => {
  for (const key of Object.keys(base)) {
    const other = run('b',null,{...base,[key]:'another'});
    const result = reviewParallelRuns(base,[run('a',[edit('f.ts',h(0,1))]),other]);
    assert.deepEqual(result.excluded,[{runId:'b',reason:'different-base'}]);
    assert.deepEqual(result.runs.map(r=>r.runId),['a']);
    assert.deepEqual(result.conflicts,[]);
  }
});

test('path traversal, aliases within one run and malformed hunks fail closed', () => {
  for (const path of ['../file','/root/file','C:/root/file','src\\file','src//file','src/.git/file','src/con.txt','src/file\u202e.ts']) {
    assert.throws(()=>reviewParallelRuns(base,[run('a',[edit(path,h(0,1))])]),/portable path/);
  }
  assert.throws(()=>reviewParallelRuns(base,[run('a',[edit('Src/f.ts',h(0,1)),edit('src/F.ts',h(5,1))])]),/aliased/);
  assert.throws(()=>reviewParallelRuns(base,[run('a',[{path:'dir',kind:'delete'},{path:'dir/child',kind:'add'}])]),/file and directory/);
  for (const hunks of [[h(-1,2)],[h(2,0,0)],[h(100,1)],[h(0,2),h(1,1)],[h(0,0),h(0,1)]]) {
    assert.throws(()=>reviewParallelRuns(base,[run('a',[edit('f.ts',...hunks)])]),/hunk/);
  }
  assert.throws(()=>reviewParallelRuns(base,[run('a',[]),run('a',[])]),/Duplicate run/);
});

test('no content or unrelated metadata returned; conflicting base size is explicitly unresolved', () => {
  const dirty = {...edit('good.ts',h(0,2)), text:'do not include', extra:{source:'secret'}};
  const inputs = [{...run('a',[dirty]), runPrompt:'do not include'},run('b',[{...edit('good.ts',h(0,1)),baseLines:99}])];
  const result = reviewParallelRuns({...base,auth:'do not include'},inputs);
  assert.equal(result.conflicts[0].reason,'inconsistent-base');
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('do not include'),false);
  assert.equal(serialized.includes('secret'),false);
  assert.equal(JSON.stringify(reviewParallelRuns(base,inputs)),serialized);
});

test('500 fixture runs stay isolated and bounded; no claim this is a concurrency test', () => {
  const inputs = Array.from({length:500},(_,i) => run('run-'+i,[edit('one.ts',h(1,1))]));
  const result = reviewParallelRuns(base,inputs);
  assert.equal(result.runs.length,500);
  assert.equal(result.conflicts.length,1);
  assert.equal(result.conflicts[0].runs.length,500);
  assert.throws(()=>reviewParallelRuns(base,[...inputs,run('extra',[])]),/Too many runs/);
  assert.throws(()=>reviewParallelRuns(base,[run('a',Array.from({length:129},(_,i)=>edit(i+'.ts',h(1,1))))]),/Too many files/);
});

const reserve = (runId,slots,units,projectId=base.projectId) => ({runId,slots,units,projectId});

test('shared run and budget caps are deterministic and retries do not spend a second time', () => {
  const limit = Object.freeze({projectId:base.projectId, slots:3, units:10});
  const used = Object.freeze([reserve('existing',1,3)]);
  const requests = Object.freeze([
    reserve('one',1,5),reserve('one',1,5),reserve('one',1,4),reserve('two',1,4),reserve('two',1,1),
    reserve('three',2,1),reserve('zero-cost',1,0),reserve('other-project',1,0,'other'),
  ]);
  const result = previewReservations(limit,used,requests);
  assert.deepEqual(result.decisions.map(d=>d.state),
    ['would-reserve','already-reserved','mismatched-replay','budget-limit','mismatched-replay','slot-limit','would-reserve','wrong-project']);
  assert.deepEqual(result.remaining,{slots:0,units:2});
  assert.equal(result.executionAuthorized,false);
  assert.deepEqual(previewReservations(limit,used,requests),result);
});

test('reservations reject malformed snapshots, deny unsafe huge arithmetic and report over-limit usage', () => {
  const limit = {projectId:base.projectId,slots:3,units:4};
  for (const records of [[reserve('a',1,-1)],[reserve('a',0,0)],[reserve('a',1,0,'other')],[reserve('a',1,0),reserve('a',1,0)],
    [reserve('a',1,Number.MAX_SAFE_INTEGER),reserve('b',1,1)]]) {
    assert.throws(()=>previewReservations(limit,records,[]),RangeError);
  }
  const result = previewReservations(limit,[reserve('existing',2,5)],[reserve('new',1,0)]);
  assert.equal(result.snapshotOverLimit,true);
  assert.equal(result.decisions[0].state,'budget-limit');
  assert.deepEqual(result.remaining,{slots:1, units:0});
});
