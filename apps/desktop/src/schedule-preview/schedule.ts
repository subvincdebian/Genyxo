/** P15 calendar preview. All times/evidence are inputs; no timers, execution or persistence. */
export type Repeat = 'once' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
export type Schedule = {
  projectId: string;
  scheduleId: string;
  timezone: string;
  date: string;
  time: string;
  repeat: Repeat;
  target: 'cloud' | 'local-folder';
  paused: boolean;
  /** Total run limit; omitted means no limit asserted by this preview. */
  maxRuns?: number;
};

type LocalUnavailableReason = 'device-asleep' | 'device-offline' | 'folder-unavailable';
export type LocalUnavailable = {
  fromMs: number;
  untilMs: number;
  reason: LocalUnavailableReason;
};

export type PreviewSnapshot = {
  /** Inclusive calendar date in the schedule's time zone. */
  firstDate: string;
  /** Number of calendar days to show (1–366). */
  days: number;
  asOfMs: number;
  /** Authoritative known keys, not an in-memory deduplication claim. */
  recordedKeys?: ReadonlySet<string>;
  recordedRunCount?: number;
  /** Observed half-open intervals only; no inferred history from current device state. */
  localUnavailable?: readonly LocalUnavailable[];
};

type Upcoming = { state: 'upcoming' };
type Status = Upcoming | { state: 'past-unconfirmed' | 'recorded' | 'limit-unconfirmed' } |
  { state: 'skipped'; reason: LocalUnavailableReason | 'paused' | 'run-limit' };
type InstantSlot = { date: string; atMs: number; key: string };
export type ScheduleSlot = (InstantSlot & Status) |
  { date: string; atMs: null; key: null; state: 'skipped'; reason: 'dst-gap' };

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;
const MIN_DATE = Date.UTC(1970, 0, 1);
const MAX_DATE = Date.UTC(9999, 0, 1);
const OFFSET_PROBES = [-36, -30, -24, -18, -12, -6, 0, 6, 12, 18, 24, 30, 36];
const REPEATS: readonly Repeat[] = ['once', 'daily', 'weekdays', 'weekly', 'monthly'];
const UNAVAILABLE_REASONS: readonly LocalUnavailableReason[] = ['device-offline', 'device-asleep', 'folder-unavailable'];

function dateToMs(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RangeError('Invalid local date');
  const ms = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(ms) || ms < MIN_DATE || ms >= MAX_DATE || isoDate(ms) !== date) {
    throw new RangeError('Invalid or unsupported local date');
  }
  return ms;
}

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const weekday = (ms: number) => new Date(ms).getUTCDay();

function timeToMinutes(time: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match || match[0] !== time || Number(match[1]) > 23 || Number(match[2]) > 59) throw new RangeError('Invalid wall time');
  return Number(match[1]) * 60 + Number(match[2]);
}

function isInstant(ms: number): boolean {
  return Number.isSafeInteger(ms) && ms >= MIN_DATE - 2 * DAY && ms < MAX_DATE + 2 * DAY;
}

function formatter(timeZone: string): Intl.DateTimeFormat {
  // Require a named IANA zone (UTC also works), never a host zone or signed fixed offset.
  if (typeof timeZone !== 'string' || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(timeZone)) {
    throw new RangeError('An explicit named time zone is required');
  }
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
}

/** A wall reading encoded on a UTC axis for civil arithmetic, not an instant. */
function wallValue(fmt: Intl.DateTimeFormat, ms: number): number {
  const parts = Object.fromEntries(fmt.formatToParts(ms).map(part => [part.type, Number(part.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

function wallToInstant(fmt: Intl.DateTimeFormat, wall: number): number | null {
  // Probe both sides of an IANA transition (including non-hour changes); only an
  // exact round-trip is accepted. A gap is a skipped slot; a fold uses the earlier
  // occurrence, so a retry in the second occurrence cannot materialize a new slot.
  const candidates = new Set<number>();
  for (const hours of OFFSET_PROBES) {
    const sample = wall + hours * HOUR;
    const offset = wallValue(fmt, sample) - sample;
    candidates.add(wall - offset);
  }
  let earliest: number | null = null;
  for (const candidate of candidates) {
    if (wallValue(fmt, candidate) === wall && (earliest === null || candidate < earliest)) earliest = candidate;
  }
  return earliest;
}

function due(repeat: Repeat, first: number, day: number): boolean {
  if (day < first) return false;
  const dow = weekday(day);
  switch (repeat) {
    case 'once': return day === first;
    case 'daily': return true;
    case 'weekdays': return dow >= 1 && dow <= 5;
    case 'weekly': return dow === weekday(first);
    case 'monthly': {
      const actual = new Date(day);
      const lastOfMonth = new Date(Date.UTC(actual.getUTCFullYear(), actual.getUTCMonth() + 1, 0)).getUTCDate();
      return actual.getUTCDate() === Math.min(new Date(first).getUTCDate(), lastOfMonth);
    }
  }
}

/** Proposed stable key. Authoritative executors must still claim it atomically. */
export function scheduleSlotKey(scope: Pick<Schedule, 'projectId' | 'scheduleId'>, atMs: number): string {
  validateScope(scope);
  if (!isInstant(atMs)) throw new RangeError('Invalid slot instant');
  return makeSlotKey(scope, atMs);
}

function validateScope(scope: Pick<Schedule, 'projectId' | 'scheduleId'>): void {
  for (const id of [scope.projectId, scope.scheduleId]) {
    if (typeof id !== 'string' || !id.trim() || id.length > 256) throw new RangeError('Invalid schedule identity');
  }
}

function makeSlotKey(scope: Pick<Schedule, 'projectId' | 'scheduleId'>, atMs: number): string {
  return JSON.stringify(['genyxo-scheduled-slot-v1', scope.projectId, scope.scheduleId, atMs]);
}

function isCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function slotStatus(schedule: Schedule, snapshot: PreviewSnapshot, slot: InstantSlot): Status {
  if (snapshot.recordedKeys?.has(slot.key)) return { state: 'recorded' };
  if (slot.atMs <= snapshot.asOfMs) {
    if (schedule.target === 'local-folder') {
      // Multiple pieces of offline evidence can overlap; reason priority is stable.
      for (const reason of UNAVAILABLE_REASONS) {
        if (snapshot.localUnavailable?.some(window =>
          window.reason === reason && slot.atMs >= window.fromMs && slot.atMs < window.untilMs)) {
          return { state: 'skipped', reason };
        }
      }
    }
    return { state: 'past-unconfirmed' };
  }
  if (schedule.paused) return { state: 'skipped', reason: 'paused' };
  if (schedule.maxRuns !== undefined) {
    if (snapshot.recordedRunCount === undefined) return { state: 'limit-unconfirmed' };
    if (snapshot.recordedRunCount >= schedule.maxRuns) return { state: 'skipped', reason: 'run-limit' };
  }
  return { state: 'upcoming' };
}

/** Shows only a supplied civil window. "Upcoming" is a calendar prediction, not execution permission. */
export function previewSchedule(schedule: Schedule, snapshot: PreviewSnapshot): {
  slots: ScheduleSlot[];
  next: (InstantSlot & Upcoming) | null;
} {
  validateScope(schedule);
  if (!REPEATS.includes(schedule.repeat) || !['cloud', 'local-folder'].includes(schedule.target) ||
      typeof schedule.paused !== 'boolean' ||
      (schedule.maxRuns !== undefined && !isCount(schedule.maxRuns))) {
    throw new RangeError('Invalid schedule policy');
  }
  const fmt = formatter(schedule.timezone);
  const first = dateToMs(schedule.date);
  const minutes = timeToMinutes(schedule.time);
  const start = dateToMs(snapshot.firstDate);
  if (!isInstant(snapshot.asOfMs) || !Number.isInteger(snapshot.days) || snapshot.days < 1 || snapshot.days > 366 ||
      start + (snapshot.days - 1) * DAY >= MAX_DATE ||
      (snapshot.recordedRunCount !== undefined && !isCount(snapshot.recordedRunCount))) {
    throw new RangeError('Invalid preview snapshot');
  }
  for (const window of snapshot.localUnavailable ?? []) {
    if (!isInstant(window.fromMs) || !isInstant(window.untilMs) || window.untilMs > snapshot.asOfMs ||
        window.fromMs >= window.untilMs || !UNAVAILABLE_REASONS.includes(window.reason)) {
      throw new RangeError('Invalid local availability evidence');
    }
  }
  const slots: ScheduleSlot[] = [];
  let next: (InstantSlot & Upcoming) | null = null;
  for (let i = 0; i < snapshot.days; i++) {
    const day = start + i * DAY;
    if (!due(schedule.repeat, first, day)) continue;
    const date = isoDate(day);
    const atMs = wallToInstant(fmt, day + minutes * MINUTE);
    if (atMs === null) {
      slots.push({ date, atMs, key: null, state: 'skipped', reason: 'dst-gap' });
      continue;
    }
    const slot = { date, atMs, key: makeSlotKey(schedule, atMs) };
    const parsed = { ...slot, ...slotStatus(schedule, snapshot, slot) };
    slots.push(parsed);
    if (next === null && parsed.state === 'upcoming') next = { ...slot, state: 'upcoming' };
  }
  return { slots, next };
}

export type QuietHours = {
  timezone: string;
  start: string;
  end: string;
  /** 0 = Sunday; a window spanning midnight belongs to its start day. */
  weekdays: readonly number[];
};

/** Half-open civil window for presentation of notifications only, not execution. */
export function isQuietAt(hours: QuietHours, instantMs: number): boolean {
  const start = timeToMinutes(hours.start);
  const end = timeToMinutes(hours.end);
  if (start === end || !isInstant(instantMs) ||
      hours.weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new RangeError('Invalid quiet hours');
  }
  const wall = wallValue(formatter(hours.timezone), instantMs);
  const midnight = Math.floor(wall / DAY) * DAY;
  const minute = (wall - midnight) / MINUTE;
  if (start < end) return hours.weekdays.includes(weekday(midnight)) && minute >= start && minute < end;
  return (minute >= start && hours.weekdays.includes(weekday(midnight))) ||
    (minute < end && hours.weekdays.includes(weekday(midnight - DAY)));
}
