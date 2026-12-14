import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migration = name => readFileSync(new URL('../supabase/migrations/' + name + '.sql',import.meta.url),'utf8');

test('klantenoverzicht koppelt alleen echte accounts, filtert voor paginering en telt volgens de Belgische kalender', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema commerce_private;
    grant usage on schema commerce_private to service_role;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,last_sign_in_at timestamptz);
    create table profiles(id uuid primary key default gen_random_uuid(),full_name text,created_at timestamptz);
    create table user_roles(user_id uuid,role text);
    create table patients(id uuid default gen_random_uuid(),customer_user_id uuid unique,status text);
    create table orders(customer_user_id uuid,status text,total_cents int);
    grant select on user_roles,patients,orders to service_role;
    set timezone='America/Los_Angeles';
    insert into profiles(full_name,created_at) values
      ('Eigenaar',now()), ('Support',now()), ('Therapeut',now()),
      ('Ada',date_trunc('week',now() at time zone 'Europe/Brussels') at time zone 'Europe/Brussels'),
      ('Bo',(date_trunc('week',now() at time zone 'Europe/Brussels') at time zone 'Europe/Brussels')-interval '1 second'),
      ('Cam',date_trunc('month',now() at time zone 'Europe/Brussels') at time zone 'Europe/Brussels'),
      ('Dina',(date_trunc('month',now() at time zone 'Europe/Brussels') at time zone 'Europe/Brussels')-interval '1 second');
    insert into profiles(full_name,created_at) select 'Extra '||n,now()-interval '2 years' from generate_series(1,28) n;
    insert into user_roles select id,'customer' from profiles;
    insert into user_roles select id,case full_name when 'Eigenaar' then 'super_admin' when 'Support' then 'support' else 'practitioner' end
      from profiles where full_name in ('Eigenaar','Support','Therapeut');
    insert into auth.users select id,case when full_name='Ada' then 'School_%+test@example.invalid' else lower(full_name)||'@example.invalid' end,
      case when full_name<>'Dina' then now() end,case when full_name='Ada' then now() end from profiles;
    insert into patients(customer_user_id,status) select id,case full_name when 'Ada' then 'active' else 'archived' end from profiles where full_name in ('Ada','Dina');
    insert into orders select id,'paid',100 from profiles,generate_series(1,601) where full_name='Ada';
    insert into orders select id,'fulfilled',200 from profiles where full_name='Ada';
    insert into orders select id,'pending_payment',800 from profiles where full_name='Bo';
    insert into orders select id,'refunded',900 from profiles where full_name='Dina';
    insert into orders values(null,'paid',123456);
  `);
  await db.exec(migration('20260924160000_admin_customer_accounts'));
  await db.exec(migration('20261214182046_customer_account_overview'));
  const users = Object.fromEntries((await db.query('select full_name,id from profiles')).rows.map(u=>[u.full_name,u.id]));
  const query = async ({actor=users.Eigenaar,search='',period='all',confirmation='all',purchases='all',dossier='all',page=1,size=25}={}) =>
    (await db.query('select public.dashboard_customer_overview($1,$2,$3,$4,$5,$6,$7,$8) as result',
      [actor,search,period,confirmation,purchases,dossier,page,size])).rows[0].result;
  for (const role of ['anon','authenticated']) {
    await db.exec('set role '+role);
    await assert.rejects(query(),{code:'42501'});
    await assert.rejects(db.query('select * from commerce_private.customer_account_summary'),{code:'42501'});
  }
  await db.exec('set role service_role');
  await assert.rejects(db.query('select * from auth.users'),{code:'42501'});
  for(const name of ['Ada','Support','Therapeut']) await assert.rejects(query({actor:users[name]}),{code:'42501'});
  const all=await query();
  assert.equal(all.accounts,32);
  assert.equal(all.items.length,25);
  assert.equal(all.pages,2);
  const last=await query({page:999});
  assert.equal(last.page,2);
  assert.equal(last.items.length,7);
  assert.equal(new Set([...all.items,...last.items].map(x=>x.id)).size,32);
  const week=await query({period:'week'}),month=await query({period:'month'});
  assert.equal(week.total,all.week);
  assert.equal(month.total,all.month);
  assert(week.items.some(x=>x.name==='Ada') && !week.items.some(x=>x.name==='Bo'));
  assert(month.items.some(x=>x.name==='Cam') && !month.items.some(x=>x.name==='Dina'));
  for (const search of ['sCHOOL_%+tEST@','%', '_','aDA']) {
    const found=await query({search,confirmation:'confirmed',dossier:'with',purchases:'with'});
    assert.equal(found.total,1);
    const [ada]=found.items;
    assert.equal(ada.name,'Ada');
    assert(ada.confirmed && ada.lastSignIn && ada.patientId);
    assert.equal(ada.patientStatus,'active');
    assert.equal(ada.paidCount,602);
    assert.equal(ada.orderCount,602);
    assert.equal(ada.totalCents,60300);
    assert.equal(found.accounts,32);
  }
  assert.equal((await query({search:'%'})).total,1);
  assert.equal((await query({search:'_'})).total,1);
  const [dina]=(await query({confirmation:'pending',purchases:'without',dossier:'with'})).items;
  assert.equal(dina.name,'Dina');
  assert.equal(dina.lastSignIn,null);
  assert.equal(dina.patientStatus,'archived');
  assert.equal(dina.totalCents,0);
  assert.equal((await query({purchases:'without',dossier:'without'})).total,30);
  const empty=await query({search:'Bo',purchases:'with',page:2});
  assert.deepEqual(empty.items,[]);
  assert.equal(empty.page,1);
  assert.equal(empty.accounts,32);
});
