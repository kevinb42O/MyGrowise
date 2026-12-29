import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const migration = name => readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');
test('booking mail safety in isolated PostgreSQL', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const rows = async (sql, args=[]) => (await db.query(sql, args)).rows;
  const one = async (...args) => (await rows(...args))[0];
  const initial = migration('20261018160435_practice_appointment_management.sql');
  const retry = migration('20261117152000_agenda_booking_changes.sql');
  const reminders = migration('20261118100000_preserve_future_booking_reminders.sql');
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create table patients(id uuid primary key default gen_random_uuid(), status text default 'active', email text);
    create table practitioners(id uuid primary key default gen_random_uuid(), user_id uuid);
    create table bookings(id uuid primary key default gen_random_uuid(), patient_id uuid, practitioner_id uuid, customer_user_id uuid,
      client_email text, status text default 'confirmed', starts_at timestamptz default now()+interval '5 days',
      ends_at timestamptz default now()+interval '5 days 1 hour');
    create table user_preferences(user_id uuid, booking_reminder_enabled boolean);
    create table security_audit_log(actor_user_id uuid, action text, object_type text, object_id text);
    create function public.is_practice_manager(uuid) returns boolean language sql as $$select true;$$;
    grant all on all tables in schema public to service_role;
    ${initial.slice(initial.indexOf('create table public.booking_mail_jobs'), initial.indexOf('create function public.enqueue_booking_mail'))}
    alter table booking_mail_jobs drop constraint booking_mail_jobs_kind_check;
    alter table booking_mail_jobs add column scheduled_for timestamptz not null default now();
    ${retry.slice(retry.indexOf('alter table public.booking_mail_jobs drop constraint'), retry.indexOf('create function public.booking_mail_is_current'))}
    ${reminders.slice(0,reminders.indexOf('-- Restore only'))}
    ${retry.slice(retry.indexOf('create or replace function public.retry_booking_mail'), retry.indexOf('end; $$;',retry.indexOf('create or replace function public.retry_booking_mail'))+8)}
  `);
  await db.exec(migration('20261229160000_booking_mail_safety.sql'));
  const acl = await one(`select has_function_privilege('anon','booking_mail_disposition(booking_mail_jobs)','execute') as anon,
    has_function_privilege('authenticated','booking_mail_disposition(booking_mail_jobs)','execute') as auth`);
  assert.deepEqual(acl, {anon:false, auth:false});
  await db.exec('set role service_role');
  const email = 'test+agenda@example.invalid';
  const client = async () => (await one('insert into patients(email) values($1) returning id',[email])).id;
  const booking = async patient => (await one('insert into bookings(patient_id,client_email) values($1,$2) returning id',[patient,email])).id;
  const job = async (target, kind='confirmation', address=email) => (await one(`insert into booking_mail_jobs(booking_id,recipient,kind,event_key,payload)
    select id,$2,$3,gen_random_uuid()::text,jsonb_build_object('startsAt',starts_at,'endsAt',ends_at) from bookings where id=$1 returning id`,
    [target,address,kind])).id;
  const state = id => one(`select status, last_error, booking_mail_disposition(j) as decision, booking_mail_is_current(id) as eligible
    from booking_mail_jobs j where id=$1`, [id]);
  const claim = id => rows('select id, lease_token from claim_booking_mail(4,$1)', [id]);
  const resend = id => one('select retry_booking_mail($1,$2) as id',[randomUUID(),id]);

  await t.test('changed, missing, archived and misdirected addresses cannot be claimed or manually resent', async () => {
    for (const patch of [`email='new@example.invalid'`, 'email=null', "status='archived'"]) {
      const patient = await client(), id = await booking(patient), msg = await job(id, 'reminder');
      await rows('update patients set '+patch+' where id=$1',[patient]);
      assert.deepEqual(await claim(id), []);
      assert.deepEqual(await state(msg), {status:'failed',last_error:'recipient_changed',decision:'recipient_changed',eligible:false});
      await assert.rejects(resend(msg), /mail_superseded/);
      await rows("update booking_mail_jobs set status='pending' where id=$1",[msg]);
      assert.deepEqual(await claim(id), []);
    }
    const standalone = await booking(null);
    const msg = await job(standalone, 'confirmation', 'other@example.invalid');
    assert.deepEqual(await claim(standalone), []);
    assert.equal((await state(msg)).last_error, 'recipient_changed');
  });

  await t.test('rechecks after claim, and holds a timed-out lease for review even on the first attempt', async () => {
    const patient = await client(), id = await booking(patient), msg = await job(id);
    assert.equal((await claim(id))[0].id, msg);
    assert.equal((await state(msg)).decision, 'ready');
    await rows("update patients set email='new@example.invalid' where id=$1", [patient]);
    assert.equal((await state(msg)).decision, 'recipient_changed');
    await rows("update booking_mail_jobs set lease_until=now()-interval '1 second' where id=$1",[msg]);
    assert.deepEqual(await claim(id), []);
    assert.deepEqual(await state(msg), {status:'failed',last_error:'lease_expired',decision:'unconfirmed',eligible:false});
    await rows('update patients set email=$2 where id=$1',[patient,email]);
    await assert.rejects(resend(msg), /mail_superseded/);
    await rows("update booking_mail_jobs set status='pending' where id=$1",[msg]);
    assert.deepEqual(await claim(id), []);
    assert.equal((await state(msg)).decision,'unconfirmed');
  });

  await t.test('future reminders remain scheduled alongside confirmations and obsolete jobs cannot be retried', async () => {
    const id = await booking(null), msg = await job(id), reminder = await job(id,'reminder');
    await rows("update booking_mail_jobs set scheduled_for=now()+interval '2 days',next_attempt_at=now()+interval '2 days' where id=$1",[reminder]);
    assert.equal((await state(reminder)).decision,'scheduled');
    await assert.rejects(resend(reminder), /mail_superseded/);
    assert.deepEqual((await claim(id)).map(row=>row.id),[msg]);
    assert.equal((await state(reminder)).status,'pending');
    await rows("update booking_mail_jobs set status='sent', sent_at=now(), lease_token=null, lease_until=null where id=$1",[msg]);
    const fresh = await resend(msg);
    assert.notEqual(fresh.id,msg);
    assert.deepEqual((await claim(id)).map(row=>row.id),[fresh.id]);
    await rows("update bookings set status='completed' where id=$1",[id]);
    assert.equal((await state(msg)).decision,'obsolete');
    await assert.rejects(resend(msg), /mail_superseded/);
    assert.deepEqual(await claim(id),[]);
    assert.equal((await state(reminder)).status,'superseded');
  });

  await t.test('expired reminders and duplicate simultaneous leases stay out of the queue', async () => {
    const id = await booking(null), msg = await job(id,'reminder');
    await rows("update booking_mail_jobs set scheduled_for=now()-interval '16 minutes' where id=$1",[msg]);
    assert.deepEqual(await claim(id),[]);
    assert.equal((await state(msg)).status,'superseded');
    await job(id);
    await job(id,'rescheduled');
    assert.equal((await claim(id)).length,1);
    assert.equal((await claim(id)).length,0);
  });
});
