import assert from 'node:assert/strict';
import test from 'node:test';
import { assessLocalRollback, assessUpdate, inspectUpdate } from '../src/update-policy/index.ts';

// Reserved domain and made-up fixture digests; no real verifier, files or I/O.
const origin = 'https://updates.genyxo.invalid';
const mac = 'macos-arm64';
const digest = c => c.repeat(64);
const installed = {version:'1.9.0', digest:digest('a')};
const policy = {channel:'preview', platform:mac, origins:[origin], versions:['1.8.2','1.9.0','1.10.0','2.0.0']};
const candidate = {url:origin+'/genyxo/mac-arm64/1.10.0.tar.gz', channel:'preview', platform:mac, version:'1.10.0', digest:digest('b')};
const old = {...candidate, url:origin+'/genyxo/mac-arm64/1.8.2.tar.gz', version:'1.8.2', digest:digest('c')};
const approval = {source:'explicit-local', current:installed, target:old, expiresAt:1001};
const deny = reason => ({allowed:false, reason});
const unknown = () => null;
const proof = (overrides = {}) => ({verifiedArtifact:unknown, previouslyVerified:unknown, pendingLocalRollback:unknown, ...overrides});
const localProof = (overrides = {}) => proof({
  previouslyVerified:() => old, pendingLocalRollback:() => approval, verifiedArtifact:() => old, ...overrides,
});
const fail = () => {throw Error('fixture verification rejected');};

test('normal updates require exact channel, architecture, approved origin and explicitly listed newer version', () => {
  const ok = inspectUpdate(policy,installed,{...candidate, spare:'never retained'});
  assert.deepEqual(ok,{allowed:true,candidate});
  assert.ok(Object.isFrozen(ok.candidate));
  assert.deepEqual(inspectUpdate(policy,installed,{...candidate,channel:'beta'}),deny('wrong-channel'));
  assert.deepEqual(inspectUpdate(policy,installed,{...candidate,platform:'windows-x64'}),deny('wrong-platform'));
  assert.deepEqual(inspectUpdate(policy,installed,{...candidate,platform:'windows-arm64'}),deny('invalid-candidate'));
  assert.deepEqual(inspectUpdate(policy,installed,{...candidate,version:'1.11.0'}),deny('version-not-allowed'));
  assert.deepEqual(inspectUpdate(policy,installed,{...candidate,version:'1.9.0'}),deny('same-version'));
  assert.deepEqual(inspectUpdate(policy,installed,old),deny('downgrade'));
  assert.deepEqual(inspectUpdate(policy,installed,{...candidate,version:'2.0.0'}).allowed,true);
});

test('malformed versions, digests, and trust configuration fail closed', () => {
  for (const bad of ['1.10','01.10.0','v1.10.0','1.10.0-beta.1','1.10.0+meta','1.10.0\n','1e3.1.0','1000000000.1.0']) {
    assert.deepEqual(inspectUpdate(policy,installed,{...candidate,version:bad}),deny('invalid-candidate'));
  }
  for (const bad of [null, 'abc', digest('B'), digest('g'), digest('b') + '\n']) {
    assert.deepEqual(inspectUpdate(policy,installed,{...candidate,digest:bad}),deny('invalid-candidate'));
  }
  for (const bad of [{origins:[]},{versions:[]},{origins:['https://*.genyxo.invalid']},{origins:[origin+'/prefix']},
    {versions:['1.10.00']},{versions:null},{platform:'macos-x64'},{channel:'dev'}]) {
    assert.deepEqual(inspectUpdate({...policy,...bad},installed,candidate),deny('invalid-policy'));
  }
  assert.deepEqual(inspectUpdate(null,installed,candidate),deny('invalid-policy'));
  assert.deepEqual(inspectUpdate(policy,null,candidate),deny('invalid-policy'));
  assert.deepEqual(inspectUpdate(policy,{...installed,digest:'missing'},candidate),deny('invalid-policy'));
});

test('rejects ambiguous or non-allowlisted HTTPS artifacts, without consulting evidence', () => {
  for (const url of [
    'https://mirror.genyxo.invalid/file','https://updates.genyxo.invalid.example.invalid/file',
    'http://updates.genyxo.invalid/file','https://updates.genyxo.invalid:8443/file',
    'https://updates.genyxo.invalid@other.invalid/file','https://user@updates.genyxo.invalid/file',
    'https://updates.genyxo.invalid/file#extra','https://updates.genyxo.invalid/file?token=never',
    'https://updates.genyxo.invalid/a/../file', 'https://updates.genyxo.invalid./file',
    'https://updates.genyxo.invalid\\file',' https://updates.genyxo.invalid/file', origin + '/',
  ]) {
    let calls = 0;
    const decision = assessUpdate(policy, installed, {...candidate,url}, proof({verifiedArtifact:() => {calls++; return candidate;}}));
    assert.deepEqual(decision,deny('unknown-origin'));
    assert.equal(calls,0);
  }
});

test('trust provider must attest the exact artifact identity; offer cannot attest itself', () => {
  assert.deepEqual(assessUpdate(policy,installed,{...candidate,verified:true},proof()),deny('unverified-artifact'));
  for (const verifiedArtifact of [
    fail, () => true, () => ({...candidate,digest:digest('d')}), () => ({...candidate,version:'2.0.0'}),
    () => ({...candidate,url:origin+'/other'}), () => ({...candidate,platform:'windows-x64'}),
    () => ({...candidate,channel:'stable'}),
  ]) {
    assert.deepEqual(assessUpdate(policy,installed,candidate,proof({verifiedArtifact})),deny('unverified-artifact'));
  }
  const decision = assessUpdate(policy,installed,candidate,proof({verifiedArtifact:() => ({...candidate})}));
  assert.deepEqual(decision,{allowed:true,candidate});
});

test('even exact cached proof and local evidence never turn an offered downgrade into a normal update', () => {
  assert.deepEqual(assessUpdate(policy,installed,old,localProof()),deny('downgrade'));
  assert.deepEqual(assessLocalRollback(policy,installed,candidate,localProof(),1000),deny('not-rollback'));
  assert.deepEqual(assessLocalRollback(policy,installed,old,localProof(),1000),{allowed:true,candidate:old});
});

test('rollback binds previous verification, installed state, fresh local decision and freshly verified package', () => {
  const assess = (evidence, now = 1000) => assessLocalRollback(policy,installed,old,evidence,now);
  for (const previouslyVerified of [fail, unknown, () => ({...old,digest:digest('d')})]) {
    assert.deepEqual(assess(localProof({previouslyVerified})),deny('no-verified-history'));
  }
  for (const pendingLocalRollback of [fail, unknown, () => ({...approval,source:'network'}),
    () => ({...approval,expiresAt:999}), () => ({...approval,expiresAt:1000}),
    () => ({...approval,current:{...installed,version:'2.0.0'}}),
    () => ({...approval,current:{...installed,digest:digest('e')}}),
    () => ({...approval,target:{...old,digest:digest('d')}}),
  ]) {
    assert.deepEqual(assess(localProof({pendingLocalRollback})),deny('no-local-approval'));
  }
  assert.deepEqual(assess(localProof(),Number.NaN),deny('no-local-approval'));
  assert.deepEqual(assess(localProof({verifiedArtifact:unknown})),deny('unverified-artifact'));
  assert.deepEqual(assess(localProof({verifiedArtifact:() => candidate})),deny('unverified-artifact'));
  assert.deepEqual(assessLocalRollback({...policy,versions:[candidate.version]},installed,old,localProof(),1000),deny('version-not-allowed'));
});
