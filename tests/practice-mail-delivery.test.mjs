import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/practiceMail.ts', import.meta.url), 'utf8')
  .replaceAll('import.meta.env', '__env');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const owner = { sub: randomUUID(), roles: ['super_admin'], name: 'Virginie Test' };
const record = {
  kind: 'record', user: owner, targetId: randomUUID(), requestKey: randomUUID(),
  to: 'client@example.invalid', subject: 'Een test', text: 'Testtekst', html: '<p>Testtekst</p>',
  attachments: [{ filename: 'test.pdf', content: Buffer.from('synthetic'), contentType: 'application/pdf' }],
};
const payment = {
  ...record, kind: 'payment', attachments: undefined, bookingStatus: 'no_show',
  bookingRevision: '2026-12-29T11:33:00.123456+00:00',
};
const now = '2026-12-29T12:00:00.000Z';
const ago = seconds => new Date(Date.parse(now) - seconds * 1000).toISOString();
class Clock extends Date {
  static now() { return Date.parse(now); }
  constructor(...args) { super(...(args.length ? args : [now])); }
}

// Each test exercises the real delivery code with one synthetic receipt. No live imports or network.
function fixture(options = {}) {
  const calls = { claims: [], sends: [], writes: [], reads: [] };
  const id = randomUUID();
  let row = options.previous ? { id, ...options.previous } : null;
  const db = {
    async rpc(name, payload) {
      calls.claims.push([name, structuredClone(payload)]);
      if (options.claimError) return { error: new Error('test failure') };
      if (options.noReceipt) return { data: {} };
      const claimed = !row;
      row ||= { id, status: 'sending', changed_at: now };
      return { data: { ...row, claimed } };
    },
    from(table) {
      const query = { table, filters: {} };
      return {
        update(values) { query.values = structuredClone(values); return this; },
        eq(key, value) { query.filters[key] = value; return this; },
        select(fields) { query.fields = fields; return this; },
        order(key, settings) { query.order = [key, settings.ascending]; return this; },
        limit(limit) { query.limit = limit; return this; },
        async maybeSingle() {
          calls.reads.push(query);
          return options.readError ? { error: new Error('unavailable') } : { data: row };
        },
        async single() {
          calls.writes.push(query);
          if (options.finish === 'throws') throw new Error('connection lost');
          if (options.finish === 'error') return { error: new Error('update failed') };
          if (options.finish === 'missing') return { data: null };
          Object.assign(row, query.values);
          return { data: { id } };
        },
      };
    },
  };
  const deps = {
    './supabase/server': { getSupabaseAdmin: () => db },
    './commerce/websiteMail': {
      websiteMailReady: () => options.ready !== false,
      async sendWebsiteEmail(...args) {
        calls.sends.push(args);
        if (options.error) throw options.error;
      },
    },
  };
  const api = {};
  runInNewContext(code, {
    exports: api, Date: Clock, __env: options.env || {},
    require(name) { assert.ok(Object.hasOwn(deps, name), name); return deps[name]; },
  });
  const send = async (input = record) => structuredClone(await api.deliverPracticeMail(input));
  return { ...api, calls, id, send };
}

test('sender uses the practice address and reserves the personal signature for the owner', () => {
  const env = {
    SUPPORT_FROM_EMAIL: 'team@example.invalid', PRACTICE_REPLY_TO: ' owner@example.invalid ',
    PRACTICE_OWNER_SIGNATURE: ' Groeten,\\nVoorbeeld ',
  };
  const { practiceSender } = fixture({ env });
  assert.deepEqual(structuredClone(practiceSender(owner)), {
    signature: 'Groeten,\nVoorbeeld', replyTo: 'owner@example.invalid',
  });
  for (const role of ['practitioner', 'employee']) {
    assert.match(practiceSender({ ...owner, roles: [role] }).signature, /Het MyGrowise-team/);
  }
  const fallback = fixture({ env: { SUPPORT_FROM_EMAIL: env.SUPPORT_FROM_EMAIL } }).practiceSender(owner);
  assert.equal(fallback.replyTo, env.SUPPORT_FROM_EMAIL);
  assert.match(fallback.signature, /Virginie van MyGrowise/);
  assert.match(fixture().practiceSender({ ...owner, name: 'Testbeheerder' }).signature, /Het MyGrowise-team/);
  for (const roles of [[], ['support'], ['customer']]) assert.equal(practiceSender({ ...owner, roles }), null);
});

test('rejects invalid addresses, header injection, permissions and missing transport before making a claim', async () => {
  for (const options of [{ ready: false }, { env: { PRACTICE_REPLY_TO: 'a@example.invalid,b@example.invalid' } },
    { env: { SUPPORT_FROM_EMAIL: 'a@example.invalid\r\nBcc: other@example.invalid' } }]) {
    const { send, calls, practiceSender } = fixture(options);
    assert.equal(practiceSender(owner), null);
    await assert.rejects(send(), /mail_unavailable/);
    assert.equal(calls.claims.length, 0);
    assert.equal(calls.sends.length, 0);
  }
  const { send, calls } = fixture();
  for (const patch of [
    { targetId: 'invalid' }, { requestKey: '' }, { to: 'a@example.invalid;other@example.invalid' },
    { to: 'Owner <a@example.invalid>' }, { to: 'a'.repeat(250) + '@example.invalid' },
    { subject: '   ' }, { subject: 'Test\r\nBcc: other@example.invalid' }, { subject: 'test\0test' },
    { user: { ...owner, roles: ['support'] } },
  ]) await assert.rejects(send({ ...record, ...patch }), /mail_unavailable/);
  for (const role of ['employee', 'practitioner']) {
    await assert.rejects(send({ ...payment, user: { ...owner, roles: [role] } }), /mail_unavailable/);
  }
  assert.equal(calls.claims.length, 0);
  assert.equal(calls.sends.length, 0);
});

test('dossier delivery uses one claim, both mail formats, attachments and one final status update', async () => {
  for (const role of ['employee', 'practitioner', 'super_admin']) {
    const { calls, id, send } = fixture({ env: { PRACTICE_REPLY_TO: 'team@example.invalid' } });
    const input = { ...record, user: { ...owner, roles: [role] } };
    assert.deepEqual(await send(input), { status: 'sent', at: now });
    assert.deepEqual(await send(input), { status: 'sent', at: now });
    assert.deepEqual(calls.claims[0], ['claim_practice_mail', {
      p_kind: 'record', p_target: record.targetId, p_actor: owner.sub, p_request: record.requestKey,
      p_recipient: record.to, p_revision: null, p_outcome: null,
    }]);
    assert.deepEqual(calls.sends, [[record.to, record.subject, record.text, 'team@example.invalid',
      '<practice-' + id + '@mygrowise.be>', record.html, record.attachments, 587]]);
    assert.deepEqual(calls.writes, [{
      table: 'practice_mail_receipts', filters: { id, status: 'sending' },
      fields: 'id', values: { status: 'sent', changed_at: now },
    }]);
  }
});

test('payment reserves the exact revision and outcome and honors a concurrent claim', async () => {
  const { send, calls } = fixture();
  const results = await Promise.all([send(payment), send({ ...payment, requestKey: randomUUID() })]);
  assert.deepEqual(results.map(result => result.status), ['sent', 'sending']);
  assert.deepEqual(calls.claims[0], ['claim_practice_mail', {
    p_kind: 'payment', p_target: payment.targetId, p_actor: owner.sub, p_request: payment.requestKey,
    p_recipient: payment.to, p_revision: payment.bookingRevision, p_outcome: payment.bookingStatus,
  }]);
  assert.equal(calls.sends.length, 1);
  assert.equal(calls.sends[0][6].length, 0);
  assert.equal(calls.writes.length, 1);
});

test('a rejected or missing reservation never reaches the mail service', async () => {
  for (const options of [{ claimError: true }, { noReceipt: true }]) {
    const { send, calls } = fixture(options);
    await assert.rejects(send(), /mail_claim_failed/);
    assert.equal(calls.sends.length, 0);
    assert.equal(calls.writes.length, 0);
  }
});

test('explicit SMTP rejection and setup failures are retryable only with a fresh request', async () => {
  for (const error of [{ responseCode: 451 }, { responseCode: 550 }, { code: 'EAUTH' },
    { code: 'EENVELOPE' }, { code: 'EDNS' }, { code: 'ETLS' },
    { code: 'ECONNREFUSED' }, { code: 'ESOCKET', command: 'CONN', errno: 'ECONNREFUSED' }]) {
    const { send, calls } = fixture({ error });
    assert.deepEqual(await send(), { status: 'failed', at: now });
    assert.deepEqual(await send(), { status: 'failed', at: now });
    assert.equal(calls.writes[0].values.status, 'failed');
    assert.equal(calls.sends.length, 1);
    assert.equal(calls.writes.length, 1);
  }
});

test('a missing acknowledgement, socket timeout or dropped connection leaves the payment blocked', async () => {
  // Nodemailer can report CONN for a general socket error even after transmitting the message.
  for (const error of [new Error('lost acknowledgement'), { code: 'ETIMEDOUT', command: 'DATA' },
    { code: 'ESOCKET', command: 'CONN' }, { code: 'ETIMEDOUT', command: 'CONN' },
    { code: 'ECONNECTION', command: 'CONN' }]) {
    const { send, calls } = fixture({ error });
    assert.deepEqual(await send(payment), { status: 'unknown', at: now }, JSON.stringify(error));
    assert.deepEqual(await send(payment), { status: 'unknown', at: now });
    assert.equal(calls.writes[0].values.status, 'unknown');
    assert.equal(calls.writes.length, 1);
    assert.equal(calls.sends.length, 1);
  }
});

test('accepted SMTP with a lost final database update is never retried automatically', async () => {
  for (const finish of ['throws', 'error', 'missing']) {
    const { send, calls } = fixture({ finish });
    assert.deepEqual(await send(payment), { status: 'unknown', at: now });
    assert.deepEqual(await send(payment), { status: 'sending', at: now });
    assert.equal(calls.sends.length, 1);
    assert.equal(calls.writes.length, 1);
    assert.equal(calls.writes[0].values.status, 'sent');
  }
});

test('receipt history and replays agree, including stale sends and terminal states', async () => {
  for (const [status, seconds, expected] of [['sending', 119, 'sending'], ['sending', 121, 'unknown'],
    ['sent', 3600, 'sent'], ['failed', 3600, 'failed'], ['unknown', 3600, 'unknown']]) {
    const at = ago(seconds);
    const { getPracticeMailStatus, send, calls } = fixture({ previous: { status, changed_at: at } });
    const history = await getPracticeMailStatus('payment', payment.targetId);
    assert.deepEqual(structuredClone(history), { status: expected, at });
    assert.deepEqual(await send(payment), { status: expected, at });
    assert.deepEqual(calls.reads, [{
      table: 'practice_mail_receipts', fields: 'status,changed_at',
      filters: { kind: 'payment', target_id: payment.targetId }, order: ['sequence_no', false], limit: 1,
    }]);
    assert.equal(calls.sends.length, 0);
    assert.equal(calls.writes.length, 0);
  }
  assert.equal(await fixture().getPracticeMailStatus('record', record.targetId), null);
  await assert.rejects(fixture({ readError: true }).getPracticeMailStatus('record', record.targetId), /mail_history_unavailable/);
});
