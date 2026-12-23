import { buildHunks, unifiedHunk, type PatchHunk } from './diff.ts';
import { patchPath, portablePathKey } from './paths.ts';
export type { DiffLine, PatchHunk } from './diff.ts';

const MAX_FILES = 128;
const MAX_CHARS = 4_000_000;
const MAX_DIFF_CELLS = 1_500_000;

export interface SnapshotVersion {
  readonly repositoryId: string;
  readonly branch: string;
  readonly revision: string;
  readonly snapshotId: string;
}
export type SnapshotFile =
  | { readonly path: string; readonly kind: 'text'; readonly text: string }
  | { readonly path: string; readonly kind: 'binary' | 'symlink' | 'unsupported' };
export interface RepositorySnapshot {
  readonly version: SnapshotVersion;
  readonly files: readonly SnapshotFile[];
}
export interface ProposedPatch {
  readonly base: SnapshotVersion;
  readonly files: readonly { readonly path: string; readonly before: string; readonly after: string }[];
}
export interface PatchFile {
  readonly path: string;
  readonly hunks: readonly PatchHunk[];
}
export interface PatchReview {
  readonly version: SnapshotVersion;
  readonly files: readonly PatchFile[];
  readonly testsRun: false;
  readonly exportSelected: (current: RepositorySnapshot, selection: readonly PatchHunk[]) => string;
}

const versionKeys = ['repositoryId', 'branch', 'revision', 'snapshotId'] as const;

function versionCopy(version: SnapshotVersion): SnapshotVersion {
  for (const k of versionKeys)
    if (typeof version[k] !== 'string' || !version[k].trim() || version[k].length > 4096 || /[\p{Cc}\p{Cf}]/u.test(version[k]))
      throw new Error('Incomplete snapshot identity: ' + k);
  const { repositoryId, branch, revision, snapshotId } = version;
  return Object.freeze({ repositoryId, branch, revision, snapshotId });
}

function sameVersion(a: SnapshotVersion, b: SnapshotVersion): boolean {
  return versionKeys.every(k => a[k] === b[k]);
}

function scopeText(text: string): number {
  if (typeof text !== 'string' || text.length > MAX_CHARS)
    throw new Error('Expected bounded text content');
  if (/[^\P{Cc}\t\n\r]/u.test(text) || /\p{Surrogate}/u.test(text) || /\r(?!\n)/u.test(text))
    throw new Error('Binary/control characters or unsupported line ending');
  return text.length;
}

function hasConflictMarker(text: string): boolean {
  return /^(?:<{7,}|>{7,}|\|{7,})(?:[ \t].*)?\r?$/mu.test(text);
}

function scopedSnapshot(files: readonly SnapshotFile[]): ReadonlyMap<string, SnapshotFile> {
  if (files.length > MAX_FILES) throw new Error('Too many selected snapshot files');
  const entries = new Map<string, SnapshotFile>();
  let chars = 0;
  for (const file of files) {
    const { path, kind } = file;
    const key = portablePathKey(path);
    if (entries.has(key)) throw new Error('Overlapping or aliased snapshot paths');
    if (kind === 'text') {
      const { text } = file;
      chars += scopeText(text);
      if (chars > MAX_CHARS) throw new Error('Selected snapshot is too large');
      entries.set(key, Object.freeze({ path, kind, text }));
    } else if (kind === 'binary' || kind === 'symlink' || kind === 'unsupported') {
      entries.set(key, Object.freeze({ path, kind }));
    } else throw new Error('Unknown snapshot file kind');
  }
  for (const key of entries.keys()) {
    for (let slash = key.indexOf('/'); slash >= 0; slash = key.indexOf('/', slash + 1))
      if (entries.has(key.slice(0, slash))) throw new Error('Overlapping snapshot file and directory');
  }
  return entries;
}

function assertSameFiles(before: ReadonlyMap<string, SnapshotFile>, after: ReadonlyMap<string, SnapshotFile>): void {
  if (before.size !== after.size) throw new Error('Stale snapshot: selected files changed');
  for (const [key, file] of before) {
    const next = after.get(key);
    if (!next || next.path !== file.path || next.kind !== file.kind ||
        (file.kind === 'text' && next.kind === 'text' && next.text !== file.text))
      throw new Error('Stale snapshot: selected files changed');
  }
}

/** Compute a review from already-authorised, decoded file snapshots. Never touches the system. */
export function createPatchReview(snapshot: RepositorySnapshot, proposal: ProposedPatch): PatchReview {
  const version = versionCopy(snapshot.version);
  if (!sameVersion(version, proposal.base)) throw new Error('Stale proposal base version');
  if (proposal.files.length > MAX_FILES) throw new Error('Too many proposed files');
  const source = scopedSnapshot(snapshot.files);
  const paths = new Set<string>();
  const edited: PatchFile[] = [];
  let proposedChars = 0, remainingCells = MAX_DIFF_CELLS, hunkCount = 0;
  const reserve = (cells: number) => {
    remainingCells -= cells;
    if (remainingCells < 0) throw new Error('Diff exceeds the review budget; select a smaller change');
  };
  for (const { path, before, after } of proposal.files) {
    const key = portablePathKey(path);
    if (paths.has(key)) throw new Error('Overlapping proposals for one file');
    paths.add(key);
    const current = source.get(key);
    if (!current || current.path !== path) throw new Error('Missing or inexact selected source path');
    if (current.kind !== 'text') throw new Error('Unsupported non-text or linked file');
    if (before !== current.text) throw new Error('Proposal does not match the selected source content');
    proposedChars += scopeText(after);
    if (proposedChars > MAX_CHARS) throw new Error('Proposed snapshot is too large');
    if (hasConflictMarker(before) || hasConflictMarker(after)) throw new Error('Unresolved conflict markers');
    const hunks = buildHunks(path, before, after, reserve);
    hunkCount += hunks.length;
    if (hunks.length) edited.push(Object.freeze({ path, hunks }));
  }
  const files = Object.freeze(edited.sort((a, b) => a.path < b.path ? -1 : Number(a.path > b.path)));

  return Object.freeze({
    version, files, testsRun: false as const,
    exportSelected(current: RepositorySnapshot, selection: readonly PatchHunk[]) {
      if (!sameVersion(version, current.version)) throw new Error('Stale review base version');
      assertSameFiles(source, scopedSnapshot(current.files));
      if (selection.length > hunkCount) throw new Error('Too many selected hunks');
      const pending = new Set(selection);
      if (pending.size !== selection.length) throw new Error('Duplicate selected hunk');
      const out: string[] = [];
      for (const { path, hunks } of files) {
        const selected = hunks.filter(h => pending.delete(h));
        if (!selected.length) continue;
        const a = patchPath('a/', path), b = patchPath('b/', path);
        out.push('diff --git ' + a + ' ' + b + '\n', '--- ' + a + '\n', '+++ ' + b + '\n');
        let precedingDelta = 0, lastOldEnd = 0;
        for (const h of selected) {
          if (h.oldOffset < lastOldEnd) throw new Error('Overlapping selected hunks');
          for (const line of unifiedHunk(h, precedingDelta)) out.push(line);
          lastOldEnd = h.oldOffset + h.oldCount;
          precedingDelta += h.newCount - h.oldCount;
        }
      }
      if (pending.size) throw new Error('Selected hunk is not part of this immutable review');
      return out.join('');
    },
  });
}
