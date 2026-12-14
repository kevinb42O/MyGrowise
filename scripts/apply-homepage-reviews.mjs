// Register only the review migration. Other work in progress may have pending migrations.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const apply = process.argv.includes('--apply');
const version = '20261214170000';
const name = 'homepage_reviews';
const sql = readFileSync(new URL('../supabase/migrations/' + version + '_' + name + '.sql', import.meta.url), 'utf8');
if (!process.env.SUPABASE_DB_URL) throw new Error('SUPABASE_DB_URL ontbreekt.');
const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, connectionTimeoutMillis: 10000 });
try {
  await db.connect();
  await db.query("begin; set local lock_timeout = '4s'; set local statement_timeout = '20s'");
  await db.query("select pg_advisory_xact_lock(hashtext('mygrowise-homepage-reviews'))");
  const existing = await db.query('select statements from supabase_migrations.schema_migrations where version=$1', [version]);
  if (existing.rowCount) {
    assert.deepEqual(existing.rows[0].statements, [sql], 'De geregistreerde migratie wijkt af.');
  } else {
    await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,name,statements) values ($1,$2,$3::text[])',
      [version, name, [sql]]);
  }

  const permissions = await db.query(`
    select r.role_name, c.relrowsecurity,
      has_table_privilege(r.role_name, c.oid, 'SELECT,INSERT,UPDATE,DELETE') as table_access,
      has_function_privilege(r.role_name, 'public.homepage_review_page(integer)', 'EXECUTE') as can_read,
      has_function_privilege(r.role_name, 'public.submit_homepage_review(text,text,text,integer,text)', 'EXECUTE') as can_submit,
      has_function_privilege(r.role_name, 'public.withdraw_homepage_review(text)', 'EXECUTE') as can_withdraw
    from pg_class c cross join (values ('anon'), ('authenticated'), ('service_role')) r(role_name)
    where c.oid = 'public.homepage_reviews'::regclass
  `);
  assert.equal(permissions.rowCount, 3);
  for (const row of permissions.rows) {
    assert.equal(row.relrowsecurity, true);
    for (const field of ['table_access', 'can_read', 'can_submit', 'can_withdraw']) {
      assert.equal(row[field], row.role_name === 'service_role', field);
    }
  }
  await db.query('set local role service_role');
  const result = await db.query("select (public.homepage_review_page(0)->>'total')::int as total");
  assert.ok(Number.isInteger(result.rows[0].total));
  await db.query('reset role');
  if (apply && !existing.rowCount) await db.query("notify pgrst, 'reload schema'");
  await db.query(apply ? 'commit' : 'rollback');
  console.log(version, existing.rowCount ? 'Reeds geregistreerd en gecontroleerd.' :
    apply ? 'Toegepast, geregistreerd en gecontroleerd.' : 'Gecontroleerd en teruggedraaid.');
} catch (error) {
  await db.query('rollback').catch(() => {});
  console.error('Controle van de reviewmigratie mislukt.', error.code || error.name);
  process.exitCode = 1;
} finally {
  await db.end();
}
