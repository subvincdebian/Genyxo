import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createPatchReview } from '../src/patch-review/index.ts';

const version = { repositoryId: 'repo', branch: 'main', revision: 'head-a', snapshotId: 'working-v1' };
const text = (path, value) => ({ path, kind: 'text', text: value });
const fixture = (before, after, path = 'src/orders.ts') => {
  const snapshot = { version: { ...version }, files: [text(path, before)] };
  const proposal = { base: { ...version }, files: [{ path, before, after }] };
  return { snapshot, proposal, review: createPatchReview(snapshot, proposal) };
};

// Test-only oracle for one file in unified format. Never runs Git or writes a file.
function verifyAndRebuild(source, unified) {
  const old = source.match(/[^\n]*\n|[^\n]+$/gu) ?? [];
  let cursor = 0;
  const rebuilt = [];
  const chunks = unified.split(/(?<=\n)(?=@@ )/u);
  for (const chunk of chunks.slice(1)) {
    const [header, ...body] = chunk.match(/[^\n]*\n|[^\n]+$/gu);
    const [, start, count, newStart, newCount] = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@\n$/u.exec(header).map(Number);
    const offset = start - Number(count > 0);
    assert.ok(offset >= cursor);
    rebuilt.push(...old.slice(cursor, offset));
    cursor = offset;
    assert.equal(rebuilt.length, newStart - Number(newCount > 0));
    let nOld = 0, nNew = 0;
    for (let i = 0; i < body.length; i++) {
      let value = body[i].slice(1);
      const mark = body[i][0];
      if (body[i + 1] === '\\ No newline at end of file\n') { value = value.slice(0, -1); i++; }
      assert.ok([' ', '+', '-'].includes(mark));
      if (mark !== '+') { assert.equal(value, old[cursor++]); nOld++; }
      if (mark !== '-') { rebuilt.push(value); nNew++; }
    }
    assert.deepEqual([nOld, nNew], [count, newCount]);
  }
  rebuilt.push(...old.slice(cursor));
  return rebuilt.join('');
}

test('linear review and selection preserve only chosen edits, with adjusted unified ranges', () => {
  const before = Array.from({ length: 20 }, (_, i) => 'line ' + (i + 1)).join('\n') + '\n';
  const after = before.replace('line 2\n', 'two\nextra\n').replace('line 19\n', 'nineteen\n');
  const { snapshot, review } = fixture(before, after);
  assert.equal(review.testsRun, false);
  const [{ hunks: [one, two] }] = review.files;
  assert.equal(review.files[0].hunks.length, 2);
  assert.equal(two.newOffset, two.oldOffset + 1);
  assert.deepEqual(one.lines.filter(r => r.kind !== 'context').map(r => [r.kind, r.text, r.oldLine, r.newLine]),
    [['remove', 'line 2', 2, null], ['add', 'two', null, 2], ['add', 'extra', null, 3]]);
  const all = review.exportSelected(snapshot, [two, one]);
  assert.equal(all, review.exportSelected(snapshot, [one, two]));
  assert.equal(verifyAndRebuild(before, all), after);
  assert.match(all, /@@ -16,5 \+17,5 @@/u);
  const last = review.exportSelected(snapshot, [two]);
  assert.match(last, /@@ -16,5 \+16,5 @@/u);
  assert.doesNotMatch(last, /^\+extra$/mu);
  assert.equal(verifyAndRebuild(before, last), before.replace('line 19\n', 'nineteen\n'));
  assert.equal(review.exportSelected(snapshot, []), '');
});

test('captures dirty input and rejects stale versions or reused identity with changed text', () => {
  const { snapshot, proposal, review } = fixture('dirty editor-on-disk input\n', 'changed\n');
  const [hunk] = review.files[0].hunks;
  const current = structuredClone(snapshot);
  assert.ok(Object.isFrozen(review.version) && Object.isFrozen(review.files[0].hunks) && Object.isFrozen(hunk.lines[0]));
  assert.throws(() => { hunk.lines[0].text = 'inject'; }, TypeError);
  proposal.files[0].after = 'tampered';
  snapshot.files[0].text = 'later user edit';
  assert.match(review.exportSelected(current, [hunk]), /^\+changed$/mu);
  assert.throws(() => review.exportSelected(snapshot, [hunk]), /stale snapshot/iu);
  for (const k of Object.keys(version)) {
    const updated = { ...current, version: { ...version, [k]: 'something else' } };
    assert.throws(() => review.exportSelected(updated, [hunk]), /stale review/i);
  }
  assert.throws(() => createPatchReview(current, { ...proposal, base: { ...version, branch: 'next' } }), /stale proposal/i);
  assert.throws(() => createPatchReview(snapshot, proposal), /match the selected source/iu);
});

test('rejects duplicate selections, cross-review selections, aliases and overlapping file proposals', () => {
  const { snapshot, proposal, review } = fixture('a\n', 'b\n', 'Foo.ts');
  const [hunk] = review.files[0].hunks;
  assert.throws(() => review.exportSelected(snapshot, [hunk, hunk]), /selected hunks?/i);
  assert.throws(() => review.exportSelected(snapshot, [{ ...hunk }]), /not part of this immutable review/i);
  const another = createPatchReview(snapshot, proposal).files[0].hunks[0];
  assert.throws(() => review.exportSelected(snapshot, [another]), /not part of this immutable review/i);
  for (const path of ['Foo.ts', 'foo.ts', 'Ｆoo.ts'])
    assert.throws(() => createPatchReview(snapshot, { ...proposal, files: [...proposal.files, { ...proposal.files[0], path }] }), /overlapping proposals/i);
  assert.throws(() => createPatchReview({ ...snapshot, files: [...snapshot.files, text('Foo.ts/bar.ts', '')] }, proposal), /overlapping snapshot/i);
  assert.throws(() => createPatchReview({ ...snapshot, files: [...snapshot.files, text('foo.ts', '')] }, proposal), /aliased snapshot/i);
  assert.throws(() => createPatchReview(snapshot, { ...proposal, files: [{ ...proposal.files[0], path: 'foo.ts' }] }), /inexact/i);
});

test('refuses protected, non-portable, linked and binary paths and unresolved conflict content', () => {
  for (const path of ['../file', 'src/../../file', '/etc/file', 'C:/file', 'x:alternate', '\\\\server\\share',
    '.git/config', 'pkg/.GiT/hooks/pre-commit', 'pkg/．git/config', 'pkg/.git~1/config', '.gitmodules',
    '.env.local', '.ssh/id_ed25519', 'keys.pem', 'pkg/NUL.ts', 'pkg/con .ts', 'pkg/COM¹.txt',
    'pkg/file.', 'pkg/file ', 'pkg//file', 'file\nnext', 'file\u202Etxt', 'x\uFF0Fy'])
    assert.throws(() => fixture('a', 'b', path), /repository path/u, path);
  for (const kind of ['binary', 'symlink', 'unsupported']) {
    const snapshot = { version, files: [{ path: 'file', kind }] };
    assert.throws(() => createPatchReview(snapshot, { base: version, files: [{ path: 'file', before: '', after: 'x' }] }), /non-text or linked/);
  }
  assert.throws(() => fixture('a\0b', 'c'), /Binary\/control/);
  assert.throws(() => fixture('a', '<<<<<<< HEAD\r\na\r\n=======\r\nb\r\n>>>>>>> other\r\n'), /conflict markers/);
  assert.throws(() => fixture('<<<<<<<\na\n', 'b\n'), /conflict markers/);
});

test('exact CRLF, Unicode and missing-final-newline bytes are represented', () => {
  const before = '\uFEFFсчёт\r\n🙂\nfinal';
  const after = '\uFEFFсчёт\r\n🧪\nновое\r\nfinal!';
  const { snapshot, review } = fixture(before, after, 'пример файла.ts');
  const [hunk] = review.files[0].hunks;
  const patch = review.exportSelected(snapshot, [hunk]);
  assert.match(patch, /^diff --git "a\/\\320/u);
  assert.match(patch, /\+новое\r\n/u);
  assert.match(patch, /-final\n\\ No newline at end of file\n\+🧪/u);
  assert.ok(patch.endsWith('+final!\n\\ No newline at end of file\n'));
  assert.equal(verifyAndRebuild(before, patch), after);
  for (const [a, b, header] of [['', 'new', '@@ -0,0 +1,1 @@'], ['old', '', '@@ -1,1 +0,0 @@']]) {
    const result = fixture(a, b);
    const diff = result.review.exportSelected(result.snapshot, result.review.files[0].hunks);
    assert.ok(diff.includes(header));
    assert.equal(verifyAndRebuild(a, diff), b);
  }
});

test('review order and export are independent of snapshot, proposal and user selection order', () => {
  const opts = [text('a.txt', 'x\n'), text('z.txt', 'x\n')];
  const changes = opts.map(({ path }) => ({ path, before: 'x\n', after: path + '\n' }));
  function make(list, drafts) {
    const current = { version, files: list };
    const review = createPatchReview(current, { base: version, files: drafts });
    return review.exportSelected(current, review.files.flatMap(f => f.hunks).reverse());
  }
  const first = make(opts, changes);
  assert.ok(first.startsWith('diff --git a/a.txt b/a.txt\n'));
  assert.equal(first, make(opts.toReversed(), changes.toReversed()));
  const noChange = fixture('x\n', 'x\n');
  assert.deepEqual(noChange.review.files, []);
});

test('bounded algorithm accepts a local change in a large file and stops unbounded comparison', () => {
  const many = 'x\n'.repeat(30000);
  const { review, snapshot } = fixture(many + 'old\n', many + 'new\n');
  assert.match(review.exportSelected(snapshot, review.files[0].hunks), /@@ -29998,4 \+29998,4 @@/u);
  assert.throws(() => fixture('x\n'.repeat(1400), 'x!\n'.repeat(1400)), /review budget/);
  assert.throws(() => fixture('x\n'.repeat(50001), ''), /50,000 lines/);
  assert.throws(() => fixture('x'.repeat(4000001), ''), /bounded text content/);
});

test('the review modules do not acquire filesystem, Git or command runner capabilities', () => {
  for (const filename of ['index.ts', 'diff.ts', 'paths.ts']) {
    const source = readFileSync(new URL('../src/patch-review/' + filename, import.meta.url), 'utf8');
    for (const [, module] of source.matchAll(/(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/gu))
      assert.ok(['./diff.ts', './paths.ts'].includes(module));
    assert.doesNotMatch(source, /\b(?:invoke|fetch|require|execFile|spawn|Deno|Bun|window|process)\s*[.(]/u);
  }
});


test('small insertion and deletion combinations reconstruct exact proposed content', () => {
  const corpus = ['', 'x', 'x\n', 'x\nx\n', '\n\n', 'y\r\n', 'x\ny\n', 'x\ny\nx\n', 'y\nx\nx', 'y\nx\ny\n'];
  for (const before of corpus) for (const after of corpus) {
    const { snapshot, review } = fixture(before, after);
    const patch = review.exportSelected(snapshot, review.files.flatMap(f => f.hunks));
    assert.equal(verifyAndRebuild(before, patch), after);
  }
});
