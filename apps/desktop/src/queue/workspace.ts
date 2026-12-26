/**
 * In-memory model for the offline agent-manager preview. This is not an
 * execution queue: there is no clock, process, IPC, network, billing or I/O.
 * All actions represent acknowledged fixture transitions. A real runner
 * must enforce authorization and acknowledge resource release separately.
 */
export type Profile = 'eco' | 'balanced' | 'performance';
export type TaskKind = 'local' | 'browser' | 'build' | 'cloud';
export type TaskStatus = 'running' | 'queued' | 'paused' | 'cancelled' | 'done';
export type QueueTask = Readonly<{
  id: string;
  label: string;
  stage: string;
  kind: TaskKind;
  status: TaskStatus;
  waitReason: Exclude<TaskKind, 'cloud'> | null;
}>;
export type Limits = Readonly<{
  local: number;
  browser: number;
  build: number;
  indexing: 'minimal' | 'adaptive' | 'full';
}>;
export const PROFILE_LIMITS: Readonly<Record<Profile, Limits>> = Object.freeze({
  eco: Object.freeze({ local: 2, browser: 1, build: 1, indexing: 'minimal' }),
  balanced: Object.freeze({ local: 4, browser: 2, build: 1, indexing: 'adaptive' }),
  performance: Object.freeze({ local: 8, browser: 4, build: 2, indexing: 'full' }),
});
export type QueueState = Readonly<{
  profile: Profile;
  custom: boolean;
  limits: Limits;
  tasks: readonly QueueTask[];
}>;
export type QueueAction =
  | { type: 'profile'; profile: Profile }
  | { type: 'limits'; limits: Limits }
  | { type: 'pause' | 'resume' | 'cancel' | 'finish'; id: string }
  | { type: 'pauseAll' | 'resumeAll' | 'cancelAll' };

export function emptyQueue(profile: Profile = 'balanced'): QueueState {
  return { profile, custom: false, limits: PROFILE_LIMITS[profile], tasks: [] };
}

const bounded = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;
function validLimits(limits: Limits) {
  return bounded(limits.local, 8) && bounded(limits.browser, 4) && bounded(limits.build, 2)
    && ['minimal', 'adaptive', 'full'].includes(limits.indexing);
}

// Stable fixture order; a job blocked on a special slot doesn't reserve a
// local slot. Cloud jobs bypass all local resource counters.
export function schedulePreview(tasks: readonly QueueTask[], limits: Limits): readonly QueueTask[] {
  let local = limits.local, browser = limits.browser, build = limits.build;
  let changed = false;
  const result = tasks.map((job): QueueTask => {
    if (job.status !== 'running' && job.status !== 'queued') return job;
    let waitReason: QueueTask['waitReason'] = null;
    if (job.kind !== 'cloud') {
      if (local === 0) waitReason = 'local';
      else if (job.kind === 'browser' && browser === 0) waitReason = 'browser';
      else if (job.kind === 'build' && build === 0) waitReason = 'build';
      else {
        local--;
        if (job.kind === 'browser') browser--;
        if (job.kind === 'build') build--;
      }
    }
    const status = waitReason ? 'queued' : 'running';
    if (job.status === status && job.waitReason === waitReason) return job;
    changed = true;
    return { ...job, status, waitReason };
  });
  return changed ? result : tasks;
}

export function queueReducer(state: QueueState, action: QueueAction): QueueState {
  if (action.type === 'profile') {
    if (action.profile === state.profile && !state.custom) return state;
    const limits = PROFILE_LIMITS[action.profile];
    return { profile: action.profile, custom: false, limits, tasks: schedulePreview(state.tasks, limits) };
  }
  if (action.type === 'limits') {
    if (!validLimits(action.limits)) return state;
    const limits = { ...action.limits };
    return { ...state, custom: true, limits, tasks: schedulePreview(state.tasks, limits) };
  }
  let changed = false;
  const tasks = state.tasks.map((task): QueueTask => {
    if (('id' in action && task.id !== action.id) || task.status === 'done' || task.status === 'cancelled') return task;
    let status = task.status;
    switch (action.type) {
      case 'pause':
      case 'pauseAll': status = 'paused'; break;
      case 'resume':
      case 'resumeAll': if (status === 'paused') status = 'queued'; break;
      case 'cancel':
      case 'cancelAll':
        changed = true;
        return { ...task, status: 'cancelled', waitReason: null };
      case 'finish':
        if (status !== 'running') return task;
        changed = true;
        return { ...task, status: 'done', waitReason: null };
    }
    if (task.status === status) return task;
    changed = true;
    return { ...task, status, waitReason: null };
  });
  return changed ? { ...state, tasks: schedulePreview(tasks, state.limits) } : state;
}
