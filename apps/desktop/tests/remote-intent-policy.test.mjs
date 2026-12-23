import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessRemoteIntent, PROPOSED_MAX_GRANT_MS, REMOTE_INTENT_DEFAULT,
} from '../src/remote-intent-policy/index.ts';

const session = Object.freeze({profileId:'profile',sessionId:'session',runId:'run'});
const peer = Object.freeze({profileId:'profile',sessionId:'session',deviceId:'handset',connectionId:'connection'});
const scope = Object.freeze({...session,...peer,grantId:'grant'});
const grant = Object.freeze({scope,approval:'explicit-local',allowStop:true,issuedAt:100,expiresAt:1000,revoked:false});
const cursor = Object.freeze({scope,lastAcceptedSeq:0});
const context = Object.freeze({mode:'status-and-stop',now:101,session,authenticatedPeer:peer,currentGrant:grant,cursor});
const request = Object.freeze({operation:'status',grantId:'grant',runId:'run',connectionId:'connection',seq:1});
const deny = reason => ({allowed:false, reason});
const stop = {...request,operation:'stop'};

test('feature defaults off; unknown modes or absent authenticated context never approve', () => {
  assert.deepEqual(assessRemoteIntent(REMOTE_INTENT_DEFAULT,request),deny('disabled'));
  assert.deepEqual(assessRemoteIntent(null,request),deny('disabled'));
  for (const mode of ['on','auto','remote',true,undefined]) {
    assert.deepEqual(assessRemoteIntent({...context,mode},request),deny('unknown-mode'));
  }
  assert.deepEqual(assessRemoteIntent({...context,authenticatedPeer:null},request),deny('no-peer'));
  assert.deepEqual(assessRemoteIntent({...context,session:null},request),deny('no-peer'));
  assert.deepEqual(assessRemoteIntent({...context,currentGrant:null},request),deny('no-grant'));
});

test('intent allowlist has no payload, extension or alternate operation', () => {
  for (const operation of ['resume','run','open','read','send','Status',null]) {
    assert.deepEqual(assessRemoteIntent(context,{...request,operation}),deny('invalid-intent'));
  }
  for (const raw of [null, [], {...request,payload:null}, {...request,[Symbol('extra')]:true}, {...request,target:'other'},
    {...request,seq:0},{...request,seq:1.5},{...request,seq:'1'},
    {...request,seq:Number.MAX_SAFE_INTEGER+1},{...request,runId:'run\n'},
    {...request,grantId:'a'.repeat(65)},{...request,connectionId:'/'},
    Object.create(request)]) {
    assert.deepEqual(assessRemoteIntent(context,raw),deny('invalid-intent'));
  }
  const r = assessRemoteIntent(context,request);
  assert.deepEqual(r,{allowed:true,operation:'status',nextCursor:{scope,lastAcceptedSeq:1}});
});

test('grant, active session, authenticated peer and request must agree on the exact scope', () => {
  for (const key of Object.keys(session)) {
    assert.deepEqual(assessRemoteIntent({...context,session:{...session,[key]:'other'}},request),deny('scope-mismatch'));
  }
  for (const key of Object.keys(peer)) {
    assert.deepEqual(assessRemoteIntent({...context,authenticatedPeer:{...peer,[key]:'other'}},request),deny('scope-mismatch'));
  }
  for (const key of ['grantId','runId','connectionId']) {
    assert.deepEqual(assessRemoteIntent(context,{...request,[key]:'other'}),deny('scope-mismatch'));
  }
  assert.deepEqual(assessRemoteIntent(context,{...request,profileId:'profile'}),deny('invalid-intent'));
});

test('local approval must enable stop explicitly in the active mode and grant', () => {
  for (const approval of ['from-page','remote',undefined,true]) {
    assert.deepEqual(assessRemoteIntent({...context,currentGrant:{...grant,approval}},request),deny('not-approved'));
  }
  assert.deepEqual(assessRemoteIntent({...context,currentGrant:{...grant,allowStop:undefined}},request),deny('not-approved'));
  const readonly = {...context,mode:'status-only'};
  assert.equal(assessRemoteIntent(readonly,request).allowed,true);
  assert.deepEqual(assessRemoteIntent(readonly,stop),deny('action-denied'));
  assert.deepEqual(assessRemoteIntent({...context,currentGrant:{...grant,allowStop:false}},stop),deny('action-denied'));
  assert.equal(assessRemoteIntent(context,stop).operation,'stop');
});

test('expiry and revocation block both operations including requests already queued', () => {
  for (const r of [request,stop]) {
    assert.deepEqual(assessRemoteIntent({...context,now:grant.issuedAt-1},r),deny('expired'));
    assert.deepEqual(assessRemoteIntent({...context,now:grant.expiresAt},r),deny('expired'));
    assert.deepEqual(assessRemoteIntent({...context,now:NaN},r),deny('expired'));
    assert.deepEqual(assessRemoteIntent({...context,currentGrant:{...grant,expiresAt:Infinity}},r),deny('expired'));
    const overCap = {...grant,expiresAt:grant.issuedAt+PROPOSED_MAX_GRANT_MS+1};
    assert.deepEqual(assessRemoteIntent({...context,currentGrant:overCap},r),deny('expired'));
    assert.deepEqual(assessRemoteIntent({...context,currentGrant:{...grant,revoked:true}},r),deny('revoked'));
    assert.deepEqual(assessRemoteIntent({...context,currentGrant:{...grant,revoked:undefined}},r),deny('revoked'));
  }
  assert.equal(assessRemoteIntent({...context,now:grant.expiresAt-1},request).allowed,true);
});

test('ordered replay protection needs the durable exact cursor and never resets from a request', () => {
  assert.deepEqual(assessRemoteIntent({...context,cursor:null},request),deny('no-cursor'));
  assert.deepEqual(assessRemoteIntent({...context,cursor:{scope,lastAcceptedSeq:NaN}},request),deny('no-cursor'));
  for (const field of Object.keys(scope)) {
    assert.deepEqual(assessRemoteIntent({...context,cursor:{scope:{...scope,[field]:'other'},lastAcceptedSeq:0}},request),deny('no-cursor'));
  }
  assert.deepEqual(assessRemoteIntent(context,{...request,seq:2}),deny('out-of-order'));
  const first = assessRemoteIntent(context,request);
  const after = {...context,cursor:first.nextCursor};
  assert.deepEqual(assessRemoteIntent(after,request),deny('replay'));
  assert.deepEqual(assessRemoteIntent(after,stop),deny('replay'));
  const second = assessRemoteIntent(after,{...stop,seq:2});
  assert.equal(second.allowed,true);
  assert.equal(second.nextCursor.lastAcceptedSeq,2);
  assert.equal(first.nextCursor.lastAcceptedSeq,1);
  assert.equal(context.cursor.lastAcceptedSeq,0);
  assert.notEqual(first.nextCursor.scope,scope);
});

test('a new connection cannot submit a saved intent or reuse the old grant and cursor', () => {
  const reconnected = {...context,authenticatedPeer:{...peer,connectionId:'reconnected'}};
  assert.deepEqual(assessRemoteIntent(reconnected,stop),deny('scope-mismatch'));
  assert.deepEqual(assessRemoteIntent(reconnected,{...stop,connectionId:'reconnected'}),deny('scope-mismatch'));
  const newScope = {...scope,connectionId:'reconnected',grantId:'new-grant'};
  const renewed = {...reconnected,currentGrant:{...grant,scope:newScope}};
  const next = {...request,connectionId:'reconnected',grantId:'new-grant'};
  assert.deepEqual(assessRemoteIntent(renewed,next),deny('no-cursor'));
  assert.equal(assessRemoteIntent({...renewed,cursor:{scope:newScope,lastAcceptedSeq:0}},next).allowed,true);
  assert.deepEqual(assessRemoteIntent({...renewed,cursor:{scope:newScope,lastAcceptedSeq:0}},request),deny('scope-mismatch'));
});
