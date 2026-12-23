import { attests, namespace, proof, sameScope, sameVersion, token, version } from './contracts.ts';
import type {
  ArtifactProof, CopyReason, FailureReason, FileChange, FileObservation, FilePhase, FilePlan, FileVersion,
  RecoveryEvent, RecoveryJournal, RecoveryScope, ReplaceConsent,
} from './contracts.ts';
export type * from './contracts.ts';

interface RecordState {
  readonly change: FileChange;
  phase: FilePhase;
  failure?: FailureReason;
  restored?: FileVersion;
}

const failures = new Set<FailureReason>(['cancelled', 'locked', 'no-space', 'unknown']);

function authorized(consent: ReplaceConsent, scope: RecoveryScope, spec: FileChange): boolean {
  return consent.choice === 'replace-original' && sameScope(consent, scope) && consent.fileId === spec.fileId &&
    sameVersion(consent.before, spec.before) && sameVersion(consent.after, spec.after);
}

function unchanged(fileId: string, reason: 'not-written' | 'already-restored'): FilePlan {
  return Object.freeze({ kind: 'unchanged', fileId, reason });
}

function swap(fileId: string, kind: 'replace-original' | 'restore-original', source: ArtifactProof,
              expectedCurrent: FileVersion): FilePlan {
  return Object.freeze({ kind, fileId, source, expectedCurrent, mustAtomicallyCheckVersion: true });
}

function copy(fileId: string, source: ArtifactProof | undefined, reason: CopyReason): FilePlan {
  if (!source) return Object.freeze({ kind: 'blocked', fileId, reason: reason === 'copy-default' ? 'missing-source' : reason });
  return Object.freeze({ kind: 'copy-only', fileId, source, reason, mustCreateNewDestination: true });
}

/**
 * Computes non-executable plans from native-verified observations and a durable per-file journal.
 * Path identity, permissions, no-alias/create-new destinations, CAS, fsync, backup integrity,
 * FS support and locking must be checked by the native layer again at execution.
 * No actual reads, writes, hashing, symlink resolution, state repair or slot management here.
 */
export function replayRecoveryJournal(inputScope: RecoveryScope, changes: readonly FileChange[],
                                      events: readonly RecoveryEvent[]): RecoveryJournal {
  const scope = namespace(inputScope);
  if (changes.length > 128 || events.length > 1024) throw new Error('Recovery journal limit exceeded');
  const files = new Map<string, RecordState>();
  const artifacts = new Set<string>();
  for (const c of changes) {
    const fileId = token(c.fileId), backupId = token(c.backupId), stagedId = token(c.stagedId);
    const before = version(c.before), after = version(c.after);
    if (before.snapshotId === after.snapshotId || before.fingerprint === after.fingerprint)
      throw new Error('Expected distinct original and changed snapshots');
    if (files.has(fileId) || backupId === stagedId || artifacts.has(backupId) || artifacts.has(stagedId))
      throw new Error('Overlapping file or backup/staging identity');
    artifacts.add(backupId); artifacts.add(stagedId);
    files.set(fileId, { change: Object.freeze({ fileId, before, after, backupId, stagedId }), phase: 'planned' });
  }

  let sequence = 0;
  function file(ref: RecoveryScope & { readonly fileId: string }): RecordState {
    const state = sameScope(ref, scope) ? files.get(ref.fileId) : undefined;
    if (!state) throw new Error('Unknown recovery file or operation scope');
    return state;
  }

  for (const event of events) {
    if (event.sequence !== sequence + 1) throw new Error('Invalid recovery event sequence');
    const state = file(event);
    const spec = state.change;
    switch (event.kind) {
      case 'prepared':
        if (state.phase !== 'planned' || !attests(event.backup, spec.backupId, spec.before) ||
            !attests(event.staged, spec.stagedId, spec.after))
          throw new Error('Preparation requires the exact backup and staged versions');
        state.phase = 'prepared';
        break;
      case 'write-started':
        if (state.phase !== 'prepared' || !authorized(event.consent, scope, spec) || !sameVersion(event.observed, spec.before) ||
            !attests(event.backup, spec.backupId, spec.before) || !attests(event.staged, spec.stagedId, spec.after))
          throw new Error('Write requires prior preparation, exact consent and unchanged original');
        state.phase = 'writing';
        break;
      case 'write-confirmed':
        if (state.phase !== 'writing' || !sameVersion(event.observed, spec.after))
          throw new Error('Write confirmation must match the exact proposed version');
        state.phase = 'applied';
        break;
      case 'restore-started':
        if (state.phase !== 'applied' || !sameVersion(event.observed, spec.after) ||
            !attests(event.backup, spec.backupId, spec.before))
          throw new Error('Undo requires a confirmed, unchanged written version');
        state.phase = 'restoring';
        break;
      case 'restore-confirmed': {
        const restored = version(event.observed);
        if (state.phase !== 'restoring' || restored.fingerprint !== spec.before.fingerprint ||
            restored.snapshotId === spec.before.snapshotId || restored.snapshotId === spec.after.snapshotId)
          throw new Error('Undo confirmation requires restored bytes and a new snapshot identity');
        state.restored = restored;
        state.phase = 'restored';
        break;
      }
      case 'write-failed':
      case 'restore-failed':
        if (state.phase !== (event.kind === 'write-failed' ? 'writing' : 'restoring') || !failures.has(event.reason))
          throw new Error('Failure cannot be attached to this file phase');
        state.phase = event.kind;
        state.failure = event.reason;
        break;
      default: throw new Error('Unknown recovery event');
    }
    sequence++;
  }

  function planWrite(observation: FileObservation, consent?: ReplaceConsent): FilePlan {
    const state = file(observation), { fileId, before, after, backupId, stagedId } = state.change;
    const { target } = observation;
    const staged = attests(observation.staged, stagedId, after) ? proof(stagedId, after) : undefined;
    if (!consent) return copy(fileId, staged, 'copy-default');
    if (!authorized(consent, scope, state.change)) throw new Error('Stale or out-of-scope replace confirmation');
    if (state.phase !== 'prepared')
      return copy(fileId, staged, state.phase === 'planned' ? 'not-prepared' : 'write-state');
    if (target.state !== 'present' || !sameVersion(target.version, before)) return copy(fileId, staged, 'stale-target');
    if (target.replaceSafety !== 'verified' || !attests(observation.backup, backupId, before)) return copy(fileId, staged, 'unsafe-target');
    return staged ? swap(fileId, 'replace-original', staged, before) : copy(fileId, undefined, 'missing-source');
  }

  function undo(observation: FileObservation): FilePlan {
    const state = file(observation), { fileId, before, after, backupId } = state.change;
    const { target } = observation;
    const backup = attests(observation.backup, backupId, before) ? proof(backupId, before) : undefined;
    const stillBefore = target.state === 'present' && sameVersion(target.version, before);
    switch (state.phase) {
      case 'planned':
      case 'prepared':
      case 'writing':
      case 'write-failed':
        if (stillBefore) return unchanged(fileId, 'not-written');
        return copy(fileId, backup, state.phase === 'writing' || state.phase === 'write-failed' ? 'uncertain-write' : 'stale-target');
      case 'applied':
        if (target.state !== 'present' || !sameVersion(target.version, after)) return copy(fileId, backup, 'stale-target');
        if (!backup || target.replaceSafety !== 'verified') return copy(fileId, backup, 'unsafe-target');
        return swap(fileId, 'restore-original', backup, after);
      case 'restoring':
      case 'restore-failed':
        return copy(fileId, backup, 'uncertain-restore');
      case 'restored':
        if (target.state === 'present' && state.restored && sameVersion(target.version, state.restored))
          return unchanged(fileId, 'already-restored');
        return copy(fileId, backup, 'stale-target');
    }
  }

  return Object.freeze({
    scope, sequence, files: Object.freeze([...files].map(([fileId, { phase, failure }]) =>
      Object.freeze(failure ? { fileId, phase, failure } : { fileId, phase }))),
    planWrite,
    planUndo(observationsForSelectedFiles: readonly FileObservation[]) {
      if (observationsForSelectedFiles.length > files.size ||
          new Set(observationsForSelectedFiles.map(o => o.fileId)).size !== observationsForSelectedFiles.length)
        throw new Error('Invalid or duplicate undo selection');
      return Object.freeze(observationsForSelectedFiles.map(undo));
    },
  });
}
