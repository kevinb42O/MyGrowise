import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import sharp from 'sharp';
import nodemailer from 'nodemailer';
import * as fields from '../src/lib/recordMail.ts';
import * as template from '../src/lib/emailTemplate.ts';

const id = '11111111-1111-4111-8111-111111111111';
const requestKey = '12345678-9abc-4def-8123-456789abcdef';
const address = 'lina@example.invalid';
const user = { sub: '560853dd-5fba-42a3-8c31-7f390e6dc310', roles: ['practitioner'] };
const sender = { signature: 'Hartelijke groeten,\nPraktijk <Test>', replyTo: 'praktijk@example.invalid' };
const pdf = Buffer.from('%PDF-1.6\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
const file = (name = 'formulier.pdf', bytes = pdf, type = 'application/pdf') => new File([bytes], name, {type});

const script = ts.transpileModule(
  readFileSync(new URL('../src/pages/api/admin/clienten/[id]/mail.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

// Exercise the actual multipart handler without a session, database, network or mail service.
function route(options = {}) {
  const calls = [];
  const checks = [];
  const dependencies = {
    adminAuth: {
      hasPermission: (actor, permission) => actor === user && permission === 'client_records.write' && !options.readOnly,
      isTrustedFormOrigin: request => request.headers.get('origin') === 'https://test.invalid',
    },
    clientRecords: {
      getPatientReference: async (actor, target, requestId) => {
        checks.push([actor.sub, target, requestId]);
        return options.denied ? null : { id: target, status: options.archived ? 'archived' : 'active' };
      },
    },
    emailTemplate: template,
    practiceMail: {
      practiceSender: () => options.noSender ? null : sender,
      statusOf: row => ({status:row.status,at:row.changed_at}),
      deliverPracticeMail: async mail => {
        calls.push(mail);
        if (options.transportError) throw new Error('confidential response');
        return { status: options.status ?? 'sent', at: '2026-12-29T10:00:00Z' };
      },
    },
    recordMail: fields,
    'supabase/server': {
      getSupabaseAdmin: () => ({
        from(table) { assert.equal(table, options.lookup ? 'practice_mail_receipts' : 'patients'); return this; },
        select(columns) { assert.equal(columns, options.lookup ? 'status,changed_at' : 'email'); return this; },
        eq(name, value) { checks.push([name, value]); return this; },
        maybeSingle: async () => options.lookup || ({ data: options.inactive ? null : { email: options.email ?? address } }),
      }),
    },
  };
  const exports = {};
  vm.runInNewContext(script, {
    exports, Response, TransformStream, Buffer,
    require: name => dependencies[name.split('/lib/')[1]],
  });
  const run = async (change = () => {}, headers = {}) => {
    const form = new FormData();
    form.set('subject', 'Een <formulier>');
    form.set('body', 'Hierbij het formulier.\n\nBedankt & tot dan!');
    form.set('requestKey', requestKey);
    form.set('expectedEmail', address);
    change(form);
    // Use received wire bytes, not a live FormData encoder (which can enqueue after a size abort).
    const encoded = new Response(form);
    const request = new Request(`https://test.invalid/api/admin/clienten/${id}/mail`, {
      method:'POST', headers: { origin:'https://test.invalid', 'content-type':encoded.headers.get('content-type'), ...headers },
      body: await encoded.arrayBuffer(),
    });
    const answer = await exports.POST({ request, params: {id}, locals: { currentUser: options.anonymous ? null : user, requestId:'trace' } });
    assert.equal(answer.headers.get('cache-control'), 'private, no-store');
    return { status: answer.status, result: await answer.json() };
  };
  return { calls, checks, run };
}

test('a dossier email uses the current address, one fixed signature and the original binary attachments', async () => {
  const pixel = sharp({create:{width:1,height:1,channels:3,background:'white'}});
  const jpg = await pixel.clone().jpeg().toBuffer();
  const png = await pixel.clone().png().toBuffer();
  const { calls, checks, run } = route();
  const { status, result } = await run(form => {
    form.append('attachments', file());
    form.append('attachments', file('voorbeeld.jpeg', jpg, 'image/jpeg'));
    form.append('attachments', file('kaart.PNG', png, 'image/png'));
  });
  assert.equal(status, 200);
  assert.deepEqual(result, { status: 'sent', at:'2026-12-29T10:00:00Z' });
  assert.deepEqual(checks, [[user.sub,id,'trace'], ['id',id], ['status','active']]);
  assert.equal(calls.length, 1);
  const [mail] = calls;
  assert.equal(mail.user, user);
  assert.equal(mail.targetId, id);
  assert.equal(mail.kind, 'record');
  assert.equal(mail.requestKey, requestKey);
  assert.equal(mail.to, address);
  assert.equal(mail.subject, 'Een <formulier>');
  assert.ok(mail.text.includes('Hierbij het formulier.\n\nBedankt & tot dan!'));
  assert.ok(mail.text.includes(sender.signature));
  assert.equal(mail.text.split('Hartelijke groeten,').length, 2);
  assert.match(mail.html, /Praktijk &lt;Test&gt;/);
  assert.match(mail.html, /Een &lt;formulier&gt;/);
  assert.match(mail.html, /Bedankt &amp; tot dan!/);
  assert.doesNotMatch(mail.html, /<formulier>/);
  assert.equal(mail.attachments.length, 3);
  assert.deepEqual(mail.attachments[0].content, pdf);
  assert.deepEqual(mail.attachments[1].content, jpg);
  assert.deepEqual(mail.attachments[2].content, png);
  const localTransport = nodemailer.createTransport({streamTransport:true,buffer:true});
  const mime = (await localTransport.sendMail({
    to:mail.to, from:'sender@example.invalid', replyTo:sender.replyTo, subject:mail.subject,
    text:mail.text, html:mail.html, attachments:mail.attachments,
  })).message.toString();
  assert.match(mime, /Reply-To: praktijk@example.invalid/);
  assert.equal(mime.match(/Content-Disposition: attachment/g)?.length, 3);
  assert.ok(mime.replace(/\s/g,'').includes(jpg.toString('base64')));
});

test('authorization, active assignment, current email and trusted origin protect each send', async () => {
  for (const [options, expected] of [
    [{anonymous:true},403], [{readOnly:true},403], [{noSender:true},403],
    [{denied:true},404], [{archived:true},404], [{inactive:true},404],
    [{email:'other@example.invalid'},409], [{email:''},409],
  ]) {
    const { run, calls } = route(options);
    assert.equal((await run()).status, expected, JSON.stringify(options));
    assert.equal(calls.length, 0);
  }
  const {run, calls} = route();
  assert.equal((await run(undefined, {origin:'https://elsewhere.invalid'})).status,403);
  assert.equal(calls.length,0);
});

test('checking an interrupted send only reads that staff member’s exact dossier receipt', async () => {
  const check = form => {
    for (const field of ['subject', 'body', 'expectedEmail']) form.delete(field);
    form.set('operation', 'status');
  };
  const receipt = {status:'unknown',changed_at:'2026-12-29T10:00:00Z'};
  const {run, calls, checks} = route({lookup:{data:receipt},noSender:true});
  assert.deepEqual(await run(check),{status:200,result:{status:'unknown',at:receipt.changed_at}});
  assert.deepEqual(checks, [[user.sub,id,'trace'], ['kind','record'], ['target_id',id], ['actor_id',user.sub], ['request_key',requestKey]]);
  assert.equal((await run(form=>form.set('operation','status'))).status,400);
  assert.equal((await run(form=>{check(form);form.set('operation','invalid')})).status,400);
  assert.equal((await run(form=>{check(form);form.set('requestKey','invalid')})).status,400);
  assert.equal(calls.length,0);
  for (const [options, expected] of [
    [{lookup:{data:null}},200], [{lookup:{error:{message:'unavailable'}}},503],
    [{denied:true},404], [{archived:true},404], [{readOnly:true},403], [{anonymous:true},403],
  ]) {
    const handler = route(options);
    const answer = await handler.run(check);
    assert.equal(answer.status,expected);
    if(expected===200) assert.deepEqual(answer.result,{status:'missing'});
    assert.equal(handler.calls.length,0);
  }
});

test('rejects invalid keys, extra recipients, invalid headers, body injection and empty text', async () => {
  const {run,calls} = route();
  for (const change of [
    form=>form.set('expectedEmail','other@example.invalid'),
    form=>form.set('requestKey','no-uuid'),
    form=>form.append('body','another body'),
    form=>form.append('cc','other@example.invalid'),
    form=>form.append('replyTo','other@example.invalid'),
    form=>form.set('subject','Onderwerp\r\nBcc: other@example.invalid'),
    form=>form.set('subject',' '),
    form=>form.set('subject','x'.repeat(fields.maxSubjectLength+1)),
    form=>form.set('body','a'.repeat(fields.maxBodyLength+1)),
    form=>form.set('body','\n\t   '),
    form=>form.set('body','\0'),
  ]) assert.ok((await run(change)).status>=400);
  assert.equal(calls.length,0);
});

test('rejects spoofed, unsafe, oversized and excessive attachments even without Content-Length', async () => {
  const {run, calls} = route();
  for (const bad of [
    'not a file', file('empty.pdf',''), file('fake.pdf','<script>fake</script>'),
    file('fake.pdf','%PDF-1.4\nbroken'), file('fake.png', pdf, 'image/png'),
    file('fake.jpg', pdf, 'image/jpeg'), file('wrong.pdf',pdf,'text/plain'),
    file('other.svg'), file('x\u202efile.pdf'), file('.hidden.pdf'), file('bad..name.pdf'),
    file('unsafe%0aheader.pdf'), file('unsafe\r\nheader.pdf'), file('filename.pdf',Buffer.alloc(3_000_001)),
  ]) assert.equal((await run(form=>form.append('attachments',bad))).status,422);
  assert.equal((await run(form=>{for(let i=0;i<4;i++)form.append('attachments',file());})).status,422);
  assert.equal((await run(form=>{for(let i=0;i<2;i++)form.append('attachments',file('large.pdf',Buffer.alloc(1_500_001)));})).status,422);
  assert.equal((await run(form=>form.append('attachments',file('large.pdf',Buffer.alloc(3_080_000))))).status,413);
  assert.equal((await run(undefined,{'content-length':'3400000'})).status,413);
  assert.ok(fields.recordFilesError([file('../secret.pdf')]));
  assert.equal(calls.length,0);
});

test('exactly 3 MB can be sent, a mail without attachments can be sent and delivery problems stay explicit',async()=>{
  const { run, calls } = route();
  const bytes = Buffer.concat([pdf.subarray(0,-6),Buffer.alloc(3_000_000-pdf.length,32),pdf.subarray(-6)]);
  assert.equal((await run(form=>form.append('attachments',file('limiet.pdf',bytes)))).status,200);
  assert.equal((await run()).status,200);
  assert.equal(calls[1].attachments.length,0);
  for(const status of ['sending','unknown','failed']) {
    const receipt = (await route({status}).run()).result;
    assert.equal(receipt.status,status);
    assert.match(fields.recordMailStatus(receipt),/11:00/);
  }
  const failure = await route({transportError:true}).run();
  assert.equal(failure.status,503);
  assert.doesNotMatch(failure.result.error,/confidential/);
});
