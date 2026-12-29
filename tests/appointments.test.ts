import {test} from 'node:test';
import {brusselsDateTime, fromBrusselsLocalInput, sessionDateRange} from '../src/lib/brusselsTime.ts';
import {bookingNotificationStartsAt} from '../src/lib/bookingNotificationTime.ts';
import {bookingListReturn, supportBookingActions} from '../src/lib/bookingOutcome.ts';
import assert from 'node:assert/strict';
import {parsePatientDetails} from '../src/lib/patientDetails.ts';
import {bookingMailContent} from '../src/lib/bookingMailContent.ts';
import {hasAdminPermission,requiredAdminPermission} from '../src/lib/adminPermissions.ts';
const base={first_name:'  Anne Marie ',last_name:'De Vries',birth_date:'1980-02-29',mobile:'+32 400 00 00 00',country:'be'};
test('support ziet alleen boekingsacties die op dit tijdstip mogelijk zijn', () => {
  const startsAt='2026-11-18T09:00:00Z', endsAt='2026-11-18T10:00:00Z';
  const actions = (status:string, now:string) => supportBookingActions({status, startsAt, endsAt}, Date.parse(now)).map(([key])=>key);
  assert.deepEqual(actions('pending',startsAt),['confirmed','declined','cancelled']);
  assert.deepEqual(actions('confirmed','2026-11-18T08:59:59Z'),['cancelled']);
  assert.deepEqual(actions('confirmed',startsAt),['no_show','cancelled']);
  assert.deepEqual(actions('confirmed',endsAt),['completed','no_show','cancelled']);
  assert.deepEqual(actions('cancelled',endsAt),[]);
});
test('statuswijzigingen keren terug naar de gekozen boekingsfilter en pagina, ook bij fouten', () => {
  const form=new FormData();
  form.set('list_status','confirmed');
  form.set('pagina','3');
  form.set('status','completed');
  assert.equal(bookingListReturn(form,'updated'),'/admin/boekingen?status=confirmed&pagina=3&message=updated');
  assert.equal(bookingListReturn(form,'invalid_transition'),'/admin/boekingen?status=confirmed&pagina=3&error=invalid_transition');
  form.set('list_status','onbekend');
  form.set('pagina','-1');
  assert.equal(bookingListReturn(form,'update_failed'),'/admin/boekingen?error=update_failed');
});
test('sessiedata respecteren beide Belgische kalenderdagen, open grenzen en de klokwissels', () => {
  assert.deepEqual(sessionDateRange('', ''), {from:undefined, until:undefined});
  assert.deepEqual(sessionDateRange('2026-11-01', ''), {from:'2026-10-31T23:00:00.000Z', until:undefined});
  assert.deepEqual(sessionDateRange('', '2026-11-30'), {from:undefined, until:'2026-11-30T23:00:00.000Z'});
  assert.deepEqual(sessionDateRange('2026-03-29','2026-03-29'), {from:'2026-03-28T23:00:00.000Z', until:'2026-03-29T22:00:00.000Z'});
  assert.deepEqual(sessionDateRange('2026-10-25','2026-10-25'), {from:'2026-10-24T22:00:00.000Z', until:'2026-10-25T23:00:00.000Z'});
  assert.throws(() => sessionDateRange('2026-11-30','2026-11-01'), /inverted_period/);
  assert.throws(() => sessionDateRange('', '2026-02-30'), /invalid_time/);
});
test('structured details preserve names and normalize only intended fields',()=>{
 const d=parsePatientDetails(base,true);
 assert.equal(d.first_name,'Anne Marie');assert.equal(d.last_name,'De Vries');assert.equal(d.country,'BE');assert.equal(d.intake_date,'');
});
test('removed national number input is discarded, including stale form submissions',()=>{
 const details=parsePatientDetails({...base,national_number:'80.02.29-123.45'},true);
 assert.equal(Object.hasOwn(details,'national_number'),false);
 assert.ok(!JSON.stringify(details).includes('80.02.29-123.45'));
});
test('booking requires birth date and mobile and rejects impossible dates',()=>{
 assert.throws(()=>parsePatientDetails({...base,birth_date:'2025-02-29'},true));
 assert.throws(()=>parsePatientDetails({...base,mobile:''},true));
 assert.throws(()=>parsePatientDetails({...base,mobile:'ongeldig'},true));
 assert.throws(()=>parsePatientDetails({...base,birth_date:'2999-01-01'},true));
 assert.throws(()=>parsePatientDetails({...base,gender:'invalid'},true));
 assert.throws(()=>parsePatientDetails({...base,last_name:'x'.repeat(61)},true));
});
test('confirmation includes full appointment type, therapist and Belgian time',()=>{
 const mail=bookingMailContent('confirmation',{name:'Test Cliënt',appointment:'Intake EMDR – online',practitioner:'Virginie',startsAt:'2026-10-20T08:00:00Z',endsAt:'2026-10-20T09:00:00Z',channel:'online',instructions:'Je therapeut stuurt de online-link.'});
 assert.match(mail.subject,/bevestigd/);assert.doesNotMatch(mail.subject,/Intake|EMDR/);assert.match(mail.text,/Intake EMDR/);assert.match(mail.text,/Dag Test Cliënt,/);assert.match(mail.text,/10:00/);assert.match(mail.text,/Virginie/);assert.match(mail.text,/online-link/);assert.doesNotMatch(mail.text,/goedkeur|aanvraag/);
});
test('winter time and cancellation use appropriate message',()=>{
 const mail=bookingMailContent('cancelled',{name:'Test',salutation:'mevrouw',appointment:'Psychologiesessie – online',practitioner:'Margot',startsAt:'2026-11-20T09:00:00Z',endsAt:'2026-11-20T10:00:00Z',channel:'online',instructions:'Join secret session'});
 assert.match(mail.subject,/geannuleerd/);assert.match(mail.text,/Beste mevrouw Test,/);assert.match(mail.text,/10:00/);assert.doesNotMatch(mail.text,/Join secret/);
});
test('practice management routes are registered and denied to ordinary client/support roles',()=>{
 for(const path of ['/admin/afspraaktypes','/admin/boekingslinks','/admin/therapeuten','/admin/afspraken/nieuw']){
 assert.equal(requiredAdminPermission(path,'POST'),'practice.manage');
 assert.equal(hasAdminPermission(['customer'],'practice.manage'),false);
 assert.equal(hasAdminPermission(['support'],'practice.manage'),false);
 assert.equal(hasAdminPermission(['super_admin'],'practice.manage'),true);
 }
 assert.equal(requiredAdminPermission('/api/admin/clienten/id/sessiedata'),'client_records.read');
 assert.equal(requiredAdminPermission('/api/admin/unknown','POST'),null);
});

test('status notifications retain their historical appointment time after multiple moves',()=>{
 const changes=[{oldStartsAt:'2026-11-01T09:00:00Z',occurredAt:'2026-10-30T10:00:00Z'},{oldStartsAt:'2026-11-02T10:00:00Z',occurredAt:'2026-10-30T12:00:00Z'}];
 assert.equal(bookingNotificationStartsAt('2026-11-03T11:00:00Z','2026-10-30T09:00:00Z',changes),'2026-11-01T09:00:00Z');
 assert.equal(bookingNotificationStartsAt('2026-11-03T11:00:00Z','2026-10-30T11:00:00Z',changes),'2026-11-02T10:00:00Z');
 assert.equal(bookingNotificationStartsAt('2026-11-03T11:00:00Z','2026-10-30T13:00:00Z',changes),'2026-11-03T11:00:00Z');
});

test('Brussels agenda distinguishes invalid, skipped and repeated clock times', () => {
 assert.throws(() => fromBrusselsLocalInput('2026-02-30T10:00'), /invalid_time/);
 assert.throws(() => fromBrusselsLocalInput('2026-03-29T02:30'), /nonexistent_time/);
 assert.throws(() => fromBrusselsLocalInput('2026-10-25T02:30'), /ambiguous_time/);
 assert.equal(fromBrusselsLocalInput('2026-03-29T03:30'), '2026-03-29T01:30:00.000Z');
 assert.equal(fromBrusselsLocalInput('2026-10-25T03:30'), '2026-10-25T02:30:00.000Z');
});

test('Brussels appointment display follows both clock changes and the local date boundary', () => {
  const display = brusselsDateTime({ timeZone: 'UTC', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (const [instant, expected] of [
    ['2026-03-29T00:59Z', '29 01:59'], ['2026-03-29T01:00Z', '29 03:00'],
    ['2026-10-25T00:59Z', '25 02:59'], ['2026-10-25T01:00Z', '25 02:00'],
    ['2026-06-30T22:05Z', '01 00:05'], ['2026-12-31T23:05Z', '01 00:05'],
  ]) {
    const parts = Object.fromEntries(display.formatToParts(new Date(instant)).map(({type, value}) => [type, value]));
    assert.equal(`${parts.day} ${parts.hour}:${parts.minute}`, expected, instant);
  }
});
