import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {oneLine,validAddress,cleanHtml,asText} from '../src/lib/mailbox/validation.ts';
import {requiredAdminPermission,hasAdminPermission} from '../src/lib/adminPermissions.ts';
import {mailApi,MailValidationError} from '../src/lib/mailbox/types.ts';

test('Mail composer permits correction after rejection before dispatch, but not after an ambiguous failure',async t=>{
  const mock=t.mock.method(globalThis,'fetch');
  for(const [status,reason] of [[401,/opnieuw aan/],[403,/geen toegang/],[413,/te groot/]]){
    mock.mock.mockImplementationOnce(async()=>new Response('rejected',{status}));
    await assert.rejects(mailApi(new FormData()),e=>e instanceof MailValidationError&&reason.test(e.message));
  }
  mock.mock.mockImplementationOnce(async()=>new Response('gateway timeout',{status:504}));
  await assert.rejects(mailApi(new FormData()),e=>!(e instanceof MailValidationError));
});

test('Mailbox access is confined to the owner',()=>{
  for(const path of ['/admin/mailbox','/api/admin/mailbox'])for(const method of ['GET','POST']){
    const permission=requiredAdminPermission(path,method);
    assert.ok(permission);
    assert.ok(hasAdminPermission(['super_admin'],permission));
    for(const role of ['support','employee','practitioner','customer'])assert.ok(!hasAdminPermission([role],permission));
  }
});
test('Only explicit mail formatting survives. No remote images, unsafe links, header breaks or additional recipients',()=>{
  assert.equal(cleanHtml('<script>run()</script><p style="display:none">Afspraak <strong>morgen</strong></p><img src="https://tracking.invalid/">'),'<p>Afspraak <strong>morgen</strong></p>');
  const html=cleanHtml('<a href="javascript:foo">geen</a><a href="//server.invalid">geen</a><a href="https://example.test/" onclick="no()">open</a>');
  assert.doesNotMatch(html,/javascript|server.invalid|onclick/);
  assert.match(asText(html),/open \(https:\/\/example.test\/\)/);
  assert.equal(asText(cleanHtml('<p>Hallo &amp; welkom</p><p>Dag<br>Lea</p>')),'Hallo & welkom\nDag\nLea');
  for(const bad of ['a@example.test,b@example.test','<a@example.test>','a@example.test\nBcc: other@example.test','a@b','a@b.c\r','a;b@mail.nl'])assert.equal(validAddress(bad),false);
  assert.equal(validAddress('lea+boeken@example.be'),true);
  assert.equal(oneLine('hello\r\ncc: email',150),false);
});

test('Personal templates and single-use sending in isolated Postgres',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key);`);
  await db.exec(await readFile('supabase/migrations/20261229172000_mailbox.sql','utf8'));
  const actor=randomUUID();
  await db.query('insert into auth.users values ($1)',[actor]);
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    for(const table of ['mailbox_actions','mailbox_templates']){
      await assert.rejects(db.exec('select * from '+table),{code:'42501'});
      await assert.rejects(db.exec('delete from '+table),{code:'42501'});
      await assert.rejects(db.exec('insert into '+table+' default values'),{code:'42501'});
    }
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  const template=await db.query("insert into mailbox_templates(actor,name,subject,html) values($1,'Naam','Dag','<p>Dag!</p>') returning id",[actor]);
  assert.equal(template.rows.length,1);
  const claim=(key,kind)=>db.query("insert into mailbox_actions(actor,request_key,kind,previous_draft) values ($1,$2,$3,'drafts:71:7')",[actor,key,kind]);
  const key=randomUUID();
  await claim(key,'send');
  await assert.rejects(claim(key,'send'),{code:'23505'});
  await assert.rejects(claim(randomUUID(),'draft'),{code:'23505'});
  await db.exec("update mailbox_actions set status='unknown'");
  await assert.rejects(claim(randomUUID(),'send'),{code:'23505'});
  await db.exec("update mailbox_actions set status='failed'");
  await claim(randomUUID(),'send');
  await db.exec("update mailbox_actions set status='sent' where status='sending'");
  await assert.rejects(claim(randomUUID(),'send'),{code:'23505'});
});
