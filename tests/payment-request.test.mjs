import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as payment from '../src/lib/paymentRequest.ts';
import * as emailTemplate from '../src/lib/emailTemplate.ts';
import * as patientSalutation from '../src/lib/patientSalutation.ts';
import { requiredAdminPermission } from '../src/lib/adminPermissions.ts';

const booking = {
  id: crypto.randomUUID(), client_name: 'Tess <Test>', client_email: 'tess@example.invalid',
  status: 'completed', no_show_billing: 'unreviewed', patients: { salutation: 'mevrouw' },
  starts_at: '2026-03-11T23:30:00Z', updated_at: '2026-03-12T10:00:00.123456+00:00',
};
const bank = { iban: 'BE68539007547034', accountName: 'Test & Co' };
const sender = { signature: 'Groeten,\nTestpraktijk', replyTo: 'test@example.invalid' };
const path = '/api/admin/practice/betalingsverzoek/' + booking.id;
const at = '2026-03-12T10:10:00Z';
const compile = file => ts.transpileModule(readFileSync(new URL('../src/' + file, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const route = compile('pages/api/admin/practice/betalingsverzoek/[id].ts');
const agenda = {};
runInNewContext(compile('lib/agendaData.ts'), { exports: agenda, require: () => ({}) });

// Only the booking read and the shared mail reservation/delivery boundary are simulated.
function fixture(options = {}) {
  const record = { ...booking, ...options.booking };
  const sent = [];
  let history = options.history;
  const user = { roles: options.roles || ['super_admin'], sub: crypto.randomUUID(), practiceManager: true };
  const modules = {
    adminAuth: { isTrustedFormOrigin: request => request.headers.get('origin') === 'https://owner.invalid' },
    agendaData: agenda, emailTemplate, patientSalutation, paymentRequest: payment,
    wiseCheckout: { getWiseManualDetails: () => options.noBank ? null : bank },
    'supabase/server': { getSupabaseAdmin: () => ({
      from(table) { assert.equal(table, 'bookings'); return this; },
      select() { return this; },
      eq(column, id) { assert.equal(column, 'id'); assert.equal(id, booking.id); return this; },
      async maybeSingle() { return { data: options.missing ? null : record }; },
    }) },
    practiceMail: {
      practiceSender: () => options.noSender ? null : sender,
      getPracticeMailStatus: async () => history,
      deliverPracticeMail: async mail => {
        if (options.transportError) throw new Error('private failure');
        sent.push(mail);
        history = { status: options.result || 'sent', at };
        return history;
      },
    },
  };
  const api = {};
  runInNewContext(route, { exports: api, require: key => modules[key.split('/lib/')[1]], Response });
  const requestKey = crypto.randomUUID();
  const post = (changes = {}) => api.POST({
    locals: { currentUser: user }, params: { id: booking.id },
    request: new Request('https://owner.invalid' + path, {
      method: 'POST', headers: { origin: options.origin || 'https://owner.invalid', 'content-type': 'application/json' },
      body: JSON.stringify({
        requestKey, status: record.status, recipient: record.client_email, revision: record.updated_at,
        amount: '83,05', iban: bank.iban, beneficiary: bank.accountName, reference: 'MG-123', confirmed: true, ...changes,
      }),
    }),
  });
  return { sent, post, requestKey };
}

test('only the owner can explicitly send a payment request from a trusted origin', async () => {
  assert.equal(requiredAdminPermission(path, 'POST'), 'practice.manage');
  for (const options of [{ roles: [] }, { roles: ['practitioner'] }, { roles: ['support'] },
    { roles: ['employee'] }, { roles: ['customer'] }, { origin: 'https://elsewhere.invalid' }]) {
    const { post, sent } = fixture(options);
    assert.equal((await post()).status, 403);
    assert.equal(sent.length, 0);
  }
});

test('completed booking uses the stored recipient and verified payment details in both mail formats', async () => {
  const { post, sent, requestKey } = fixture();
  const response = await post({ to: 'someone@example.invalid', subject: 'Injected', text: 'Injected' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { status: 'sent', at });
  assert.equal(sent.length, 1);
  const [mail] = sent;
  assert.equal(mail.kind, 'payment');
  assert.equal(mail.to, booking.client_email);
  assert.equal(mail.targetId, booking.id);
  assert.equal(mail.bookingStatus, 'completed');
  assert.equal(mail.bookingRevision, booking.updated_at);
  assert.equal(mail.requestKey, requestKey);
  assert.doesNotMatch(mail.subject, /Injected|Tess|83,05|12 maart/);
  for (const content of [mail.html, mail.text]) {
    for (const part of ['Beste mevrouw Tess', '12 maart 2026', 'Bedankt voor ons gesprek', 'Testpraktijk',
      '83,05', 'BE68 5390 0754 7034', 'MG-123']) assert.ok(content.includes(part), part);
    assert.doesNotMatch(content, /Injected|gemiste afspraak/);
  }
  assert.match(mail.html, /Test &amp; Co/);
  assert.doesNotMatch(mail.html, /<Test>/);
  assert.match(mail.text, /Test & Co/);
});

test('request requires a positive exact euro amount, valid reference, confirmation and request key', async () => {
  assert.equal(payment.paymentAmount('12.3'), 1230);
  assert.equal(payment.paymentAmount('0,01'), 1);
  assert.equal(payment.paymentAmount('1'), 100);
  const { post, sent } = fixture();
  for (const amount of ['', '0.00', '1e3', '-1', '1,003', '1.000,00', '2 3', '1000000000', 12, null]) {
    assert.equal((await post({ amount })).status, 400);
  }
  for (const reference of ['', '   ', '+++///+++', 'x'.repeat(141), 'A\nB', 'X\u202e12', '<html>']) {
    assert.equal((await post({ reference })).status, 400);
  }
  for (const change of [{ confirmed: false }, { confirmed: 'true' }, { requestKey: 'not-a-uuid' }, { revision: null }]) {
    assert.equal((await post(change)).status, 400);
  }
  assert.equal(sent.length, 0);
});

test('changed booking, recipient or bank prevents a send, even if the form still looks valid', async () => {
  const { post, sent } = fixture();
  for (const change of [{ status: 'no_show' }, { revision: '2026-03-12T10:00:00.123457+00:00' },
    { recipient: 'other@example.invalid' }, { iban: 'other' }, { beneficiary: 'other' }]) {
    assert.equal((await post(change)).status, 409);
  }
  assert.equal(sent.length, 0);
  for (const options of [{ noSender: true }, { noBank: true }, { missing: true },
    { booking: { client_email: 'a@example.invalid,b@example.invalid' } },
    { booking: { client_email: 'a@example.invalid\r\nBcc: b@example.invalid' } }]) {
    const form = fixture(options);
    assert.equal((await form.post()).ok, false);
    assert.equal(form.sent.length, 0);
  }
});

test('a linked dossier supersedes the booking address only after review, including when it changes', async () => {
  const patient_id = crypto.randomUUID();
  const patient = {full_name:'Tess Test', status:'active', email:'new@example.invalid'};
  for (const patients of [null, [], {...patient, email:null}, {...patient, status:'archived'}]) {
    const blocked = fixture({booking:{patient_id, patients}});
    assert.equal((await blocked.post()).status,409);
    assert.equal(blocked.sent.length,0);
  }
  const changed = fixture({booking:{patient_id, patients:[patient]}});
  assert.equal((await changed.post()).status,409);
  assert.equal(changed.sent.length,0);
  assert.equal((await changed.post({recipient:patient.email})).status,200);
  assert.equal(changed.sent[0].to,patient.email);
});

test('manual no-show requests respect a non-billable choice and never change registration', async () => {
  for (const no_show_billing of ['unreviewed', 'invoiced']) {
    const { post, sent } = fixture({ booking: { status: 'no_show', no_show_billing } });
    assert.equal((await post({ amount: '25' })).status, 200);
    assert.equal(sent[0].bookingStatus, 'no_show');
    assert.match(sent[0].text, /gemiste afspraak/);
    assert.match(sent[0].html, /25,00/);
    assert.doesNotMatch(sent[0].html, /Bedankt voor ons gesprek/);
  }
  for (const row of [{ status: 'no_show', no_show_billing: 'not_invoiced' }, { status: 'no_show', no_show_billing: null },
    { status: 'cancelled' }, { status: 'confirmed' }, { status: 'pending' }]) {
    const { post, sent } = fixture({ booking: row });
    assert.equal((await post()).status, 409);
    assert.equal(sent.length, 0);
  }
});

test('a different tab or corrected booking cannot resend after success or uncertain delivery', async () => {
  const { post, sent } = fixture();
  await post();
  await post();
  await post({ requestKey: crypto.randomUUID() });
  assert.equal(sent.length, 1);
  for (const status of ['sending', 'unknown', 'sent']) {
    const duplicate = fixture({ booking: { status: 'no_show' }, history: { status, at } });
    assert.deepEqual(await (await duplicate.post()).json(), { status, at });
    assert.equal(duplicate.sent.length, 0);
    assert.match(payment.paymentStatusText({ status, at }), /2026/);
  }
  const retry = fixture({ history: { status: 'failed', at } });
  assert.equal((await retry.post()).status, 200);
  assert.equal(retry.sent.length, 1);
  const unavailable = await fixture({ transportError: true }).post();
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(await unavailable.text(), /private failure/);
});
