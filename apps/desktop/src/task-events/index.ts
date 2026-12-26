/**
 * Proposed P06 renderer read model, not a server contract or command handler.
 * Give each signed-in profile a separate projection. Only the trusted owner
 * may supply events/snapshots; matching identifiers do not prove ownership.
 * Nothing here invokes operations or assumes that a stop or a spend happened.
 */
const edges = {
  draft: ['preparing'],
  preparing: ['awaiting_consent'],
  awaiting_consent: ['running'],
  running: ['review', 'stopping', 'reconciling', 'completed'],
  stopping: ['cancelled', 'completed', 'reconciling'],
  review: ['applying', 'rejected', 'preparing'],
  applying: ['completed', 'reconciling'],
  reconciling: ['review', 'completed', 'failed', 'needs_attention'],
  completed: [], cancelled: [], failed: [], rejected: [], needs_attention: [],
} as const;
export type Phase = keyof typeof edges;
const steps = ['prepare', 'consent', 'read', 'propose', 'review', 'apply', 'reconcile'] as const;
type Step = typeof steps[number];
type Kind = 'transition' | 'step' | 'usage';
type Scope = Readonly<{
  profileId: string; projectId: string | null; conversationId: string; taskId: string; runId: string;
}>;
type Usage = Readonly<{ operations: number; credits: number }>;
type Entry = Readonly<{ seq: number; at: number; kind: Kind; phase: Phase; step: Step | null; usage: Usage }>;
export type Projection = Readonly<{
  scope: Scope;
  phase: Phase;
  step: Step | null;
  usage: Usage;
  limits: Usage | null;
  seq: number;
  lastEventAt: number | null;
  requiredSeq: number;
  sync: 'confirmed' | 'needs_snapshot';
  stopRequested: boolean;
  entries: readonly Entry[];
}>;

// Retention and display limits are local proposals, not provider budgets or
// permissions. A real runner must account costs and enforce quotas atomically.
export const PROJECTION_LIMITS = Object.freeze({ retainedEntries: 128, maximumIdLength: 64 });
const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v);
const isPhase = (v: unknown): v is Phase => typeof v === 'string' && Object.hasOwn(edges, v);
const isStep = (v: unknown): v is Step => typeof v === 'string' && (steps as readonly string[]).includes(v);
const terminal = (phase: Phase) => edges[phase].length === 0;
function reachable(from: Phase, to: Phase, maximumEdges: number): boolean {
  const seen = new Set<Phase>([from]);
  let pending: Phase[] = [from];
  for (let depth = 0; pending.length && depth <= maximumEdges; depth++) {
    if (pending.includes(to)) return true;
    const next: Phase[] = [];
    for (const phase of pending) for (const successor of edges[phase]) {
      if (!seen.has(successor)) { seen.add(successor); next.push(successor); }
    }
    pending = next;
  }
  return false;
}
const sameScope = (scope: Scope, x: Record<string, unknown>) => x.profileId === scope.profileId
  && x.projectId === scope.projectId && x.conversationId === scope.conversationId
  && x.taskId === scope.taskId && x.runId === scope.runId;
function readUsage(x: unknown): Usage | null {
  return obj(x) && integer(x.operations) && integer(x.credits) ? { operations: x.operations, credits: x.credits } : null;
}
const monotone = (p: Usage, n: Usage) => n.operations >= p.operations && n.credits >= p.credits;
const sameUsage = (p: Usage, n: Usage) => n.operations === p.operations && n.credits === p.credits;

export function newProjection(scope: Scope): Projection {
  if (!id(scope.profileId) || !id(scope.conversationId) || !id(scope.taskId) || !id(scope.runId)
    || (scope.projectId !== null && !id(scope.projectId))) throw new Error('Invalid projection identity');
  const { profileId, projectId, conversationId, taskId, runId } = scope;
  return {
    scope: { profileId, projectId, conversationId, taskId, runId },
    phase: 'draft', step: null, seq: 0, lastEventAt: null, requiredSeq: 0,
    usage: { operations: 0, credits: 0 }, limits: null, sync: 'confirmed', stopRequested: false, entries: [],
  };
}

function needSnapshot(p: Projection, high: number): Projection {
  if (p.sync === 'needs_snapshot' && high <= p.requiredSeq) return p;
  return { ...p, sync: 'needs_snapshot', requiredSeq: Math.max(p.requiredSeq, high) };
}
/** Preserve the last acknowledged step. Never replay or issue a command. */
export const interruptProjection = (p: Projection) => needSnapshot(p, p.seq);

/** Set intent locally. In particular, this does not fabricate a cancelled event. */
export function requestProjectionStop(p: Projection): Projection {
  return p.phase === 'running' && !p.stopRequested && p.sync === 'confirmed' ? { ...p, stopRequested: true } : p;
}

/** Unknown fields (text, file paths, provider messages, trace tokens) never enter the journal. */
export function observeEvent(p: Projection, raw: unknown): Projection {
  if (!obj(raw) || !sameScope(p.scope, raw)) return p;
  if (!integer(raw.seq) || raw.seq < 1) return interruptProjection(p);
  if (raw.seq <= p.seq) return p;
  if (p.sync !== 'confirmed' || raw.seq !== p.seq + 1 || !integer(raw.at)) return needSnapshot(p, raw.seq);
  let phase = p.phase, step = p.step, usage = p.usage;
  const kind = raw.kind;
  if (kind === 'transition') {
    if (!isPhase(raw.phase) || !(edges[phase] as readonly Phase[]).includes(raw.phase)) return needSnapshot(p, raw.seq);
    phase = raw.phase;
  } else if (kind === 'step') {
    if (!isStep(raw.step) || terminal(phase)) return needSnapshot(p, raw.seq);
    step = raw.step;
  } else if (kind === 'usage') {
    const next = readUsage(raw.usage);
    // Final cumulative accounting can legitimately arrive after completion.
    if (!next || !monotone(usage, next)) return needSnapshot(p, raw.seq);
    usage = next;
  } else return needSnapshot(p, raw.seq);
  const entry: Entry = { seq: raw.seq, at: raw.at, phase, step, kind, usage };
  return {
    ...p, seq: raw.seq, requiredSeq: raw.seq, lastEventAt: raw.at, phase, step, usage,
    stopRequested: terminal(phase) ? false : p.stopRequested,
    entries: [...p.entries.slice(1 - PROJECTION_LIMITS.retainedEntries), entry],
  };
}

/**
 * A complete projection from the authenticated owner, never guessed from a
 * stop reply or an empty history. A snapshot older than any observed gap
 * cannot resolve the uncertainty. No missing events are fabricated.
 */
export function reconcileSnapshot(p: Projection, raw: unknown): Projection {
  if (!obj(raw) || !sameScope(p.scope, raw) || !integer(raw.seq)
    || raw.seq < Math.max(p.seq, p.requiredSeq) || !isPhase(raw.phase)
    || !(raw.step === null || isStep(raw.step)) || !(raw.at === null || integer(raw.at))) return p;
  const usage = readUsage(raw.usage), limits = readUsage(raw.limits);
  if (!usage || !monotone(p.usage, usage) || (raw.limits !== null && !limits)) return p;
  if (raw.seq === 0 && (raw.phase !== 'draft' || raw.step !== null || raw.at !== null || usage.operations || usage.credits)) return p;
  if (raw.seq > 0 && raw.at === null) return p;
  if (!reachable(p.phase, raw.phase, raw.seq - p.seq)) return p;
  if (raw.seq === p.seq && (raw.phase !== p.phase || raw.step !== p.step || !sameUsage(p.usage,usage)
    || raw.at !== p.lastEventAt)) return p;
  return {
    ...p, phase: raw.phase, step: raw.step, usage, limits,
    seq: raw.seq, requiredSeq: raw.seq, lastEventAt: raw.at, sync: 'confirmed',
    stopRequested: terminal(raw.phase) ? false : p.stopRequested,
  };
}

/** UI affordances only. No permission to execute, even with a nonzero budget. */
export function projectionActions(p: Projection) {
  return {
    requestStop: p.phase === 'running' && p.sync === 'confirmed' && !p.stopRequested,
    requestSnapshot: p.sync === 'needs_snapshot',
    showReview: p.phase === 'review' && p.sync === 'confirmed' && !p.stopRequested,
    budgetReached: p.limits !== null && (p.usage.credits >= p.limits.credits || p.usage.operations >= p.limits.operations),
    autoExecute: false as const,
  };
}
