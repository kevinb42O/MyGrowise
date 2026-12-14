import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaStart, workdayRange } from '../src/lib/brusselsTime.ts';
import { workdayQueue } from '../src/scripts/workdayQueue.ts';

test('new agenda entries respect the Brussels calendar day in winter and summer', () => {
  const winter = new Date('2026-12-11T23:07:00Z');
  assert.equal(agendaStart('2026-12-12', winter), '2026-12-12T00:15');
  assert.equal(agendaStart('2027-04-14', winter), '2027-04-14T09:00');
  const summer = new Date('2027-07-14T10:14:00Z');
  assert.equal(agendaStart(undefined, summer), '2027-07-14T12:30');
  assert.equal(agendaStart('2027-07-13', summer), '2027-07-13T09:00');
});

test('workday prioritizes failures, groups mail, and excludes duplicate notification receipts', () => {
  const item = (key:string, count = 1, href = '/admin/mail') => ({key, count, href, label:key});
  const result = workdayQueue([item('payments'), item('mail:booking_mail_jobs', 3), item('privacy', 0),
    item('bookings'), item('mail:website_mail_jobs'), item('supportNotifications'), item('support'),
    item('integrations'), item('content', 1, 'https://example.org')]);
  assert.deepEqual(result.map(row => row.key), ['integrations', 'mail', 'bookings', 'support', 'payments']);
  assert.equal(result[1].count, 4);
  assert.deepEqual(workdayQueue([]), []);
});

test('Brussels day queries include both clock changes and cross the year boundary', () => {
  for (const [date, hours] of [['2027-03-28', 23], ['2027-10-31', 25]] as const) {
    const now = new Date(date + 'T09:00:00Z');
    const range = workdayRange(0, now);
    assert.equal(Date.parse(range.until) - Date.parse(range.from), hours * 3600000);
    assert.equal(range.until, workdayRange(1, now).from);
  }
  assert.equal(workdayRange(1, new Date('2026-12-31T12:00Z')).day, '2027-01-01');
});

test('pending reviews are listed once with a direct route and vanish at zero', () => {
  const review = { key: 'reviews', count: 3, href: '/admin/reviews', label: 'Reviews om te bekijken' };
  assert.deepEqual(workdayQueue([review]), [review]);
  assert.deepEqual(workdayQueue([{ ...review, count: 0 }]), []);
});
