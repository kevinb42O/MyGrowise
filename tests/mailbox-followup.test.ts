import test from 'node:test';
import assert from 'node:assert/strict';
import {dayInBrussels,followUpLabel,nextDay,validFollowUp} from '../src/lib/mailbox/followUpDate.ts';

test('Brussels follow-up dates change on local midnight, including DST and New Year',()=>{
  assert.equal(dayInBrussels(new Date('2027-03-28T22:30Z')),'2027-03-29');
  assert.equal(dayInBrussels(new Date('2027-10-31T22:30Z')),'2027-10-31');
  assert.equal(dayInBrussels(new Date('2026-12-31T23:15Z')),'2027-01-01');
  assert.equal(nextDay('2026-12-31'),'2027-01-01');
  assert.equal(nextDay('2028-02-28'),'2028-02-29');
  assert.equal(followUpLabel('2027-01-01','2026-12-31'),'Morgen');
  assert.equal(followUpLabel('2027-01-01','2027-01-01'),'Vandaag');
  assert.match(followUpLabel('2027-01-01','2027-01-02'),/Te laat/);
});

test('only real calendar dates from today onwards can be scheduled',()=>{
  for (const date of ['2026-12-31','2027-02-29','2028-04-31','2028-1-1','2029-01-01Z','',0,null])
    assert.equal(validFollowUp(date,'2027-01-01'),false);
  for (const date of ['2027-01-01','2028-02-29'])
    assert.equal(validFollowUp(date,'2027-01-01'),true);
});
