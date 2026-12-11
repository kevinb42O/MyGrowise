import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migration = (name) => readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');
const actor = '11111111-1111-4111-8111-111111111111';

test('Wise confirmation grants access and records payment only once', async () => {
  await import('./ebook-purchase-isolated-db.mjs');
});

test('recurring costs enforce the displayed period and revision under lock', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table profiles(id uuid primary key);
    create table user_roles(user_id uuid, role text);
    create table security_audit_log(actor_user_id uuid, action text, object_type text, object_id text,
      request_id uuid, request_path text, before_snapshot jsonb, after_snapshot jsonb, metadata jsonb);
    create function is_admin() returns boolean language sql as 'select false';
    create function set_updated_at() returns trigger language plpgsql as $$
      begin new.updated_at = now(); return new; end; $$;
    insert into profiles values ('${actor}');
    insert into user_roles values ('${actor}', 'super_admin');
  `);
  await db.exec(migration('20260924201000_admin_recurring_costs.sql'));
  await db.exec(`
    update admin_recurring_costs set next_due_on='2090-01-31';
    insert into admin_recurring_cost_payments(recurring_cost_id, amount_cents, currency, next_due_on)
      select id, amount_cents, currency, next_due_on from admin_recurring_costs;
  `);
  await db.exec(migration('20261211112241_dashboard_payment_replay_guard.sql'));
  const one = async (sql) => (await db.query(sql)).rows[0];
  const current = () =>
    one('select id, next_due_on::text as due, updated_at::text as revision from admin_recurring_costs');
  const pay = (v, user = actor) =>
    db.query('select * from mark_admin_recurring_cost_paid($1,$2,$3,$4)', [v.id, user, v.due, v.revision]);
  const edit = (v, due = v.due) =>
    db.query("select update_admin_recurring_cost($1,$2,'Hosting',1200,1::smallint,$3,$4,$5)", [
      v.id,
      actor,
      due,
      v.due,
      v.revision,
    ]);
  const history = () =>
    one(`select count(*)::int as payments, max(paid_due_on)::text as latest,
    (select count(*)::int from security_audit_log where action='admin_recurring_cost.paid') as audits
    from admin_recurring_cost_payments where paid_due_on is not null`);
  assert.deepEqual(
    await one(`select count(*)::int as functions,
    bool_and(has_function_privilege('service_role',oid,'execute')
      and not has_function_privilege('authenticated',oid,'execute')
      and not has_function_privilege('anon',oid,'execute')) as restricted
    from pg_proc where proname in ('mark_admin_recurring_cost_paid','update_admin_recurring_cost')`),
    { functions: 2, restricted: true },
  );
  const initial = await current();
  await assert.rejects(pay(initial, initial.id), { code: '42501' });
  await assert.rejects(pay({ ...initial, revision: null }), /cost_changed/);
  await edit(initial);
  const first = await current();
  await assert.rejects(pay(initial), /cost_changed/);
  await assert.rejects(pay({ ...first, due: '2090-02-01' }), /cost_changed/);
  await db.exec(
    "alter table security_audit_log add constraint reject_paid check(action <> 'admin_recurring_cost.paid')",
  );
  await assert.rejects(pay(first), { code: '23514' });
  assert.deepEqual(await current(), first);
  assert.deepEqual(await history(), { payments: 0, latest: null, audits: 0 });
  await db.exec('alter table security_audit_log drop constraint reject_paid');
  await pay(first);
  await assert.rejects(pay(first), /cost_changed/);
  await assert.rejects(edit(first), /cost_changed/);
  const second = await current();
  assert.equal(second.due, '2090-02-28');
  await assert.rejects(edit(second, first.due), /cost_changed/);
  await assert.rejects(
    db.exec(`insert into admin_recurring_cost_payments
    (recurring_cost_id, amount_cents, currency, paid_due_on, next_due_on)
    select id, amount_cents, currency, '2090-01-31', next_due_on from admin_recurring_costs`),
    { code: '23505' },
  );
  assert.deepEqual(await history(), { payments: 1, latest: first.due, audits: 1 });
  await pay(second);
  assert.deepEqual(await history(), { payments: 2, latest: second.due, audits: 2 });
});
