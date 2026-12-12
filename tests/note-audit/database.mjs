// Only use in the isolated audit copy. No network or production configuration.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { PGlite } = createRequire(import.meta.url)('@electric-sql/pglite');
export const author = '11111111-1111-4111-8111-111111111111';
export const patient = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const migration = (name) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');
export async function initialize(db = new PGlite()) {
  const base = migration('20260924180000_client_records');
  const routine = (name) => {
    const start = base.indexOf('create function public.' + name + '(');
    return base.slice(start, base.indexOf('$$;', base.indexOf('as $$', start)) + 3);
  };
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table profiles(id uuid primary key); create table user_roles(user_id uuid,role text);
    create table bookings(id uuid primary key,starts_at timestamptz);
    create table security_audit_log(actor_user_id uuid,action text,object_type text,object_id text,request_id uuid,request_path text,metadata jsonb);
    create function set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at=now();return new;end; $$;`);
  await db.exec(base.slice(0, base.indexOf('create function public.create_patient_record(')));
  await db.exec(routine('create_patient_note'));
  await db.exec(routine('append_patient_note_version'));
  await db.exec(migration('20261118193000_patient_note_formatting'));
  await db.exec(migration('20261212173449_patient_note_receipts'));
  await db.query('insert into profiles values($1)', [author]);
  await db.query("insert into user_roles values($1,'super_admin')", [author]);
  await db.query("insert into patients(id,full_name) values($1,'Synthetisch')", [patient]);
  return db;
}
export async function rows(sql, args = []) {
  const db = await (globalThis.__noteAuditDb ??= initialize());
  return (await db.query(sql, args)).rows;
}
export function getSupabaseAdmin() {
  return {
    from(name) {
      if (name !== 'patient_notes') throw Error('Unexpected table ' + name);
      return {
        select: () => ({
          eq: (_, id) => ({
            maybeSingle: async () => ({
              data: (await rows('select * from patient_notes where id=$1', [id]))[0],
            }),
          }),
        }),
      };
    },
    async rpc(name, args) {
      if (name !== 'save_patient_note_once')
        throw Error('Unexpected RPC ' + name);
      const params = Object.keys(args)
        .map((key, i) => key + ' => $' + (i + 1))
        .join(',');
      const values = Object.values(args).map((value) =>
        typeof value === 'object' && value !== null ? JSON.stringify(value) : value,
      );
      const [result] = await rows('select ' + name + '(' + params + ') as data', values);
      return result;
    },
  };
}
