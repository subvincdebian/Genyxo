import { portablePathKey } from '../patch-review/paths.ts';

/** User-facing review metadata only; no filesystem, patch application, subprocess or remote calls. */
export type ComparisonBase = {
  projectId: string;
  repositoryId: string;
  branch: string;
  revision: string;
  snapshotId: string;
};

/** Zero-based base snapshot coordinates. A start at baseLines is an EOF insertion. */
export type HunkRange = { start: number; removed: number; added: number };
export type FileChange = { path: string } & (
  { kind: 'edit'; baseLines: number; hunks: readonly HunkRange[] } |
  { kind: 'add' | 'delete' }
);
export type RunProposal = { id: string; base: ComparisonBase; changes: readonly FileChange[] };
type ReviewedChange = FileChange & { pathKey: string };
type ReviewedRun = {runId: string; changes: ReviewedChange[]};
type Reason = 'path-alias' | 'file-directory' | 'whole-file' | 'inconsistent-base' | 'hunk-overlap' | 'shared-path';
type Conflict = {
  reason: Reason;
  path: string;
  pathKeys: string[];
  runs: string[];
  resolution: 'manual-only';
};

const MAX_RUNS = 500;
const MAX_FILES_PER_RUN = 128;
const MAX_TOTAL_FILES = 4096;
const MAX_TOTAL_HUNKS = 8192;
const MAX_LINES = 2_000_000;
const BASE_FIELDS = ['projectId', 'repositoryId', 'branch', 'revision', 'snapshotId'] as const;
const identity = (value: string) =>
  typeof value === 'string' && value.length <= 256 && /^[A-Za-z0-9_.:@/+-]+$/u.test(value);
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const hunksOrder = (a: HunkRange, b: HunkRange) => a.start - b.start || a.removed - b.removed;
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;

function copyBase(base: ComparisonBase): ComparisonBase {
  if (!base || !BASE_FIELDS.every(field => identity(base[field]))) throw new Error('Invalid comparison base');
  const { projectId, repositoryId, branch, revision, snapshotId } = base;
  return { projectId, repositoryId, branch, revision, snapshotId };
}

function pathKey(path: string): string {
  try {
    const key = portablePathKey(path);
    if (key.length > 512) throw new Error('Normalized path exceeds bound');
    return key;
  } catch {
    // Do not echo untrusted path or secret-like names in an error.
    throw new Error('Invalid portable path for review');
  }
}

function hasOverlap(sorted: readonly HunkRange[]): boolean {
  let furthestEnd = -1;
  let priorInsertion = -1;
  for (const hunk of sorted) {
    if (priorInsertion === hunk.start) return true;
    if (hunk.removed === 0) {
      // Treat insertions sharing a point or touching a replacement as manual conflicts.
      if (furthestEnd >= hunk.start) return true;
      priorInsertion = hunk.start;
    } else {
      if (furthestEnd > hunk.start) return true;
      furthestEnd = Math.max(furthestEnd, hunk.start + hunk.removed);
    }
  }
  return false;
}

function readChange(change: FileChange, budget: { hunks: number }): ReviewedChange {
  const { path, kind } = change;
  const key = pathKey(path);
  if (kind === 'add' || kind === 'delete') return { path, pathKey: key, kind };
  if (kind !== 'edit') throw new Error('Unknown file change kind');
  const { baseLines, hunks } = change;
  if (!count(baseLines) || baseLines > MAX_LINES || !Array.isArray(hunks) || !hunks.length ||
      (budget.hunks += hunks.length) > MAX_TOTAL_HUNKS) {
    throw new Error('Invalid edit hunk count or base size');
  }
  const checked = (hunks as readonly HunkRange[]).map(({ start, removed, added }) => {
    if (!count(start) || !count(removed) || !count(added) || start > baseLines || removed > baseLines - start ||
        added > MAX_LINES || (removed === 0 && added === 0)) throw new Error('Invalid hunk range');
    return { start, removed, added };
  }).sort(hunksOrder);
  if (hasOverlap(checked)) throw new Error('Overlapping hunks in a single run');
  return { path, pathKey: key, kind, baseLines, hunks: checked };
}

function prefixes(path: string): string[] {
  const result: string[] = [];
  for (let slash = path.indexOf('/'); slash >= 0; slash = path.indexOf('/', slash + 1)) result.push(path.slice(0, slash));
  return result;
}

function sharedReason(changes: readonly ReviewedChange[]): Reason {
  if (changes.some(change => change.path !== changes[0].path)) return 'path-alias';
  const edits = changes.filter(change => change.kind === 'edit');
  if (edits.length !== changes.length) return 'whole-file';
  if (edits.some(edit => edit.baseLines !== edits[0].baseLines)) return 'inconsistent-base';
  return hasOverlap(edits.flatMap(edit => edit.hunks).sort(hunksOrder)) ? 'hunk-overlap' : 'shared-path';
}

export function reviewParallelRuns(rawBase: ComparisonBase, proposals: readonly RunProposal[]): {
  base: ComparisonBase;
  runs: ReviewedRun[];
  excluded: {runId: string; reason: 'different-base'}[];
  conflicts: Conflict[];
  canAutoApply: false;
} {
  const base = copyBase(rawBase);
  if (!Array.isArray(proposals) || proposals.length > MAX_RUNS) throw new Error('Too many runs');
  const runs: ReviewedRun[] = [];
  const excluded: {runId: string; reason: 'different-base'}[] = [];
  const byPath = new Map<string,{runId: string; change: ReviewedChange}[]>();
  const seenRuns = new Set<string>();
  const budget = { hunks: 0 };
  let fileCount = 0;
  for (const proposal of proposals as readonly RunProposal[]) {
    const { id: runId } = proposal;
    if (!identity(runId)) throw new Error('Invalid run id');
    if (seenRuns.has(runId)) throw new Error('Duplicate run id');
    seenRuns.add(runId);
    const source = copyBase(proposal.base);
    if (!BASE_FIELDS.every(field => base[field] === source[field])) {
      excluded.push({ runId, reason: 'different-base' });
      continue;
    }
    if (!Array.isArray(proposal.changes) || proposal.changes.length > MAX_FILES_PER_RUN ||
        (fileCount += proposal.changes.length) > MAX_TOTAL_FILES) throw new Error('Too many files for review');
    const changes = proposal.changes.map(change => readChange(change, budget));
    const paths = new Set(changes.map(change => change.pathKey));
    if (changes.length !== paths.size) throw new Error('Duplicate or aliased paths within one run');
    for (const path of paths) {
      if (prefixes(path).some(prefix => paths.has(prefix))) throw new Error('Path is both file and directory within one run');
    }
    runs.push({ runId, changes });
    for (const change of changes) {
      const members = byPath.get(change.pathKey);
      if (members) members.push({ runId, change });
      else byPath.set(change.pathKey,[{ runId, change }]);
    }
  }
  const conflicts: Conflict[] = [];
  for (const [path,members] of [...byPath].sort(([a],[b])=>compare(a,b))) {
    if (members.length > 1) conflicts.push({
      reason: sharedReason(members.map(({change})=>change)),
      path, pathKeys:[path],
      runs: members.map(({runId})=>runId).sort(compare), resolution:'manual-only',
    });
    // Aggregate ancestor collisions per descendant, rather than emitting all run pairs.
    const ancestors = prefixes(path).filter(prefix=>byPath.has(prefix));
    if (ancestors.length) {
      const involved = new Set(members.map(({runId})=>runId));
      for (const ancestor of ancestors) {
        for (const entry of byPath.get(ancestor) ?? []) involved.add(entry.runId);
      }
      conflicts.push({
        reason:'file-directory', path, pathKeys:[...ancestors,path],
        runs:[...involved].sort(compare), resolution:'manual-only',
      });
    }
  }
  return { base, runs, excluded, conflicts, canAutoApply:false };
}

export type Capacity = { slots: number; units: number };
export type Reservation = Capacity & { projectId: string; runId: string };
type ReservationState = 'would-reserve' | 'already-reserved' | 'mismatched-replay' |
  'wrong-project' | 'slot-limit' | 'budget-limit';
type Decision = {runId: string; state: ReservationState};

function readReservation(data: Reservation): Reservation {
  const { projectId, runId, slots, units } = data;
  if (!identity(projectId) || !identity(runId) || !count(slots) || slots === 0 || !count(units)) {
    throw new RangeError('Invalid reservation');
  }
  return { projectId, runId, slots, units };
}

/** Inputs are one project's snapshots of slots and integral budget units, never provider prices. */
export function previewReservations(
  limit: Capacity & { projectId: string },
  current: readonly Reservation[],
  requests: readonly Reservation[],
): {remaining: Capacity; decisions: Decision[]; snapshotOverLimit: boolean; executionAuthorized: false} {
  if (!identity(limit.projectId) || !count(limit.slots) || !count(limit.units) ||
      !Array.isArray(current) || current.length > MAX_RUNS ||
      !Array.isArray(requests) || requests.length > MAX_RUNS) throw new RangeError('Invalid capacity snapshot');
  const claimed = new Map<string,Reservation>();
  const attempted = new Map<string,Reservation>();
  let usedSlots = 0;
  let usedUnits = 0;
  for (const entry of current as readonly Reservation[]) {
    const item = readReservation(entry);
    if (item.projectId !== limit.projectId || claimed.has(item.runId) ||
        !count(usedSlots + item.slots) || !count(usedUnits + item.units)) {
      throw new RangeError('Invalid existing reservation scope or total');
    }
    usedSlots += item.slots;
    usedUnits += item.units;
    claimed.set(item.runId,item);
  }
  const snapshotOverLimit = usedSlots > limit.slots || usedUnits > limit.units;
  const decide = (entry: Reservation): ReservationState => {
    if (entry.projectId !== limit.projectId) return 'wrong-project';
    const priorClaim = claimed.get(entry.runId);
    const prior = priorClaim ?? attempted.get(entry.runId);
    if (prior && (prior.slots !== entry.slots || prior.units !== entry.units)) return 'mismatched-replay';
    if (priorClaim) return 'already-reserved';
    attempted.set(entry.runId,entry);
    if (entry.slots > limit.slots - usedSlots) return 'slot-limit';
    if (entry.units > limit.units - usedUnits) return 'budget-limit';
    usedSlots += entry.slots;
    usedUnits += entry.units;
    claimed.set(entry.runId,entry);
    return 'would-reserve';
  };
  const decisions = (requests as readonly Reservation[]).map(request => {
    const entry = readReservation(request);
    return { runId:entry.runId, state:decide(entry) };
  });
  return {
    remaining:{ slots:Math.max(0,limit.slots - usedSlots), units:Math.max(0,limit.units - usedUnits) },
    decisions, snapshotOverLimit, executionAuthorized:false,
  };
}
