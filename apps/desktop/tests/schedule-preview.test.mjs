import test from 'node:test';
import assert from 'node:assert/strict';
import { isQuietAt, previewSchedule, scheduleSlotKey } from '../src/schedule-preview/schedule.ts';

const at = text => Date.parse(text);
const schedule = overrides => ({
  projectId:'project-1', scheduleId:'schedule-4', timezone:'Europe/Kyiv',
  date:'2026-03-27', time:'08:00', repeat:'daily', target:'local-folder', paused:false, ...overrides,
});
const snapshot = overrides => ({
  firstDate:'2026-03-27', days:5, asOfMs:at('2026-03-27T00:00:00Z'), ...overrides,
});
const iso = slots => slots.map(slot => slot.atMs === null ? null : new Date(slot.atMs).toISOString());

test('daily preview uses the schedule wall clock and preserves it across Kyiv DST', () => {
  const preview = previewSchedule(schedule(), snapshot());
  assert.deepEqual(iso(preview.slots), [
    '2026-03-27T06:00:00.000Z','2026-03-28T06:00:00.000Z','2026-03-29T05:00:00.000Z',
    '2026-03-30T05:00:00.000Z','2026-03-31T05:00:00.000Z',
  ]);
  assert.equal(preview.next?.date, '2026-03-27');
  assert.ok(preview.slots.every(slot => slot.state === 'upcoming'));
});

test('nonexistent local time is an explicit skip, not shifted into a different slot', () => {
  const preview = previewSchedule(schedule({time:'03:30'}), snapshot({firstDate:'2026-03-29', days:2}));
  assert.deepEqual(preview.slots[0], {date:'2026-03-29', atMs:null, key:null, state:'skipped', reason:'dst-gap'});
  assert.deepEqual(iso(preview.slots), [null, '2026-03-30T00:30:00.000Z']);
  assert.equal(preview.next?.date, '2026-03-30');
  // A real zone can even skip an entire calendar date, not just one hour.
  const apia = previewSchedule(schedule({timezone:'Pacific/Apia', date:'2011-12-29'}),
    snapshot({firstDate:'2011-12-29', days:3, asOfMs:at('2011-12-28T00:00:00Z')}));
  assert.deepEqual(iso(apia.slots), ['2011-12-29T18:00:00.000Z',null,'2011-12-30T18:00:00.000Z']);
});

test('repeated wall time has one slot, using the earlier instant even on a later preview', () => {
  const task = schedule({timezone:'America/New_York', date:'2026-11-01', time:'01:30', repeat:'once'});
  const input = snapshot({firstDate:'2026-11-01', days:2, asOfMs:at('2026-11-01T05:00:00Z')});
  const preview = previewSchedule(task, input);
  assert.deepEqual(iso(preview.slots), ['2026-11-01T05:30:00.000Z']);
  const afterFirst = previewSchedule(task, {...input, asOfMs:at('2026-11-01T06:00:00Z')});
  assert.equal(afterFirst.next, null);
  assert.equal(afterFirst.slots[0].state, 'past-unconfirmed');
  assert.equal(afterFirst.slots[0].key, preview.slots[0].key);
  const halfHour = previewSchedule(schedule({timezone:'Australia/Lord_Howe', date:'2026-10-04', time:'02:10', repeat:'once'}),
    snapshot({firstDate:'2026-10-04', days:1}));
  assert.equal(halfHour.slots[0].reason, 'dst-gap');
});

test('supports backend repeat shapes, monthly clamp and leap dates without host timezone', () => {
  const dates = (repeat, date, firstDate, days) => previewSchedule(schedule({repeat, date, timezone:'UTC'}),
    snapshot({firstDate, days, asOfMs:0})).slots.map(slot => slot.date);
  assert.deepEqual(dates('once','2026-03-29','2026-03-27',5), ['2026-03-29']);
  assert.deepEqual(dates('weekdays','2026-03-27','2026-03-27',5), ['2026-03-27','2026-03-30','2026-03-31']);
  assert.deepEqual(dates('weekly','2026-03-27','2026-03-28',14), ['2026-04-03','2026-04-10']);
  assert.deepEqual(dates('monthly','2028-01-31','2028-02-01',92), ['2028-02-29','2028-03-31','2028-04-30']);
});

test('sleep and closed-folder evidence skip local work only; neither elapsed nor duplicate slots are future runs', () => {
  const task = schedule({timezone:'UTC'});
  const key = scheduleSlotKey(task, at('2026-03-29T08:00:00Z'));
  const input = snapshot({
    asOfMs:at('2026-03-30T08:00:00Z'),
    recordedKeys:new Set([key]),
    localUnavailable:[
      {fromMs:at('2026-03-27T08:00:00Z'), untilMs:at('2026-03-28T08:00:00Z'), reason:'device-asleep'},
      {fromMs:at('2026-03-28T08:00:00Z'), untilMs:at('2026-03-28T09:00:00Z'), reason:'folder-unavailable'},
      {fromMs:at('2026-03-29T08:00:00Z'), untilMs:at('2026-03-29T09:00:00Z'), reason:'device-offline'},
    ],
  });
  const {slots, next} = previewSchedule(task, input);
  assert.deepEqual(slots.map(({state, reason}) => [state, reason]), [
    ['skipped','device-asleep'],['skipped','folder-unavailable'],
    ['recorded',undefined], ['past-unconfirmed',undefined],['upcoming',undefined],
  ]);
  assert.equal(next?.date, '2026-03-31');
  assert.deepEqual(previewSchedule({...task,target:'cloud'}, input).slots.map(slot => slot.state),
    ['past-unconfirmed','past-unconfirmed','recorded','past-unconfirmed','upcoming']);
  assert.equal(input.recordedKeys.size, 1);
  assert.notEqual(key, scheduleSlotKey({...task, projectId:'other'}, at('2026-03-29T08:00:00Z')));
  assert.notEqual(key, scheduleSlotKey({...task, scheduleId:'other'}, at('2026-03-29T08:00:00Z')));
});

test('pause and current limit block future slots, do not speculate about past runs', () => {
  const input = snapshot({days: 2, asOfMs:at('2026-03-27T06:00:00Z')});
  const paused = previewSchedule(schedule({paused:true}), input);
  const capped = previewSchedule(schedule({maxRuns:3}), {...input, recordedRunCount:3});
  assert.deepEqual(paused.slots.map(s => s.state), ['past-unconfirmed','skipped']);
  assert.equal(paused.slots[1].reason, 'paused');
  assert.equal(capped.slots[1].reason, 'run-limit');
  assert.equal(capped.next, null);
  assert.equal(previewSchedule(schedule({maxRuns:3}), input).slots[1].state, 'limit-unconfirmed');
  assert.equal(previewSchedule(schedule({maxRuns:3}), {...input, recordedRunCount:2}).next?.date, '2026-03-28');
});

test('quiet hours wrap midnight using the day the window starts, not the UTC day', () => {
  const quiet = {timezone:'Europe/Kyiv', start:'22:00', end:'07:00', weekdays:[5]};
  assert.equal(isQuietAt(quiet, at('2026-03-27T19:59:59Z')), false);
  assert.equal(isQuietAt(quiet, at('2026-03-27T20:00:00Z')), true);
  assert.equal(isQuietAt(quiet, at('2026-03-28T04:59:59Z')), true);
  assert.equal(isQuietAt(quiet, at('2026-03-28T05:00:00Z')), false);
  assert.equal(isQuietAt(quiet, at('2026-03-28T20:00:00Z')), false);
  const overlap = {timezone:'America/New_York', start:'01:00', end:'02:00', weekdays:[0]};
  assert.equal(isQuietAt(overlap, at('2026-11-01T05:30:00Z')), true);
  assert.equal(isQuietAt(overlap, at('2026-11-01T06:30:00Z')), true);
  assert.equal(isQuietAt({...quiet,timezone:'UTC'}, at('2026-03-27T20:00:00Z')), false);
});

test('invalid civil inputs and unintended historical blackout claims fail closed', () => {
  assert.throws(() => previewSchedule(schedule({timezone:'Invalid/Zone'}), snapshot()), RangeError);
  assert.throws(() => previewSchedule(schedule({timezone:'+01:00'}), snapshot()), RangeError);
  assert.throws(() => previewSchedule(schedule({date:'2026-02-29'}), snapshot()), RangeError);
  assert.throws(() => previewSchedule(schedule({time:'24:00'}), snapshot()), RangeError);
  assert.throws(() => previewSchedule(schedule({repeat:'unknown'}), snapshot()), RangeError);
  assert.throws(() => previewSchedule(schedule({target:'other'}), snapshot()), RangeError);
  assert.throws(() => previewSchedule(schedule(), snapshot({days:367})), RangeError);
  assert.throws(() => previewSchedule(schedule(), snapshot({asOfMs:NaN})), RangeError);
  assert.throws(() => previewSchedule(schedule(), snapshot({localUnavailable:[
    {fromMs:0, untilMs:at('2026-03-27T00:00:01Z'), reason:'device-asleep'}]})), RangeError);
  assert.throws(() => isQuietAt({timezone:'UTC', start:'12:00', end:'12:00', weekdays:[0]}, 0), RangeError);
});

test('same snapshot is replayable without taking ownership of a slot or changing input', () => {
  const task = Object.freeze(schedule({timezone:'UTC', time:'8:00'}));
  const input = Object.freeze(snapshot({
    days:1,
    recordedKeys:new Set(),
    localUnavailable:Object.freeze([]),
  }));
  const firstPass = previewSchedule(task, input);
  assert.deepEqual(previewSchedule(task, input), firstPass);
  assert.equal(input.recordedKeys.size, 0);
  assert.equal(firstPass.next.key, scheduleSlotKey(task, firstPass.next.atMs));
  assert.equal(previewSchedule(task, {...input, recordedKeys:new Set([firstPass.next.key])}).next, null);
});
