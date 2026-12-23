import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, navigate, isAction } from '../src/history.ts';
import { readVersion } from '../src/contract.ts';

test('history is local, immutable, bounded and truncates the forward branch', () => {
  const settings = navigate(initial, 'desktop');
  const back = navigate(settings, 'back');
  assert.deepEqual(navigate(back, 'forward'), settings);
  assert.deepEqual(navigate(back, 'desktop'), settings);
  assert.equal(navigate(initial, 'back'), initial);
  assert.equal(navigate(settings, 'desktop'), settings);
  let h = initial;
  for (let i = 0; i < 160; i++) h = navigate(h, i % 2 ? 'home' : 'desktop');
  assert.equal(h.pages.length, 100);
  assert.equal(h.index, 99);
});
test('only known navigation and version DTO values pass the bridge', () => {
  assert.equal(isAction('execute'), false);
  assert.equal(isAction('forward'), true);
  const version = { version:'0.1.0', channel:'preview', platform:'windows', storage:'ready' };
  assert.deepEqual(readVersion({ ...version, unrelated: true }), version);
  for (const raw of [null, {}, { ...version, version:'unknown' }, { ...version, channel:'untrusted' }, { ...version, storage:'unknown' }])
    assert.throws(() => readVersion(raw));
});
