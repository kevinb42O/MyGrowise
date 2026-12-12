import test from 'node:test';
import assert from 'node:assert/strict';
import { matchingSlots, validSlots, weeksFrom } from '../src/lib/agendaSuggestions.ts';

const slot = (iso: string, minutes = 60) => ({ startsAt: iso, endsAt: new Date(Date.parse(iso) + minutes * 60000).toISOString() });
const filters = { from: '', weekday: '', period: '' };
test('week shortcuts use calendar days across both Brussels clock changes', () => {
  assert.equal(weeksFrom(Date.parse('2027-03-22T22:30Z'), 1), '2027-03-29');
  assert.equal(weeksFrom(Date.parse('2027-10-17T22:30Z'), 2), '2027-11-01');
});
test('suggestions preserve exact starts, prioritise distinct days and keep alternatives', () => {
  const times = ['2027-01-04T08:15Z','2027-01-05T08:00Z','2027-01-04T08:00Z','2027-01-06T16:00Z','2027-01-04T08:00Z'];
  const slots = validSlots([...times.map(t => slot(t)), slot('2027-01-05T11:00Z',90)],60,0);
  assert.deepEqual(matchingSlots(slots, filters).map(s => s.local), ['2027-01-04T09:00','2027-01-05T09:00','2027-01-06T17:00','2027-01-04T09:15']);
  assert.deepEqual(matchingSlots(slots,{...filters, period:'evening', weekday:'3'}).map(s => s.end), ['2027-01-06T18:00']);
  assert.equal(matchingSlots(slots,{...filters, from:'2027-01-05', period:'am'}).length,1);
});
test('use Brussels wall dates, reject both repeated hours, respect the end of the original booking', () => {
  const times = ['2027-07-04T22:30Z','2027-07-04T21:30Z','2027-10-31T00:30Z','2027-10-31T01:30Z'];
  const slots = validSlots(times.map(t => slot(t)),60,Date.parse(times[0]));
  assert.deepEqual(matchingSlots(slots,{...filters,weekday:'1'}).map(s => s.local), ['2027-07-05T00:30']);
  assert.equal(slots.length,1);
});
