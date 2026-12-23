/**
 * P10 candidate policy, not an updater. Run the authoritative checks in the
 * native owner. This module does not download, verify, install, or roll back a
 * package, and must not authorize an operation through a WebView request.
 */
export type Channel = 'preview' | 'beta' | 'stable';
export type Platform = 'windows-x64' | 'macos-arm64';
export type Candidate = Readonly<{
  url: string;
  channel: Channel;
  platform: Platform;
  version: string;
  digest: string;
}>;
type Installed = Readonly<{version: string; digest: string}>;
export type FeedPolicy = Readonly<{
  channel: Channel;
  platform: Platform;
  origins: readonly string[];
  versions: readonly string[];
}>;
export type RollbackDecision = Readonly<{
  source: 'explicit-local';
  current: Installed;
  target: Candidate;
  expiresAt: number;
}>;

/**
 * Trusted native readers, not values from a downloaded manifest, WebView,
 * mutable URL/file or user-supplied signature flag. A proof exists only after
 * the approved native provider checked the signed release metadata AND actual
 * artifact for this app, binding identity to digest. Past verification is a
 * distinct, durable native record. No IPC command may synthesize either.
 */
export interface EvidenceProvider {
  verifiedArtifact(candidate: Candidate): Candidate | null;
  previouslyVerified(candidate: Candidate): Candidate | null;
  pendingLocalRollback(): RollbackDecision | null;
}
type BlockReason = 'invalid-policy' | 'invalid-candidate' | 'wrong-channel' | 'wrong-platform'
  | 'unknown-origin' | 'version-not-allowed' | 'same-version' | 'downgrade'
  | 'unverified-artifact' | 'not-rollback' | 'no-verified-history' | 'no-local-approval';
type Blocked = Readonly<{allowed: false; reason: BlockReason}>;
type Eligible = Readonly<{allowed: true; candidate: Candidate}>;
export type Decision = Blocked | Eligible;
const blocked = (reason: BlockReason): Blocked => ({allowed: false, reason});
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const channel = (value: unknown): value is Channel => value === 'preview' || value === 'beta' || value === 'stable';
const platform = (value: unknown): value is Platform => value === 'windows-x64' || value === 'macos-arm64';
// Canonical SHA-256 hex supplied by the native verifier, not computed here.
const digest = (value: unknown): value is string =>
  typeof value === 'string' && value.length === 64 && /^[a-f0-9]{64}$/.test(value);
const epoch = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

// Conservative P10 format: canonical numeric triplets. Preview/stable channel
// is separate. Reject prerelease/build labels until the native policy supports
// their ordering and manifest semantics explicitly.
function version(value: unknown) {
  return typeof value === 'string' && value.trim() === value
    && /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/.test(value)
    ? value.split('.').map(Number) : null;
}

function originUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('https://')
    || /[\\?#\s]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.hostname.includes('*') ? url : null;
  } catch {
    return null;
  }
}
function readCandidate(value: unknown): Candidate | null {
  if (!object(value) || typeof value.url !== 'string' || !channel(value.channel) || !platform(value.platform)
    || typeof value.version !== 'string' || !version(value.version) || !digest(value.digest)) return null;
  const {url, channel: c, platform: p, version: v, digest: d} = value;
  return Object.freeze({url, channel: c, platform: p, version: v, digest: d});
}
function validPolicy(policy: FeedPolicy) {
  return !!policy && channel(policy.channel) && platform(policy.platform)
    && Array.isArray(policy.origins) && policy.origins.length > 0 && policy.origins.every(source => originUrl(source)?.origin === source)
    && Array.isArray(policy.versions) && policy.versions.length > 0 && policy.versions.every(source => version(source));
}
function same(p: Candidate, q: Candidate) {
  return p.url === q.url && p.channel === q.channel && p.platform === q.platform
    && p.version === q.version && p.digest === q.digest;
}
function sameCandidate(proof: unknown, candidate: Candidate) {
  const value = readCandidate(proof);
  return value !== null && same(value, candidate);
}

function identity(policy: FeedPolicy, installed: Installed, offered: unknown): Blocked | {candidate: Candidate; order: number} {
  const installedParts = version(installed?.version);
  if (!validPolicy(policy) || !installedParts || !digest(installed.digest)) return blocked('invalid-policy');
  const candidate = readCandidate(offered);
  if (!candidate) return blocked('invalid-candidate');
  if (candidate.channel !== policy.channel) return blocked('wrong-channel');
  if (candidate.platform !== policy.platform) return blocked('wrong-platform');
  const url = originUrl(candidate.url);
  if (!url || url.href !== candidate.url || url.pathname === '/' || !policy.origins.includes(url.origin)) return blocked('unknown-origin');
  if (!policy.versions.includes(candidate.version)) return blocked('version-not-allowed');
  const parts = version(candidate.version);
  if (!parts) return blocked('invalid-candidate');
  const order = (parts[0] - installedParts[0]) || (parts[1] - installedParts[1]) || (parts[2] - installedParts[2]);
  return {candidate, order};
}

/** Metadata-only preflight, not a reason to trust/download an arbitrary URL. */
export function inspectUpdate(policy: FeedPolicy, installed: Installed, offered: unknown): Decision {
  const r = identity(policy, installed, offered);
  if ('allowed' in r) return r;
  if (r.order < 0) return blocked('downgrade');
  if (r.order === 0) return blocked('same-version');
  return {allowed: true, candidate: r.candidate};
}

function artifactVerified(evidence: EvidenceProvider, candidate: Candidate): boolean {
  try {
    return sameCandidate(evidence.verifiedArtifact(candidate), candidate);
  } catch {
    return false;
  }
}

/** Final metadata/evidence check. The installer must still bind to verified bytes. */
export function assessUpdate(policy: FeedPolicy, installed: Installed, offered: unknown, evidence: EvidenceProvider): Decision {
  const decision = inspectUpdate(policy, installed, offered);
  return !decision.allowed || artifactVerified(evidence, decision.candidate) ? decision : blocked('unverified-artifact');
}

/**
 * Explicit local-only rollback eligibility, never a network-offer fallback.
 * Call near commit; the native owner must atomically consume the one-use
 * approval and re-bind to the unchanged verified package and installed state.
 * Migration, snapshot restore and installer transaction are separate gates.
 */
export function assessLocalRollback(policy: FeedPolicy, installed: Installed, requested: unknown,
  evidence: EvidenceProvider, now: number): Decision {
  const r = identity(policy, installed, requested);
  if ('allowed' in r) return r;
  if (r.order >= 0) return blocked('not-rollback');
  const candidate = r.candidate;
  try {
    if (!sameCandidate(evidence.previouslyVerified(candidate), candidate)) return blocked('no-verified-history');
  } catch {
    return blocked('no-verified-history');
  }
  try {
    const decision = evidence.pendingLocalRollback();
    if (!epoch(now) || !decision || decision.source !== 'explicit-local' || !epoch(decision.expiresAt)
      || decision.expiresAt <= now || decision.current.version !== installed.version
      || decision.current.digest !== installed.digest || !sameCandidate(decision.target, candidate)) {
      return blocked('no-local-approval');
    }
  } catch {
    return blocked('no-local-approval');
  }
  return artifactVerified(evidence, candidate) ? {allowed: true, candidate} : blocked('unverified-artifact');
}
