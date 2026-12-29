import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migration = new URL('../supabase/migrations/20261229153500_practice_mail_receipts.sql', import.meta.url);
const email = 'client@example.invalid';
const revision = '2026-12-29T10:27:12.123456Z';
const changedRevision = '2026-12-29T10:27:12.123457Z';
const denied = { code: '42501' };

test('practice mail receipts and claim RPC in isolated Postgres', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  await db.exec(`
    create role public_probe;
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create type app_role as enum ('super_admin','practitioner','employee','support','customer');
    create type booking_status as enum ('pending','confirmed','declined','cancelled','completed','no_show');
    create table user_roles(user_id uuid, role app_role, primary key(user_id,role));
    create table patients(id uuid primary key default gen_random_uuid(), status text default 'active', email text);
    create table patient_assignments(patient_id uuid, user_id uuid, ended_at timestamptz);
    create table bookings(id uuid primary key default gen_random_uuid(), patient_id uuid, status booking_status,
      client_email text, updated_at timestamptz, no_show_billing text not null default 'unreviewed');
    grant select, update on public.user_roles, public.patients, public.patient_assignments, public.bookings to service_role;
    grant insert on public.patients, public.patient_assignments, public.bookings to service_role;
    -- Simulate inherited API grants, so omission of a revoke in the migration is observable.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  await db.exec(readFileSync(migration, 'utf8'));

  const owner = randomUUID(), otherOwner = randomUUID(), employee = randomUUID(), therapist = randomUUID();
  const support = randomUUID(), customer = randomUUID();
  for (const [actor, role] of [[owner,'super_admin'],[otherOwner,'super_admin'],[employee,'employee'],
      [therapist,'practitioner'],[support,'support'],[customer,'customer']]) {
    await query('insert into user_roles values ($1,$2)', [actor, role]);
  }
  const patient = async () => (await query('insert into patients(email) values ($1) returning id', [email]))[0].id;
  const booking = async (status = 'completed', billing = 'unreviewed') =>
    (await query('insert into bookings(status,client_email,updated_at,no_show_billing) values ($1,$2,$3,$4) returning id',
      [status,email,revision,billing]))[0].id;
  const record = (target, actor = owner) => ({ kind:'record', target, actor, key:randomUUID(), to:email });
  const payment = (target, outcome = 'completed') => ({ ...record(target), kind:'payment', revision, outcome });
  const claim = async request => (await query('select public.claim_practice_mail($1,$2,$3,$4,$5,$6,$7) as receipt',
    [request.kind, request.target, request.actor, request.key, request.to, request.revision ?? null, request.outcome ?? null]))[0].receipt;
  const finish = (id, status) => query(`update practice_mail_receipts set status=$2,changed_at=clock_timestamp()
    where id=$1 and status='sending' returning id`, [id,status]);
  const history = target => query('select * from practice_mail_receipts where target_id=$1 order by sequence_no desc', [target]);
  const replay = async (request, first, status) => {
    const result = await claim(request);
    assert.equal(result.claimed,false);
    assert.equal(result.id,first.id);
    assert.equal(result.status,status);
    assert.ok(Number.isFinite(Date.parse(result.changed_at)));
  };
  const sample = record(await patient());

  await t.test('only service_role can claim, read and record results, with no content in the receipt', async () => {
    const security = await query("select relrowsecurity from pg_class where oid='public.practice_mail_receipts'::regclass");
    assert.equal(security[0].relrowsecurity, true);
    for (const role of ['public_probe','anon','authenticated']) {
      await db.exec('set role ' + role);
      await assert.rejects(claim(sample), { ...denied, message:/permission denied for function claim_practice_mail/ });
      await assert.rejects(history(sample.target), denied);
      await assert.rejects(query('insert into practice_mail_receipts default values'), denied);
      await assert.rejects(query("update practice_mail_receipts set status='sent'"), denied);
      await assert.rejects(query('delete from practice_mail_receipts'), denied);
    }
    await db.exec('set role service_role');
    assert.equal((await query('select current_user'))[0].current_user,'service_role');
    const first = await claim(sample);
    assert.deepEqual(Object.keys(first).sort(), ['changed_at','claimed','id','status']);
    assert.equal(first.claimed,true);
    assert.equal(first.status,'sending');
    const [row] = await history(sample.target);
    assert.deepEqual(Object.keys(row).sort(), ['actor_id','changed_at','created_at','id','kind','request_key','sequence_no','status','target_id']);
    assert.equal(row.actor_id, owner);
    assert.equal(row.request_key, sample.key);
    assert.equal(row.id, first.id);
    await assert.rejects(query('update practice_mail_receipts set actor_id=$1', [therapist]), denied);
    await assert.rejects(query('delete from practice_mail_receipts'), denied);
    await assert.rejects(finish(first.id,'invalid'), { code:'23514' });
    assert.deepEqual(await finish(first.id,'sent'), [{id:first.id}]);
    assert.deepEqual(await finish(first.id,'failed'), []);
    await replay(sample,first,'sent');
  });

  // All remaining calls run under the same service role as the application, not as the table owner.
  await db.exec('set role service_role');
  await t.test('record claims recheck assignment, role, address and archive state even for replays', async () => {
    const target = await patient();
    const assigned = record(target,employee);
    await assert.rejects(claim(assigned), /mail_unavailable/);
    for (const actor of [employee,therapist,support,customer]) {
      await query('insert into patient_assignments(patient_id,user_id) values ($1,$2)', [target,actor]);
    }
    for (const actor of [support,customer,randomUUID()]) await assert.rejects(claim(record(target,actor)), /mail_unavailable/);
    for (const bad of [{to:null},{to:' '},{key:null},{actor:null}]) {
      await assert.rejects(claim({...assigned,...bad}), /invalid_mail_request/);
    }
    await assert.rejects(claim({...assigned,kind:'other'}), /mail_unavailable/);
    assert.deepEqual(await history(target), []);
    const first = await claim({...assigned,to:'  CLIENT@EXAMPLE.INVALID '});
    assert.equal(first.claimed,true);
    const clinical = record(target,therapist);
    assert.equal((await claim(clinical)).claimed,true);
    await query('update patient_assignments set ended_at=now() where user_id=$1', [employee]);
    await assert.rejects(claim(assigned), /mail_unavailable/);
    await query("update user_roles set role='support' where user_id=$1", [therapist]);
    await assert.rejects(claim(clinical), /mail_unavailable/);
    await query("update user_roles set role='practitioner' where user_id=$1", [therapist]);
    await query('update patients set email=$2 where id=$1', [target,'new@example.invalid']);
    await assert.rejects(claim(record(target)), /mail_unavailable/);
    const current = {...record(target),to:'new@example.invalid'};
    assert.equal((await claim(current)).claimed,true);
    await query("update patients set status='archived' where id=$1", [target]);
    await assert.rejects(claim(current), /mail_unavailable/);
    await assert.rejects(claim({...current,key:randomUUID()}), /mail_unavailable/);
    assert.equal((await history(target)).length,3);
  });

  await t.test('record request keys deduplicate per actor, never crossing targets or mail kinds', async () => {
    const request = record(await patient());
    const attempts = await Promise.all(Array.from({length:6}, () => claim(request)));
    assert.equal(attempts.filter(r=>r.claimed).length,1);
    assert.equal(new Set(attempts.map(r=>r.id)).size,1);
    await assert.rejects(claim({...request,target:await patient()}), /mail_conflict/);
    await assert.rejects(claim({...payment(await booking()),key:request.key}), /mail_conflict/);
    assert.equal((await claim({...request,actor:otherOwner})).claimed,true);
    assert.equal((await claim({...request,key:randomUUID()})).claimed,true);
    assert.equal((await history(request.target)).length,3);
  });

  await t.test('payment requires owner, current outcome, exact revision and current recipient', async () => {
    const request = payment(await booking());
    for (const actor of [employee,therapist,support,customer]) await assert.rejects(claim({...request,actor}), /mail_unavailable/);
    for (const bad of [{revision:changedRevision},{revision:null},{outcome:'no_show'},{outcome:null},{target:randomUUID()}]) {
      await assert.rejects(claim({...request,...bad}), /mail_unavailable/);
    }
    await query('update bookings set client_email=$2 where id=$1',[request.target,'other@example.invalid']);
    await assert.rejects(claim(request), /mail_unavailable/);
    assert.deepEqual(await history(request.target),[]);
    for (const status of ['pending','confirmed','declined','cancelled']) {
      const target = await booking(status);
      await assert.rejects(claim(payment(target,status)), /mail_unavailable/);
      await assert.rejects(claim(payment(target)), /mail_unavailable/);
    }
    const blocked = payment(await booking('no_show','not_invoiced'),'no_show');
    await assert.rejects(claim(blocked), /mail_unavailable/);
    assert.deepEqual(await history(blocked.target),[]);
    for (const billing of ['invoiced','unreviewed']) {
      assert.equal((await claim(payment(await booking('no_show',billing),'no_show'))).claimed,true);
    }
  });

  await t.test('linked appointments only accept the current address of an active dossier', async () => {
    const request = payment(await booking());
    const id = await patient();
    await query('update bookings set patient_id=$2 where id=$1',[request.target,id]);
    await query('update patients set email=$2 where id=$1',[id,'new@example.invalid']);
    await assert.rejects(claim(request), /mail_unavailable/);
    const updated = {...request,to:'new@example.invalid'};
    await query("update patients set status='archived' where id=$1",[id]);
    await assert.rejects(claim(updated), /mail_unavailable/);
    assert.deepEqual(await history(request.target),[]);
    await query("update patients set status='active' where id=$1",[id]);
    assert.equal((await claim(updated)).claimed,true);
  });

  await t.test('distinct payment keys and actors produce just one claim, even after correcting a status', async () => {
    const id = await booking();
    const requests = Array.from({length:8}, (_,i)=>({...payment(id),actor:i%2 ? owner : otherOwner}));
    // PGlite queues queries on a single backend. Also exercise the actual unique index below.
    const results = await Promise.all(requests.map(claim));
    assert.equal(results.filter(r=>r.claimed).length,1);
    assert.equal(new Set(results.map(r=>r.id)).size,1);
    assert.ok(results.every(r=>r.status==='sending'));
    const first = results.find(r=>r.claimed);
    await assert.rejects(query(`insert into practice_mail_receipts(kind,target_id,actor_id,request_key)
      values('payment',$1,$2,gen_random_uuid())`, [id,otherOwner]), {code:'23505',constraint:'practice_mail_payment_once'});
    await finish(first.id,'sent');
    await replay(payment(id),first,'sent');
    await query("update bookings set status='no_show', no_show_billing='invoiced', updated_at=$2 where id=$1", [id,changedRevision]);
    await assert.rejects(claim(requests[0]), /mail_unavailable/);
    await replay({...payment(id,'no_show'),revision:changedRevision},first,'sent');
    assert.equal((await history(id)).length,1);
  });

  await t.test('only a new key after a definitive failure may retry, an unknown result stays blocked', async () => {
    const request = payment(await booking('no_show','unreviewed'),'no_show');
    const failed = await claim(request);
    await finish(failed.id,'failed');
    await replay(request,failed,'failed');
    const retry = {...request,key:randomUUID()};
    const attempt = await claim(retry);
    assert.equal(attempt.claimed,true);
    assert.notEqual(attempt.id,failed.id);
    await finish(attempt.id,'unknown');
    await replay(retry,attempt,'unknown');
    await replay({...retry,key:randomUUID(),actor:otherOwner},attempt,'unknown');
    assert.deepEqual((await history(request.target)).map(r=>r.status),['unknown','failed']);
  });
});
