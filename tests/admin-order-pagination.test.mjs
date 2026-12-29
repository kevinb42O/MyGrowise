import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = readFileSync(new URL('../supabase/migrations/20261229115133_admin_order_pagination.sql', import.meta.url), 'utf8');
test('Bestellingen filtert vóór paginering, behoudt de totalen en controleert de rol', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table profiles(id uuid primary key, full_name text);
    create table user_roles(user_id uuid default gen_random_uuid(),role text);
    insert into user_roles(role) values('super_admin'),('support'),('employee'),('practitioner'),('customer');
    create table commerce_buyers(id uuid primary key,email text);
    create type order_status as enum ('draft','pending_payment','paid','fulfilled','disputed','refunded');
    create table orders(
      id uuid primary key,customer_user_id uuid,buyer_id uuid,status order_status,total_cents int default 1000,
      currency char(3) default 'EUR',provider text,provider_reference text,created_at timestamptz,
      payment_claimed_at timestamptz,payment_verified_at timestamptz
    );
    create table order_items(id uuid primary key default gen_random_uuid(),order_id uuid,product_title text,created_at timestamptz default now());
    create index on order_items(order_id);
    grant select on profiles,user_roles,commerce_buyers,orders,order_items to service_role;
    insert into profiles values(gen_random_uuid(),'Test Klant');
    insert into commerce_buyers values(gen_random_uuid(),'gast@example.invalid');
    insert into orders(id,status,provider,provider_reference,created_at)
      select ('00000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,'paid','stripe','Kaart-'||i,
        now() - i * interval '1 minute' from generate_series(1,2500) i;
    insert into order_items(order_id,product_title) select id,'Aanbod' from orders;
    insert into orders(id,status,provider,provider_reference,payment_claimed_at,created_at,buyer_id) values
      ('11111111-0000-4000-8000-0000abcdef01','pending_payment','wise_manual','MG-WISE-01','2026-03-02','2026-03-01',null),
      ('11111111-0000-4000-8000-0000abcdef02','pending_payment','wise_manual','MG-WISE-02','2026-03-01','2026-03-01',null),
      ('11111111-0000-4000-8000-0000abcdef03','pending_payment','wise_manual','MG-WISE-03',null,'2026-04-04',null),
      ('11111111-0000-4000-8000-0000abcdef04','fulfilled','stripe','Kaart-xyz',null,'2000-01-01',(select id from commerce_buyers)),
      ('11111111-0000-4000-8000-0000abcdef05','disputed','stripe','Kaart-abc',null,'2000-01-02',null);
    update orders set customer_user_id=(select id from profiles) where provider_reference='MG-WISE-01';
    insert into order_items(order_id,product_title) values
      ('11111111-0000-4000-8000-0000abcdef04','Profiel A'),('11111111-0000-4000-8000-0000abcdef04','Profiel B');
  `);
  await db.exec(sql);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261229120958_order_combination_search.sql',import.meta.url),'utf8'));
  const roles = Object.fromEntries((await db.query('select * from user_roles')).rows.map(r => [r.role,r.user_id]));
  const search = async (term='',status='all',page=1,role='super_admin') =>
    (await db.query('select dashboard_order_overview($1,$2,$3,$4,25) as result', [roles[role],term,status,page])).rows[0].result;
  for (const role of ['anon','authenticated']) {
    await db.exec('set role ' + role);
    await assert.rejects(search(), {code:'42501'});
  }
  await db.exec('set role service_role');
  for (const role of ['employee','practitioner','customer']) await assert.rejects(search('','all',1,role), {code:'42501'});
  const first = await search();
  assert.equal(first.items.length,25);
  assert.deepEqual(first.counts,{orders:2505,transfers:3,reported:2,paid:2501});
  assert.equal(first.pages,101);
  assert.deepEqual(first.items.slice(0,3).map(i=>i.reference), ['MG-WISE-02','MG-WISE-01','MG-WISE-03']);
  for (const [status,total] of Object.entries({transfers:3,reported:2,pending:1,paid:2501,other:1})) {
    const filtered = await search('',status,1,'support');
    assert.equal(filtered.total,total);
    assert.deepEqual(filtered.counts, first.counts);
  }
  for(const term of ['ABCDEF04','#abcdef04',' #ABCDEF04 ','Kaart-xyz','gast@example.invalid','Profiel']) {
    const found = await search(term,'all',999);
    assert.equal(found.total,1);
    assert.equal(found.page,1);
    assert.equal(found.items[0].productTitles.length,2);
  }
  assert.equal((await search('MG-WISE-01')).items[0].customerName, 'Test Klant');
  assert.equal((await search('test klant')).total,1);
  const copied = (await search('#abcdef04')).items[0].productTitles.join(', ');
  assert.equal((await search(copied)).total,1);
  assert.equal((await search(copied,'pending')).total,0);
  assert.equal((await search('Profiel A, onbekend')).total,0);
  assert.equal((await search('Profiel','pending')).total,0);
  assert.equal((await search('%')).total,0);
  const last = await search('','all',999);
  assert.equal(last.page,101);
  assert.equal(last.items.length,5);
  assert.equal(last.items.at(-1).reference, 'Kaart-xyz');
  const next = await search('Aanbod','paid',2);
  assert.equal(next.total,2500);
  assert.equal(next.items[0].reference,'Kaart-26');
  t.diagnostic('2505 fictieve bestellingen, ' + first.items.length + ' rijen op pagina 1, ' + JSON.stringify(first).length + ' tekens JSON.');
});
