import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('search respects customer views and treats email wildcard characters literally', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const sql = (name) => readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table profiles(id uuid primary key default gen_random_uuid(), full_name text, created_at timestamptz default now());
    create table auth.users(id uuid, email text);
    create table user_roles(user_id uuid, role text);
    create table patients(customer_user_id uuid);
    insert into profiles(full_name) values ('Anna'),('Anke'),('Andries'),('Angel');
    insert into auth.users select id, lower(full_name)||'_test@example.invalid' from profiles;
    insert into user_roles select id,'customer' from profiles;
    insert into user_roles select id,'support' from profiles where full_name='Angel';
    insert into patients select id from profiles where full_name='Anke';
  `);
  await db.exec(sql('20260924160000_admin_customer_accounts.sql'));
  await db.exec(
    sql('20260925050000_link_existing_customers_to_patient_records.sql').split(
      'grant select on public.patient_customer_candidates to service_role;',
    )[0] + 'grant select on public.patient_customer_candidates to service_role;',
  );
  await db.exec(sql('20261211113226_dashboard_customer_search.sql'));
  await db.exec('set role service_role');
  const names = async (fn, term) =>
    (await db.query('select full_name from ' + fn + '($1) order by full_name', [term])).rows.map((r) => r.full_name);
  const customers = 'search_dashboard_customers';
  const unlinked = 'search_unlinked_customer_accounts';
  assert.deepEqual(await names(customers, 'AN'), ['Andries', 'Anke', 'Anna']);
  assert.deepEqual(await names(unlinked, 'an'), ['Andries', 'Anna']);
  assert.deepEqual(await names(unlinked, 'A_test@'), ['Anna']);
  assert.deepEqual(await names(unlinked, '%'), []);
  assert.deepEqual(await names(customers, '_'), []);
  await db.exec('reset role; set role authenticated');
  await assert.rejects(names(unlinked, 'an'), { code: '42501' });
  await assert.rejects(names(customers, 'an'), { code: '42501' });
});
