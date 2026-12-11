import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('dashboard revenue uses Brussels days, verified payments and bounded buckets', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role service_role; create role anon; create role authenticated;
    create table orders(id serial, created_at timestamptz, payment_verified_at timestamptz,
      total_cents int, currency char(3), status text);
    create table bookings(id uuid, starts_at timestamptz, status text);
    grant select on orders to service_role;
  `);
  await db.exec(
    readFileSync(new URL('../supabase/migrations/20261211140000_dashboard_revenue.sql', import.meta.url), 'utf8'),
  );
  const revenue = async (period) => (await db.query('select dashboard_revenue($1) as result', [period])).rows[0].result;
  assert.equal((await revenue('alles')).hasSales, false);
  const midnight = "((now() at time zone 'Europe/Brussels')::date - 6)::timestamp at time zone 'Europe/Brussels'";
  await db.exec(`insert into orders(created_at,payment_verified_at,total_cents,currency,status) values
    (now()-interval '4 years', ${midnight},100,'EUR','paid'),
    ((${midnight})-interval '1 second',null,200,'EUR','fulfilled'),
    (now(),null,300,'EUR','fulfilled'),(now(),null,400,'EUR','refunded'),
    (now(),null,500,'USD','paid'),(now()-interval '3 years',null,600,'EUR','paid');
    set role service_role;`);
  const week = await revenue('7d');
  assert.equal(week.buckets.length, 7);
  assert.deepEqual(
    week.buckets.map((b) => b.total),
    [100, 0, 0, 0, 0, 0, 300],
  );
  assert.equal(
    week.buckets.reduce((s, b) => s + b.count, 0),
    2,
  );
  const month = await revenue('30d');
  assert.equal(month.buckets.length, 30);
  assert.equal(
    month.buckets.reduce((s, b) => s + b.total, 0),
    600,
  );
  assert.equal((await revenue('jaar')).unit, 'month');
  const all = await revenue('alles');
  assert.equal(all.unit, 'year');
  assert.equal(
    all.buckets.reduce((s, b) => s + b.total, 0),
    1200,
  );
  for (const role of ['anon', 'authenticated']) {
    await db.exec('reset role; set role ' + role);
    await assert.rejects(revenue('alles'), /permission denied/);
  }
});
