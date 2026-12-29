// Actual migration SQL in an isolated PostgreSQL runtime, with synthetic jobs only.
// PGLITE_MODULE=/absolute/path/to/pglite/dist/index.cjs node tests/admin-mail-isolated-db.mjs
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();
try {
 await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create table support_mail_jobs(id uuid primary key,kind text,status text,attempts int,created_at timestamptz,sent_at timestamptz,next_attempt_at timestamptz,lease_until timestamptz,last_error text);
 create table commerce_mail_jobs(id uuid primary key,event text,status text,attempts int,created_at timestamptz,sent_at timestamptz,next_attempt_at timestamptz,lease_until timestamptz,last_error text);
 create table booking_mail_jobs(id uuid primary key,kind text,status text,attempts int,created_at timestamptz,sent_at timestamptz,next_attempt_at timestamptz,lease_until timestamptz,last_error text);
 create table website_mail_jobs(id uuid primary key,kind text,status text,attempts int,created_at timestamptz,sent_at timestamptz,next_attempt_at timestamptz,lease_until timestamptz);
 grant select on support_mail_jobs,commerce_mail_jobs,booking_mail_jobs,website_mail_jobs to service_role;`);
 const stamp='2026-11-18T10:00:00Z';
 const insert=async(table,n,{kind='confirmation',status='sent',date=stamp,error=null}={})=>{
  const id=`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const key=table==='commerce_mail_jobs'?'event':'kind';
  await db.query(`insert into ${table}(id,${key},status,attempts,created_at,sent_at${table!=='website_mail_jobs'?',last_error':''}) values($1,$2,$3,1,$4,$5${table!=='website_mail_jobs'?',$6':''})`,[id,kind,status,stamp,date,...(table!=='website_mail_jobs'?[error]:[])]);
  return id;
 };
 await insert('support_mail_jobs',1,{error:'smtp://private-user@secret.invalid'});
 await insert('support_mail_jobs',2,{date:null});
 await insert('commerce_mail_jobs',1,{kind:'paid'});
 await insert('commerce_mail_jobs',2,{error:'delivery_access_inactive'});
 await insert('commerce_mail_jobs',3,{date:null});
 await insert('booking_mail_jobs',1);
 await insert('booking_mail_jobs',2,{status:'suppressed'});
 await insert('booking_mail_jobs',3,{status:'superseded'});
 await insert('booking_mail_jobs',4,{status:'pending'});
 await insert('booking_mail_jobs',5,{status:'sending'});
 await insert('website_mail_jobs',1,{kind:'contact'});
 await insert('website_mail_jobs',2,{kind:'purchase_access'});
 await db.exec(readFileSync(new URL('../supabase/migrations/20261118130000_website_mail_delivery_outcome.sql',import.meta.url),'utf8'));
 const skipped=await insert('website_mail_jobs',3,{kind:'purchase_access',date:null});
 await db.query("update website_mail_jobs set delivery_outcome='skipped' where id=$1",[skipped]);
 const missing=await insert('website_mail_jobs',4,{kind:'contact',date:null});
 await db.query("update website_mail_jobs set delivery_outcome='sent' where id=$1",[missing]);
 await db.exec(readFileSync(new URL('../supabase/migrations/20261118150000_admin_mail_overview.sql',import.meta.url),'utf8'));
 const all=(await db.query('select * from admin_mail_overview')).rows;
 assert.equal(all.length,14);
 assert.equal(all.filter(row=>row.display_status==='sent').length,4);
 assert.equal(all.filter(row=>row.display_status==='unconfirmed').length,6);
 assert.equal(all.filter(row=>row.display_status==='pending').length,1);
 assert.equal(all.filter(row=>row.display_status==='sending').length,1);
 assert.equal(new Set(all.map(row=>row.queue+row.id)).size,14);
 const fields=Object.keys(all[0]);
 for(const field of ['payload','recipient','last_error','lease_token','delivery_outcome'])assert.ok(!fields.includes(field));
 assert.ok(!JSON.stringify(all).includes('secret.invalid'));
 assert.equal(all.find(row=>row.queue==='support_mail_jobs'&&row.id.endsWith('000001')).diagnosis_code,'unknown_error');
 assert.equal(all.find(row=>row.queue==='commerce_mail_jobs'&&row.id.endsWith('000002')).completion_outcome,'skipped');
 assert.equal(all.find(row=>row.queue==='website_mail_jobs'&&row.id.endsWith('000002')).completion_outcome,'unconfirmed');
 const counts=(await db.query('select * from admin_mail_counts()')).rows;
 assert.equal(counts.reduce((sum,row)=>sum+Number(row.total),0),12,'suppressed and superseded jobs do not enter active history totals');
 for(const row of counts)assert.equal(Number(row.total),all.filter(job=>job.queue===row.queue&&job.display_status===row.status).length);
 // Add identity sources used by the recipient projection, without real records.
 await db.exec(`create schema auth;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
 create table public.profiles(id uuid primary key,full_name text);
 create table public.support_conversations(id uuid primary key,guest_email text,guest_name text,customer_user_id uuid);
 create table public.commerce_buyers(id uuid primary key,email text,first_name text,last_name text,created_at timestamptz);
 create table public.orders(id uuid primary key,buyer_id uuid,contact_snapshot jsonb,created_at timestamptz default now());
 alter table support_mail_jobs add column conversation_id uuid;
 alter table commerce_mail_jobs add column order_id uuid,add column target text default 'customer';
 alter table booking_mail_jobs add column recipient text default 'noor@example.invalid',add column payload jsonb default '{"name":"Noor Voorbeeld"}';
 alter table website_mail_jobs add column payload jsonb default '{"name":"Mila Voorbeeld","email":"mila@example.invalid","private_link":"SECRET-NOT-EXPOSED"}';
 grant usage on schema auth to service_role;
 grant select on profiles,support_conversations,commerce_buyers,orders to service_role;
 insert into auth.users values('00000000-0000-4000-8000-000000000101','account@example.invalid','{"full_name":"Account Naam"}');
 insert into profiles values('00000000-0000-4000-8000-000000000101','Account Cliënt');
 insert into support_conversations values('00000000-0000-4000-8000-000000000102','gast@example.invalid','Gast Cliënt',null),('00000000-0000-4000-8000-000000000103',null,null,'00000000-0000-4000-8000-000000000101');
 update support_mail_jobs set conversation_id=case when id::text like '%000001' then '00000000-0000-4000-8000-000000000102'::uuid else '00000000-0000-4000-8000-000000000103'::uuid end;
 insert into commerce_buyers values('00000000-0000-4000-8000-000000000201','mila@example.invalid','Mila','Voorbeeld',now());
 insert into orders(id,buyer_id,contact_snapshot) values('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000201','{"email":"bestelling@example.invalid","first_name":"Bestel","last_name":"Cliënt"}');
 update commerce_mail_jobs set order_id='00000000-0000-4000-8000-000000000202';
 update commerce_mail_jobs set target='team' where id::text like '%000003';`);
 await db.exec(readFileSync(new URL('../supabase/migrations/20261118180000_admin_mail_recipients.sql',import.meta.url),'utf8'));
 let recipients=(await db.query('select * from admin_mail_overview')).rows;
 const find=(queue,n)=>recipients.find(row=>row.queue===queue&&row.id.endsWith(String(n).padStart(6,'0')));
 assert.equal(find('support_mail_jobs',1).recipient_email,'gast@example.invalid');
 assert.equal(find('support_mail_jobs',1).recipient_name,'Gast Cliënt');
 assert.equal(find('support_mail_jobs',2).recipient_email,'account@example.invalid');
 assert.equal(find('support_mail_jobs',2).recipient_name,'Account Cliënt');
 assert.equal(find('commerce_mail_jobs',1).recipient_email,'bestelling@example.invalid');
 assert.equal(find('commerce_mail_jobs',1).recipient_name,'Bestel Cliënt');
 assert.equal(find('commerce_mail_jobs',3).recipient_email,'info@mygrowise.be');
 assert.equal(find('commerce_mail_jobs',3).recipient_name,'MyGrowise-team');
 assert.equal(find('commerce_mail_jobs',3).client_name,'Bestel Cliënt');
 assert.equal(find('booking_mail_jobs',1).recipient_email,'noor@example.invalid');
 assert.equal(find('booking_mail_jobs',1).recipient_name,'Noor Voorbeeld');
 assert.equal(find('website_mail_jobs',1).recipient_email,'info@mygrowise.be');
 assert.equal(find('website_mail_jobs',1).client_name,'Mila Voorbeeld');
 assert.equal(find('website_mail_jobs',2).recipient_email,'mila@example.invalid');
 assert.equal(find('website_mail_jobs',2).recipient_name,'Mila Voorbeeld');
 assert.ok(!JSON.stringify(recipients).includes('SECRET-NOT-EXPOSED'));
 await db.exec("update support_mail_jobs set recipient_email_snapshot='destijds@example.invalid',recipient_name_snapshot='Historische Cliënt',client_name_snapshot='Historische Cliënt' where id::text like '%000001'; update support_conversations set guest_email='gewijzigd@example.invalid';");
 recipients=(await db.query('select * from admin_mail_overview')).rows;
 assert.equal(find('support_mail_jobs',1).recipient_email,'destijds@example.invalid');
 assert.equal(find('support_mail_jobs',1).recipient_name,'Historische Cliënt');
 assert.equal(find('support_mail_jobs',1).recipient_source,'snapshot');
 assert.equal(recipients.length,14);
 // Identical UUIDs in the two target tables must still resolve to distinct names by kind.
 const target='00000000-0000-4000-8000-000000000301';
 const deleted='00000000-0000-4000-8000-000000000302';
 await db.exec(`create table public.patients(id uuid primary key,full_name text,email text);
 create table public.bookings(id uuid primary key,client_name text,client_email text);
 grant select on public.patients,public.bookings to service_role;
 insert into patients values('${target}','Dossier Voorbeeld','dossier@private.invalid');
 insert into bookings values('${target}','Afspraak Voorbeeld','afspraak@private.invalid');`);
 await db.exec(readFileSync(new URL('../supabase/migrations/20261229153500_practice_mail_receipts.sql',import.meta.url),'utf8'));
 const receipts=[];
 for(const [kind,status,display,age=0,targetId=target] of [
  ['record','sent','sent'],['payment','sent','sent'],['record','sending','sending'],
  ['record','sending','unconfirmed',180],['record','unknown','unconfirmed'],
  ['record','failed','failed'],['payment','failed','failed',60,deleted],
 ]){
  const {rows:[row]}=await db.query(`insert into public.practice_mail_receipts(kind,status,target_id,actor_id,request_key,created_at,changed_at)
    values($1,$2,$3,gen_random_uuid(),gen_random_uuid(),now()-interval '1 hour',now()-$4::int * interval '1 second') returning id,changed_at`,[kind,status,targetId,age]);
  receipts.push({...row,kind,status,display,targetId});
 }
 await insert('booking_mail_jobs',6,{status:'failed',error:'lease_expired',date:null});
 await insert('booking_mail_jobs',7,{status:'failed',error:'recipient_changed',date:null});
 await db.exec(readFileSync(new URL('../supabase/migrations/20261229160200_practice_mail_history.sql',import.meta.url),'utf8'));
 const previous=recipients;
 recipients=(await db.query('select * from admin_mail_overview')).rows;
 assert.equal(recipients.length,previous.length+2+receipts.length);
 for(const row of previous){
  const current=recipients.find(item=>item.queue===row.queue&&item.id===row.id);
  assert.deepEqual(current,{...row,practice_target:null});
 }
 assert.equal(find('booking_mail_jobs',6).diagnosis_code,'lease_expired');
 assert.equal(find('booking_mail_jobs',7).diagnosis_code,'recipient_changed');
 const manual=recipients.filter(row=>row.queue==='practice_mail_receipts');
 assert.equal(manual.length,receipts.length);
 for(const {id,kind,status,display,targetId,changed_at} of receipts){
  const row=manual.find(item=>item.id===id);
  assert.equal(row.kind,kind);assert.equal(row.status,status);assert.equal(row.display_status,display);
  assert.equal(row.attempts,1);assert.equal(row.next_attempt_at,null);assert.equal(row.diagnosis_code,null);
  assert.equal(row.recipient_source,'manual');assert.equal(row.client_name,null);assert.equal(row.recipient_email,null);
  assert.equal(row.practice_target,targetId===deleted?null:target);
  assert.equal(row.recipient_name,targetId===deleted?null:kind==='payment'?'Afspraak Voorbeeld':'Dossier Voorbeeld');
  assert.deepEqual(row.sent_at,status==='sent'?changed_at:null);
  assert.equal(row.completion_outcome,status==='sent'?'sent':null);
  assert.deepEqual(row.lease_until,status==='sending'?new Date(changed_at.getTime()+120000):null);
 }
 for(const field of ['actor_id','request_key','target_id','payload','last_error'])assert.ok(!Object.hasOwn(manual[0],field));
 assert.doesNotMatch(JSON.stringify(recipients),/private\.invalid|secret\.invalid|SECRET-NOT-EXPOSED/);
 const combined=(await db.query('select * from admin_mail_counts()')).rows;
 assert.equal(combined.reduce((sum,row)=>sum+Number(row.total),0),12+2+receipts.length);
 for(const row of combined)assert.equal(Number(row.total),recipients.filter(job=>job.queue===row.queue&&job.display_status===row.status).length);
 for(const role of ['anon','authenticated']){
  await db.exec(`set role ${role}`);
  await assert.rejects(db.query('select * from public.admin_mail_overview'),/permission denied/);
  await assert.rejects(db.query('select * from public.admin_mail_counts()'),/permission denied/);
  await assert.rejects(db.query("select * from public.admin_support_mail_identity('00000000-0000-4000-8000-000000000102')"),/permission denied/);
  await db.exec('reset role');
 }
 await db.exec('set role service_role');
 assert.equal((await db.query('select * from public.admin_mail_overview')).rows.length,recipients.length);
 assert.equal((await db.query('select * from public.admin_mail_counts()')).rows.length,combined.length);
 await assert.rejects(db.query("update public.admin_mail_overview set attempts=0"),/permission denied|not automatically updatable|cannot update view/);
 await db.exec('reset role');
 console.log('PASS actual migration SQL: combined history, manual targets and uncertainty, booking diagnostics, snapshots, private fields and server-only privileges.');
} finally {await db.close();}
