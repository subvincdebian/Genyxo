export interface RecoveryScope {
  readonly workspaceId: string;
  readonly runId: string;
  readonly agentId: string;
  readonly operationId: string;
}

/** Opaque native file observation. Equal bytes alone never imply equal snapshot identities. */
export interface FileVersion {
  readonly snapshotId: string;
  readonly fingerprint: string;
}
export interface FileChange {
  readonly fileId: string;
  readonly before: FileVersion;
  readonly after: FileVersion;
  readonly backupId: string;
  readonly stagedId: string;
}
export interface ArtifactProof {
  readonly artifactId: string;
  readonly sourceVersion: FileVersion;
}
export interface ReplaceConsent extends RecoveryScope {
  readonly choice: 'replace-original';
  readonly fileId: string;
  readonly before: FileVersion;
  readonly after: FileVersion;
}
export type TargetObservation =
  | { readonly state: 'present'; readonly version: FileVersion; readonly replaceSafety: 'verified' | 'unverified' | 'locked' }
  | { readonly state: 'missing' | 'unreadable' };
export interface FileObservation extends RecoveryScope {
  readonly fileId: string;
  readonly target: TargetObservation;
  readonly backup?: ArtifactProof;
  readonly staged?: ArtifactProof;
}
export type FailureReason = 'cancelled' | 'locked' | 'no-space' | 'unknown';
export type FilePhase = 'planned' | 'prepared' | 'writing' | 'write-failed' | 'applied' | 'restoring' | 'restore-failed' | 'restored';
export type RecoveryEvent = RecoveryScope & { readonly fileId: string; readonly sequence: number } & (
  | { readonly kind: 'prepared'; readonly backup: ArtifactProof; readonly staged: ArtifactProof }
  | { readonly kind: 'write-started'; readonly consent: ReplaceConsent; readonly observed: FileVersion; readonly backup: ArtifactProof; readonly staged: ArtifactProof }
  | { readonly kind: 'write-confirmed'; readonly observed: FileVersion }
  | { readonly kind: 'restore-started'; readonly observed: FileVersion; readonly backup: ArtifactProof }
  | { readonly kind: 'restore-confirmed'; readonly observed: FileVersion }
  | { readonly kind: 'write-failed' | 'restore-failed'; readonly reason: FailureReason }
);
export type CopyReason = 'copy-default' | 'not-prepared' | 'write-state' | 'missing-source' | 'unsafe-target' |
  'stale-target' | 'uncertain-write' | 'uncertain-restore';
export type FilePlan =
  | { readonly kind: 'copy-only'; readonly fileId: string; readonly source: ArtifactProof;
      readonly reason: CopyReason; readonly mustCreateNewDestination: true }
  | { readonly kind: 'blocked'; readonly fileId: string; readonly reason: CopyReason }
  | { readonly kind: 'replace-original' | 'restore-original'; readonly fileId: string; readonly source: ArtifactProof;
      readonly expectedCurrent: FileVersion; readonly mustAtomicallyCheckVersion: true }
  | { readonly kind: 'unchanged'; readonly fileId: string; readonly reason: 'not-written' | 'already-restored' };
export interface FileJournalState {
  readonly fileId: string;
  readonly phase: FilePhase;
  readonly failure?: FailureReason;
}
export interface RecoveryJournal {
  readonly scope: RecoveryScope;
  readonly sequence: number;
  readonly files: readonly FileJournalState[];
  readonly planWrite: (observation: FileObservation, consent?: ReplaceConsent) => FilePlan;
  readonly planUndo: (observationsForSelectedFiles: readonly FileObservation[]) => readonly FilePlan[];
}

const scopeKeys = ['workspaceId', 'runId', 'agentId', 'operationId'] as const;
export function token(s: string): string {
  if (typeof s !== 'string' || !s || s.length > 256 || s.trim() !== s || /[\p{Cc}\p{Cf}\p{Surrogate}]/u.test(s))
    throw new Error('Invalid recovery identifier');
  return s;
}
export function namespace(scope: RecoveryScope): RecoveryScope {
  const { workspaceId, runId, agentId, operationId } = scope;
  return Object.freeze({ workspaceId: token(workspaceId), runId: token(runId), agentId: token(agentId), operationId: token(operationId) });
}
export function sameScope(a: RecoveryScope, b: RecoveryScope): boolean {
  return scopeKeys.every(k => a[k] === b[k]);
}
export function version(v: FileVersion): FileVersion {
  return Object.freeze({ snapshotId: token(v.snapshotId), fingerprint: token(v.fingerprint) });
}
export function sameVersion(a: FileVersion, b: FileVersion): boolean {
  return a.snapshotId === b.snapshotId && a.fingerprint === b.fingerprint;
}
export function proof(artifactId: string, sourceVersion: FileVersion): ArtifactProof {
  return Object.freeze({ artifactId, sourceVersion });
}
export function attests(value: ArtifactProof | undefined, artifactId: string, expected: FileVersion): boolean {
  return !!value && value.artifactId === artifactId && sameVersion(value.sourceVersion, expected);
}
