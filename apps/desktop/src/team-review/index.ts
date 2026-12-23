import { cleanEvent, cleanId, sameScope } from './contracts.ts';
import type {
  Approval, ArtifactRef, ArtifactView, AuditEntry, TaskRef, TaskView, TeamEvent,
  TeamPrincipal, TeamReviewState, TeamRole, TeamScope, VersionRef,
} from './contracts.ts';
export type * from './contracts.ts';

interface Artifact {
  readonly authorId: string;
  versionId: string;
  readonly versions: Set<string>;
  reviewers: ReadonlySet<string>;
  observers: ReadonlySet<string>;
  readonly approvals: Map<string, Approval>;
  readonly audit: AuditEntry[];
}

function shares(authorId: string, reviewers: readonly string[], observers: readonly string[]) {
  const reviewerSet = new Set(reviewers);
  if (reviewerSet.has(authorId) || observers.includes(authorId) || observers.some(id => reviewerSet.has(id)))
    throw new Error('Ambiguous artifact sharing');
  return { reviewers: reviewerSet, observers: new Set(observers) };
}

function record(artifact: Artifact, sequence: number, action: AuditEntry['action'], accountId: string,
                reason?: NonNullable<AuditEntry['reason']>) {
  const item = { sequence, action, accountId, versionId: artifact.versionId };
  artifact.audit.push(Object.freeze(reason ? { ...item, reason } : item));
}

/**
 * Project a trusted, ordered server log for a single tenant/project.
 * This is not authentication, server ACL, cache invalidation or IPC enforcement.
 * Do not pass renderer-provided events or return a previous projection after log failure.
 */
export function replayTeamReview(inputScope: TeamScope, events: readonly TeamEvent[]): TeamReviewState {
  const scope = Object.freeze({ tenantId: cleanId(inputScope.tenantId), projectId: cleanId(inputScope.projectId) });
  if (events.length > 20_000) throw new Error('Review replay limit exceeded');
  const roles = new Map<string, TeamRole>();
  const artifacts = new Map<string, Artifact>();
  const approving = new Map<string, Set<Artifact>>();
  const tasks = new Map<string, TaskView>();
  const seen = new Map<string, string>();
  let sequence = 0;

  const author = (accountId: string) => roles.get(accountId) === 'author';
  const reviewer = (doc: Artifact, accountId: string) => roles.get(accountId) === 'reviewer' && doc.reviewers.has(accountId);
  const owned = (artifactId: string, authorId: string): Artifact => {
    const doc = artifacts.get(artifactId);
    if (!doc || doc.authorId !== authorId || !author(authorId)) throw new Error('Artifact owner access denied');
    return doc;
  };
  const removeApproval = (doc: Artifact, accountId: string) => {
    if (!doc.approvals.delete(accountId)) return false;
    const docs = approving.get(accountId);
    docs?.delete(doc);
    if (!docs?.size) approving.delete(accountId);
    return true;
  };

  for (const raw of events) {
    const event = cleanEvent(raw);
    if (!sameScope(event, scope)) throw new Error('Cross-scope review event');
    const canonical = JSON.stringify(event);
    const existing = seen.get(event.eventId);
    if (existing === canonical) continue;
    if (existing !== undefined) throw new Error('Conflicting duplicate review event');
    if (event.sequence !== sequence + 1) throw new Error('Out-of-order review event or missing sequence');
    sequence = event.sequence;
    seen.set(event.eventId, canonical);

    switch (event.kind) {
      case 'role': {
        const { role, accountId } = event;
        if (role === 'author' || role === 'reviewer' || role === 'observer') roles.set(accountId, role);
        else roles.delete(accountId); // null and unrecognised future roles are both denied
        if (role !== 'reviewer') {
          for (const doc of approving.get(accountId) ?? []) {
            if (removeApproval(doc, accountId)) record(doc, sequence, 'approval-invalidated', accountId, 'role');
          }
        }
        break;
      }
      case 'artifact-created': {
        const { artifactId, versionId, authorId, reviewers, observers } = event;
        if (!author(authorId) || artifacts.has(artifactId)) throw new Error('Artifact creation denied');
        const doc = { authorId, versionId, versions: new Set([versionId]), ...shares(authorId, reviewers, observers),
          approvals: new Map<string, Approval>(), audit: [] };
        record(doc, sequence, event.kind, authorId);
        artifacts.set(artifactId, doc);
        break;
      }
      case 'sharing-changed': {
        const doc = owned(event.artifactId, event.authorId);
        const access = shares(event.authorId, event.reviewers, event.observers);
        for (const accountId of doc.approvals.keys()) {
          if (!access.reviewers.has(accountId) && removeApproval(doc, accountId))
            record(doc, sequence, 'approval-invalidated', accountId, 'sharing');
        }
        doc.reviewers = access.reviewers; doc.observers = access.observers;
        record(doc, sequence, event.kind, event.authorId);
        break;
      }
      case 'version-created': {
        const doc = owned(event.artifactId, event.authorId);
        if (doc.versions.has(event.versionId)) throw new Error('Artifact version cannot be reused');
        for (const accountId of doc.approvals.keys())
          if (removeApproval(doc, accountId)) record(doc, sequence, 'approval-invalidated', accountId, 'version');
        doc.versionId = event.versionId;
        doc.versions.add(event.versionId);
        record(doc, sequence, event.kind, event.authorId);
        break;
      }
      case 'approved':
      case 'approval-withdrawn': {
        const { artifactId, versionId, reviewerId } = event;
        const doc = artifacts.get(artifactId);
        if (!doc || doc.versionId !== versionId || !reviewer(doc, reviewerId))
          throw new Error('Approval denied: role, recipient or artifact version does not match');
        if (event.kind === 'approved') {
          if (doc.approvals.has(reviewerId)) throw new Error('Approval already recorded for this version');
          doc.approvals.set(reviewerId, Object.freeze({ accountId: reviewerId, versionId, sequence }));
          const docs = approving.get(reviewerId);
          if (docs) docs.add(doc);
          else approving.set(reviewerId, new Set([doc]));
        } else if (!removeApproval(doc, reviewerId)) throw new Error('No current approval to withdraw');
        record(doc, sequence, event.kind, reviewerId);
        break;
      }
      case 'task-created':
      case 'task-stopped': {
        const { taskId, ownerId } = event;
        if (!author(ownerId)) throw new Error('Task owner access denied');
        const prior = tasks.get(taskId);
        if (event.kind === 'task-created' ? prior !== undefined : !(prior?.ownerId === ownerId && prior.status === 'queued'))
          throw new Error('Task owner or state does not match');
        tasks.set(taskId, Object.freeze({ ...scope, taskId, ownerId,
          status: event.kind === 'task-created' ? 'queued' : 'stopped', updatedAtSequence: sequence }));
        break;
      }
    }
  }

  function scoped(principal: TeamPrincipal, ref: TeamScope): boolean {
    return sameScope(principal, scope) && sameScope(ref, scope);
  }
  function object(principal: TeamPrincipal, ref: ArtifactRef): { doc: Artifact; role: TeamRole } | undefined {
    if (!scoped(principal, ref)) return undefined;
    const role = roles.get(principal.accountId);
    const doc = artifacts.get(ref.artifactId);
    if (!role || !doc) return undefined;
    if (role === 'author' && doc.authorId === principal.accountId ||
        role === 'reviewer' && doc.reviewers.has(principal.accountId) ||
        role === 'observer' && doc.observers.has(principal.accountId)) return { doc, role };
    return undefined;
  }
  function readArtifact(principal: TeamPrincipal, ref: ArtifactRef): ArtifactView | undefined {
    const result = object(principal, ref);
    if (!result) return undefined;
    const { role, doc } = result;
    return Object.freeze({ ...scope, artifactId: ref.artifactId, versionId: doc.versionId,
      role, authorId: doc.authorId, approvals: Object.freeze([...doc.approvals.values()]) });
  }
  function readTask(principal: TeamPrincipal, ref: TaskRef): TaskView | undefined {
    if (!scoped(principal, ref) || !author(principal.accountId)) return undefined;
    const task = tasks.get(ref.taskId);
    return task?.ownerId === principal.accountId ? task : undefined;
  }

  return Object.freeze({
    sequence,
    readArtifact,
    readVersion(principal: TeamPrincipal, ref: VersionRef) {
      const view = readArtifact(principal, ref);
      return view?.versionId === ref.versionId ? view : undefined;
    },
    canApprove(principal: TeamPrincipal, ref: VersionRef) {
      const result = object(principal, ref);
      return !!(result?.role === 'reviewer' && result.doc.versionId === ref.versionId &&
        !result.doc.approvals.has(principal.accountId));
    },
    auditArtifact(principal: TeamPrincipal, ref: ArtifactRef) {
      const result = object(principal, ref);
      return result && result.role !== 'observer' ? Object.freeze([...result.doc.audit]) : undefined;
    },
    readTask,
    canStopTask(principal: TeamPrincipal, ref: TaskRef) { return readTask(principal, ref)?.status === 'queued'; },
  });
}
