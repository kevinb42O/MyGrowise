import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import ts from 'typescript';
import * as transfer from '../src/lib/transferMail.ts';
import * as pagination from '../src/lib/adminPagination.ts';
import { requiredAdminPermission, hasAdminPermission } from '../src/lib/adminPermissions.ts';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const route = ts.transpileModule(source('src/pages/api/admin/informatiemail.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const path = '/api/admin/informatiemail';
const origin = 'https://owner.invalid';
const owner = randomUUID(), employee = randomUUID();
const version = '2026-12-29T11:00:00.123456+00:00', changed = version.replace('456','457');
const person = (email, id = randomUUID()) => ({ id, email, full_name: 'Fictief dossier', updated_at: version });
const shared = person('  FAMILY@care.example  ', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const same = person('family@care.example');
const other = person('other+tag@care.example','ffffffff-ffff-4fff-8fff-ffffffffffff');
const archived = person('archived@care.example'), missing = person(null), malformed = person('bad address');
const pick = row => ({ id: row.id, version: row.updated_at });
const draft = { revision: 1, subject: 'Een afspraak', body: 'Eerste alinea.\n\nTweede alinea.', selection: [], review: false };
const review = { ...draft, selection: [pick(shared), pick(other)], review: true };

test('only intentionally selected, current and usable addresses count; shared mailboxes are visible', () => {
  const unusable = [null, '', '.bad@care.example', 'bad.@care.example', 'x..y@care.example', 'x@-care.example',
    'x@y@care.example', 'x@care.example,z@care.example', 'x@care.example\nBcc: other@care.example',
    'x@mygrowise.be','x@example.com','x@EXAMPLE.ORG','x@example.net','x@care.test','x@care.invalid',
    'x@care.localhost', 'a'.repeat(250) + '@care.example'].map(email => person(email));
  const all = [shared, same, other, ...unusable];
  const initial = transfer.transferContacts(all, []);
  assert.equal(initial.unique, 2);
  assert.equal(initial.rows.some(r => r.picked), false);
  assert.deepEqual(initial.rows.filter(r => r.shared).map(r => r.id), [shared.id, same.id]);
  assert.equal(initial.rows[0].email, 'FAMILY@care.example');
  assert.equal(initial.rows[0].key, initial.rows[1].key);
  assert.equal(initial.rows.slice(3).some(r => r.usable), false);
  const selection = [pick(shared), { id: other.id, version: changed }, pick(archived), ...unusable.map(pick)];
  const result = transfer.transferContacts(all, selection);
  assert.equal(result.stale, selection.length - 1);
  assert.deepEqual(result.rows.filter(r => r.picked).map(r => r.id), [shared.id]);
});

test('input limits, required review choices, unique IDs, header safety and field minimization', () => {
  const { readTransferInput, subjectLimit, bodyLimit } = transfer;
  assert.deepEqual(readTransferInput(draft), draft);
  const limit = { ...review, subject: 's'.repeat(subjectLimit), body: 'b'.repeat(bodyLimit) };
  assert.deepEqual(readTransferInput(limit), limit);
  assert.deepEqual(readTransferInput({ ...review, subject:'  Een afspraak  ', actor: employee, send: true,
    selection: review.selection.map(s => ({ ...s, email: 'ignored@care.example', name: 'Ignored' })) }), review);
  for (const bad of [null, false, [], {}, ...[
    { revision: 0 }, { revision: 1.5 }, { revision: '1' }, { revision: Number.MAX_SAFE_INTEGER + 1 },
    { subject: null }, { subject: ' ' }, { subject: 'x\nBcc: y' }, { subject: 'x\u2028y' },
    { subject: limit.subject + 'x' }, { body: limit.body + 'x' }, { body: '\n\t' }, { body: 'x\0y' },
    { body: [] }, { review: 'true' }, { review: null }, { selection: {} }, { selection: [] },
    { selection: [null] }, { selection: [pick(other), pick(other)] }, { selection: [{ id: other.id }] },
    { selection: [{ id: 'bad', version }] }, { selection: [{ id: shared.id, version: 'not a date' }] },
  ].map(patch => ({ ...review, ...patch }))]) assert.equal(readTransferInput(bad), null);
});

test('preview has the appointment action, escaped text, paragraphs and one personal signature', () => {
  const preview = transfer.transferMessage('Afspraak & <info>', 'Regel één.\nRegel twee.\n\n<script>test</script>');
  const link = 'https://www.mygrowise.be/account/begeleiding';
  assert.ok(preview.text.includes('Bekijk mijn afspraken\n' + link));
  assert.ok(preview.html.includes('href="' + link + '"'));
  assert.ok(preview.text.includes('Regel één.\nRegel twee.\n\n<script>test</script>'));
  assert.match(preview.html, /Regel één\.<br>Regel twee\./);
  assert.match(preview.html, /Afspraak &amp; &lt;info&gt;/);
  assert.match(preview.html, /&lt;script&gt;test&lt;\/script&gt;/);
  assert.doesNotMatch(preview.html, /<script>/);
  for (const content of [preview.text, preview.html]) assert.equal(content.match(/Virginie van MyGrowise/g)?.length, 1);
});

// Only expose the local DB operations needed to read the directory and save one draft.
// The real handler, input helpers, pagination and SQL execute without any SMTP, fetch or queue client.
function endpoint(query, options = {}) {
  const calls = [];
  const db = {
    from(table) { assert.equal(table, 'patients'); return this; },
    select(columns) { assert.equal(columns, 'id,full_name,email,updated_at'); return this; },
    eq(column, value) { assert.deepEqual([column,value], ['status','active']); return this; },
    order(column) { assert.equal(column,'id'); return this; },
    async range(start, end) {
      calls.push(start);
      if (options.failPage === start) return { error: { message:'private lookup error' } };
      const data = await query(`select id,full_name,email,
        to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"+00:00"') updated_at
        from patients where status='active' order by id limit $1 offset $2`, [end-start+1,start]);
      return { data, error: null };
    },
    async rpc(name, params) {
      assert.equal(name, 'save_transfer_mail_draft');
      calls.push(name);
      await options.beforeSave?.();
      if (options.failure) return options.failure;
      try {
        const data = await save(query, params.p_actor, {
          revision:params.p_revision, subject:params.p_subject, body:params.p_body,
          selection:params.p_selection, review:params.p_review,
        });
        return { data, error: null };
      } catch (error) { return { data: null, error }; }
    },
  };
  const modules = {
    adminAuth: { isTrustedFormOrigin: request => request.headers.get('origin') === origin },
    'supabase/server': { getSupabaseAdmin: () => db },
    transferMail: transfer, adminPagination: pagination,
  };
  const api = {};
  runInNewContext(route, { exports: api, Response, require(key) {
    const mod = modules[key.split('/lib/')[1]];
    assert.ok(mod, 'Unexpected dependency ' + key);
    return mod;
  }});
  const post = async (input, config = {}) => {
    const request = new Request(origin + path, { method:'POST',
      headers: { origin: config.origin || origin, 'content-type': config.type || 'application/json; charset=utf-8' },
      body: typeof input === 'string' ? input : JSON.stringify(input) });
    const adminUser = config.guest ? undefined : { sub: owner, roles:config.roles || ['super_admin'] };
    const response = await api.POST({ locals:{ adminUser }, request });
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    return { status: response.status, json: await response.json() };
  };
  return { post, calls };
}

async function save(query, actor, input) {
  const rows = await query('select public.save_transfer_mail_draft($1,$2,$3,$4,$5,$6) revision',
    [actor,input.revision,input.subject,input.body,JSON.stringify(input.selection),input.review]);
  return rows[0].revision;
}

test('admin endpoint rejects untrusted, unauthorized and malformed requests before a database read', async () => {
  const permission = requiredAdminPermission(path,'POST');
  assert.ok(permission && hasAdminPermission(['super_admin'],permission));
  assert.equal(requiredAdminPermission('/admin/mail/informatiemail','GET'),permission);
  const {post,calls} = endpoint();
  for (const role of ['practitioner','employee','support','customer']) {
    assert.equal(hasAdminPermission([role],permission),false);
    assert.equal((await post(review, {roles:[role]})).status,403);
  }
  assert.equal((await post(review,{guest:true})).status,403);
  assert.equal((await post(review,{origin:'https://other.invalid'})).status,403);
  assert.equal((await post(review,{type:'text/plain'})).status,415);
  for(const input of ['{',null,{...draft,review:true},{...review,subject:'\r\n'}]) assert.equal((await post(input)).status,400);
  assert.deepEqual(calls,[]);
});

test('save and review one draft in isolated PostgreSQL', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const query = async (sql, params = []) => (await db.query(sql,params)).rows;
  await db.exec(`
    create role public_probe;
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table user_roles(user_id uuid, role text, primary key(user_id,role));
    create table patients(id uuid primary key default gen_random_uuid(), full_name text, email text,
      status text default 'active', updated_at timestamptz not null default now());
    create table security_audit_log(id bigint generated always as identity primary key,
      actor_user_id uuid, action text, object_type text, object_id text, metadata jsonb);
    grant select,update on patients,user_roles to service_role;
    grant select on security_audit_log to service_role;
    -- Simulate inherited grants to verify the migration restricts them.
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant execute on functions to anon,authenticated;
  `);
  await db.exec(source('supabase/migrations/20261229160100_transfer_mail_draft.sql'));
  await query("insert into user_roles values ($1,'super_admin'),($2,'employee')",[owner,employee]);
  for (const row of [shared,same,other,missing,archived,malformed]) {
    await query('insert into patients(id,full_name,email,status,updated_at) values ($1,$2,$3,$4,$5)',
      [row.id,row.full_name,row.email,row===archived?'archived':'active',version]);
  }
  // The chosen contact with the highest ID sits beyond the first directory page.
  await db.exec("insert into patients(full_name) select 'Demo' from generate_series(1,500)");
  const state = async () => (await query('select * from transfer_mail_draft'))[0];
  const logs = () => query('select actor_user_id,action,object_type,object_id,metadata from security_audit_log order by id');
  const denied = {code:'42501'};

  await t.test('RLS and least privilege; even service_role needs the RPC and a current owner', async () => {
    const security = await query("select relrowsecurity from pg_class where oid='public.transfer_mail_draft'::regclass");
    assert.equal(security[0].relrowsecurity,true);
    for(const role of ['public_probe','anon','authenticated','service_role']){
      await db.exec('set role ' + role);
      for(const sql of ['insert into transfer_mail_draft default values',"update transfer_mail_draft set revision=2",'delete from transfer_mail_draft']){
        await assert.rejects(query(sql),denied);
      }
      if(role==='service_role')continue;
      await assert.rejects(state(),denied);
      await assert.rejects(save(query,owner,draft),denied);
    }
    for (const actor of [employee,randomUUID(),null]) await assert.rejects(save(query,actor,draft),{message:'forbidden'});
    const initial = await state();
    assert.equal(initial.revision,1);
    assert.deepEqual(initial.selection,[]);
    assert.equal(initial.reviewed_at,null);
    assert.equal(initial.reviewed_by,null);
    assert.match(initial.body,/I-Transform/);
    assert.deepEqual(await logs(),[]);
  });

  await t.test('SQL rejects invalid drafts, missing, archived and superseded contacts and duplicate normalized addresses', async () => {
    for(const patch of [{review:true},{review:null},{selection:null},{selection:{}},{subject:' '},{body:' \n'}]){
      await assert.rejects(save(query,owner,{...draft,...patch}),{message:'invalid_draft'});
    }
    for(const patch of [{subject:'a\nb'},{subject:'s'.repeat(151)},{body:'b'.repeat(4001)}]){
      await assert.rejects(save(query,owner,{...draft,...patch}),{code:'23514'});
    }
    for(const rows of [[missing],[archived],[malformed],[shared,same],[other,other],[person('none@care.example')],
      [{...other,updated_at:changed}]]) {
      await assert.rejects(save(query,owner,{...review,selection:rows.map(pick)}),{message:'stale_selection'});
    }
    await assert.rejects(save(query,owner,{...review,selection:[{id:'not-a-uuid',version}]}),{code:'22P02'});
    await assert.rejects(save(query,owner,{...review,selection:[{id:other.id,version:'not-a-date'}]}),{code:'22007'});
    assert.equal((await state()).revision,1);
    assert.deepEqual(await logs(),[]);
  });

  const selectedDraft = {...review,review:false};
  await t.test('API compares every current page and never accepts browser-supplied recipient overrides', async () => {
    const {post,calls} = endpoint(query);
    for (const rows of [[shared,same],[archived],[missing],[malformed],[{...other,updated_at:changed}]]) {
      const result = await post({...selectedDraft,selection:rows.map(row=>({...pick(row),email:'override@care.example'}))});
      assert.equal(result.status,409);
    }
    for (const selection of [[pick(other),{id:other.id.toUpperCase(),version}],[{id:other.id,version:'1'}]]) {
      assert.ok([400,409].includes((await post({...selectedDraft,selection})).status));
    }
    assert.equal(calls.includes('save_transfer_mail_draft'),false);
    assert.ok(calls.includes(500));
    for (const fault of [{ failPage:500 }, {failure:{error:{message:'private save error'}}}, {failure:{data:1}}]){
      const result = await endpoint(query,fault).post(selectedDraft);
      assert.equal(result.status,503);
      assert.doesNotMatch(JSON.stringify(result.json),/private|@|Fictief/);
    }
    assert.deepEqual(await logs(),[]);
  });

  await t.test('a last-moment change or archive between preview and write invalidates the whole list', async () => {
    for (const sql of ["update patients set updated_at=updated_at+interval '1 microsecond' where id=$1",
      "update patients set status='archived' where id=$1"]) {
      const {post,calls} = endpoint(query,{beforeSave:()=>query(sql,[other.id])});
      assert.equal((await post(selectedDraft)).status,409);
      assert.deepEqual(calls,[0,500,'save_transfer_mail_draft']);
      assert.equal((await state()).revision,1);
      await query("update patients set updated_at=$2,status='active' where id=$1",[other.id,version]);
    }
    assert.deepEqual(await logs(),[]);
  });

  await t.test('one competing save wins, old approvals cannot send, normal edits still work', async () => {
    const {post} = endpoint(query);
    // PGlite serializes statements. Both callers use the same previously displayed revision.
    const writes = await Promise.all([post(draft),post({...draft,subject:'Andere versie'})]);
    assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);
    assert.deepEqual(writes.find(r=>r.status===200).json,{revision:2,reviewed:false});
    assert.equal((await state()).reviewed_at,null);
    assert.equal((await post({...review,revision:2})).status,409);
    assert.equal((await state()).revision,2);
    const second = await post({...selectedDraft,revision:2,send:true,actor:employee,
      selection:[...review.selection].reverse().map(s=>({...s,email:'ignored@care.example'}))});
    assert.deepEqual(second,{status:200,json:{revision:3,reviewed:false}});
    const saved = await state();
    assert.equal(saved.reviewed_by,null);
    assert.equal(saved.reviewed_at,null);
    assert.deepEqual(saved.selection,review.selection);
    assert.equal(saved.body,review.body);
    assert.equal((await post({...selectedDraft,revision:2})).status,409);
    assert.deepEqual(await state(),saved);
    assert.equal((await post({...draft,revision:3,body:'Herwerkt',selection:[pick(shared)]})).status,200);
    const edited = await state();
    assert.equal(edited.reviewed_at,null);
    assert.equal(edited.reviewed_by,null);
    assert.equal(edited.revision,4);
    assert.deepEqual(edited.selection,[pick(shared)]);
    assert.deepEqual(await logs(),['saved','saved','saved'].map((action,i)=>({
      actor_user_id:owner,action:'transfer_mail.'+action,object_type:'transfer_mail',object_id:'draft',
      metadata:{revision:i+2,selected:[0,2,1][i]},
    })));
    // No mail tables or worker procedures exist in this isolated DB.
    assert.deepEqual(await query("select tablename from pg_tables where schemaname='public' and tablename like '%mail%'"),
      [{tablename:'transfer_mail_draft'}]);
  });
});
