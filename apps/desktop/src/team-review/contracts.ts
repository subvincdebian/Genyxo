export interface TeamScope { readonly tenantId: string; readonly projectId: string }
export interface TeamPrincipal extends TeamScope { readonly accountId: string }
export interface ArtifactRef extends TeamScope { readonly artifactId: string }
export interface VersionRef extends ArtifactRef { readonly versionId: string }
export interface TaskRef extends TeamScope { readonly taskId: string }
export type TeamRole = 'author' | 'reviewer' | 'observer';

interface TeamStamp extends TeamScope {
  readonly eventId: string;
  readonly sequence: number;
}
type Permissions = { readonly reviewers: readonly string[]; readonly observers: readonly string[] };
type EventBody =
  | { readonly kind: 'role'; readonly accountId: string; readonly role: string | null }
  | ({ readonly kind: 'artifact-created'; readonly artifactId: string; readonly versionId: string; readonly authorId: string } & Permissions)
  | ({ readonly kind: 'sharing-changed'; readonly artifactId: string; readonly authorId: string } & Permissions)
  | { readonly kind: 'version-created'; readonly artifactId: string; readonly versionId: string; readonly authorId: string }
  | { readonly kind: 'approved' | 'approval-withdrawn'; readonly artifactId: string; readonly versionId: string; readonly reviewerId: string }
  | { readonly kind: 'task-created' | 'task-stopped'; readonly taskId: string; readonly ownerId: string };
export type TeamEvent = TeamStamp & EventBody;

export interface Approval {
  readonly accountId: string;
  readonly versionId: string;
  readonly sequence: number;
}
export interface ArtifactView extends VersionRef {
  readonly authorId: string;
  readonly role: TeamRole;
  readonly approvals: readonly Approval[];
}
export interface TaskView extends TaskRef {
  readonly ownerId: string;
  readonly status: 'queued' | 'stopped';
  readonly updatedAtSequence: number;
}
export interface AuditEntry {
  readonly sequence: number;
  readonly action: 'artifact-created' | 'sharing-changed' | 'version-created' | 'approved' | 'approval-withdrawn' | 'approval-invalidated';
  readonly accountId: string;
  readonly versionId: string;
  readonly reason?: 'role' | 'sharing' | 'version';
}
export interface TeamReviewState {
  readonly sequence: number;
  readonly readArtifact: (principal: TeamPrincipal, ref: ArtifactRef) => ArtifactView | undefined;
  readonly readVersion: (principal: TeamPrincipal, ref: VersionRef) => ArtifactView | undefined;
  readonly canApprove: (principal: TeamPrincipal, ref: VersionRef) => boolean;
  readonly auditArtifact: (principal: TeamPrincipal, ref: ArtifactRef) => readonly AuditEntry[] | undefined;
  readonly readTask: (principal: TeamPrincipal, ref: TaskRef) => TaskView | undefined;
  readonly canStopTask: (principal: TeamPrincipal, ref: TaskRef) => boolean;
}

export function sameScope(a: TeamScope, b: TeamScope): boolean {
  return a?.tenantId === b.tenantId && a?.projectId === b.projectId;
}

export function cleanId(value: string): string {
  if (typeof value !== 'string' || !value || value.length > 128 || value.trim() !== value ||
      /[\p{Cc}\p{Cf}\p{Surrogate}]/u.test(value))
    throw new Error('Invalid review identifier');
  return value;
}

function list(values: readonly string[]): readonly string[] {
  if (!Array.isArray(values) || values.length > 128) throw new Error('Invalid sharing list');
  const sorted = Array.from(values, cleanId).sort();
  if (new Set(sorted).size !== sorted.length) throw new Error('Duplicate sharing recipient');
  return sorted;
}

/** Canonical, validated fields only: property ordering and sharing list order cannot affect dedupe. */
export function cleanEvent(input: TeamEvent): TeamEvent {
  const {
    sequence, kind, tenantId, projectId, eventId,
  } = input;
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Invalid event sequence');
  const base = { sequence, tenantId: cleanId(tenantId), projectId: cleanId(projectId), eventId: cleanId(eventId) };
  switch (kind) {
    case 'role':
      return { ...base, kind, accountId: cleanId(input.accountId), role: input.role === null ? null : cleanId(input.role) };
    case 'artifact-created':
      return { ...base, kind, artifactId: cleanId(input.artifactId), versionId: cleanId(input.versionId),
        authorId: cleanId(input.authorId), reviewers: list(input.reviewers), observers: list(input.observers) };
    case 'sharing-changed':
      return { ...base, kind, artifactId: cleanId(input.artifactId), authorId: cleanId(input.authorId),
        reviewers: list(input.reviewers), observers: list(input.observers) };
    case 'version-created':
      return { ...base, kind, artifactId: cleanId(input.artifactId), versionId: cleanId(input.versionId),
        authorId: cleanId(input.authorId) };
    case 'approved':
    case 'approval-withdrawn':
      return { ...base, kind, artifactId: cleanId(input.artifactId), versionId: cleanId(input.versionId), reviewerId: cleanId(input.reviewerId) };
    case 'task-created':
    case 'task-stopped':
      return { ...base, kind, taskId: cleanId(input.taskId), ownerId: cleanId(input.ownerId) };
    default: throw new Error('Unknown review event');
  }
}
