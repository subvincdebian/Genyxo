/**
 * P14 offline intent classifier. This is not authentication, pairing, a
 * command dispatcher, a response DTO or a network protocol. Context and
 * cursor come from the trusted local session owner, never from the request
 * body, a page, or the WebView. There is no effect even for an allowed result.
 */
export type Mode = 'off' | 'status-only' | 'status-and-stop';
export type Intent = 'status' | 'stop';
type Session = Readonly<{profileId: string; sessionId: string; runId: string}>;
type Peer = Readonly<{profileId: string; deviceId: string; sessionId: string; connectionId: string}>;
type Scope = Readonly<Session & Peer & {grantId: string}>;
export type Grant = Readonly<{
  scope: Scope;
  approval: 'explicit-local';
  allowStop: boolean;
  issuedAt: number;
  expiresAt: number;
  revoked: boolean;
}>;
export type Cursor = Readonly<{ scope: Scope; lastAcceptedSeq: number }>;
export type LocalContext = Readonly<{
  mode: Mode;
  now: number;
  session: Session | null;
  authenticatedPeer: Peer | null;
  currentGrant: Grant | null;
  cursor: Cursor | null;
}>;

// Offline proposal. Disabled by default; no usable session, grant or cursor.
export const REMOTE_INTENT_DEFAULT: LocalContext = Object.freeze({
  mode: 'off', now: 0, session: null, authenticatedPeer: null, currentGrant: null, cursor: null,
});
export const PROPOSED_MAX_GRANT_MS = 10 * 60 * 1000;
type Rejection = 'disabled' | 'unknown-mode' | 'invalid-intent' | 'no-peer' | 'no-grant'
  | 'scope-mismatch' | 'not-approved' | 'revoked' | 'expired' | 'action-denied'
  | 'no-cursor' | 'replay' | 'out-of-order';
export type Decision =
  | Readonly<{allowed: false; reason: Rejection}>
  | Readonly<{allowed: true; operation: Intent; nextCursor: Cursor}>;
const denied = (reason: Rejection): Decision => ({allowed: false, reason});
const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const opaque = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/u.test(v) && v.trim() === v;
const safeNumber = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

type Request = Readonly<{operation: Intent; grantId: string; runId: string; connectionId: string; seq: number}>;
const requestKeys = ['operation','grantId','runId','connectionId','seq'] as const;
function request(value: unknown): Request | null {
  // Strict wire projection: no payload, free text, type extension, arbitrary
  // operation parameters, URLs, or other target selectors in this proposal.
  if (!obj(value) || Reflect.ownKeys(value).length !== requestKeys.length
    || !requestKeys.every(key => Object.hasOwn(value,key))) return null;
  const {operation,grantId,runId,connectionId,seq} = value;
  if ((operation !== 'status' && operation !== 'stop') || !opaque(grantId)
    || !opaque(runId) || !opaque(connectionId) || !safeNumber(seq) || seq === 0) return null;
  return {operation,grantId,runId,connectionId,seq};
}

function matches(scope: Scope, session: Session, peer: Peer, r: Request) {
  return opaque(scope.profileId) && opaque(scope.deviceId) && opaque(scope.sessionId)
    && scope.profileId === session.profileId && scope.profileId === peer.profileId
    && scope.sessionId === session.sessionId && scope.sessionId === peer.sessionId
    && scope.deviceId === peer.deviceId && scope.runId === session.runId && scope.runId === r.runId
    && scope.connectionId === peer.connectionId && scope.connectionId === r.connectionId
    && scope.grantId === r.grantId;
}

function equals(a: Scope, b: Scope) {
  return a.profileId === b.profileId && a.deviceId === b.deviceId && a.sessionId === b.sessionId
    && a.runId === b.runId && a.connectionId === b.connectionId && a.grantId === b.grantId;
}

/**
 * Pure one-step proposal. The native owner must atomically recheck the active
 * grant and CAS/spend the sequence against the durable cursor before any
 * authorized effect. Lost responses must not cause a second stop. Disconnect
 * invalidates this connection binding; a new connection cannot reuse a grant.
 */
export function assessRemoteIntent(context: LocalContext, raw: unknown): Decision {
  if (!context || context.mode === 'off') return denied('disabled');
  if (context.mode !== 'status-only' && context.mode !== 'status-and-stop') return denied('unknown-mode');
  const r = request(raw);
  if (!r) return denied('invalid-intent');
  const {session, authenticatedPeer, currentGrant, cursor, now} = context;
  if (!session || !authenticatedPeer) return denied('no-peer');
  if (!currentGrant || !currentGrant.scope) return denied('no-grant');
  const {scope,approval,allowStop,issuedAt,expiresAt,revoked} = currentGrant;
  if (!matches(scope,session,authenticatedPeer,r)) return denied('scope-mismatch');
  if (approval !== 'explicit-local' || typeof allowStop !== 'boolean') return denied('not-approved');
  if (revoked !== false) return denied('revoked');
  if (!safeNumber(now) || !safeNumber(issuedAt) || !safeNumber(expiresAt)
    || now < issuedAt || now >= expiresAt || expiresAt - issuedAt > PROPOSED_MAX_GRANT_MS) return denied('expired');
  if (r.operation === 'stop' && (context.mode !== 'status-and-stop' || !allowStop)) return denied('action-denied');
  if (!cursor || !cursor.scope || !equals(scope,cursor.scope) || !safeNumber(cursor.lastAcceptedSeq)) return denied('no-cursor');
  if (r.seq <= cursor.lastAcceptedSeq) return denied('replay');
  if (r.seq !== cursor.lastAcceptedSeq + 1) return denied('out-of-order');
  const {profileId,deviceId,sessionId,runId,connectionId,grantId} = scope;
  return {allowed:true, operation:r.operation,
    nextCursor:{scope:{profileId,deviceId,sessionId,runId,connectionId,grantId},lastAcceptedSeq:r.seq}};
}
