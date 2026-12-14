import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const sql = name => readFileSync(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');

test('client records and accounts – reviewed links in both directions',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema commerce_private;
    grant usage on schema commerce_private to service_role;
    create table profiles(id uuid primary key default gen_random_uuid(), full_name text,created_at timestamptz default now());
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,last_sign_in_at timestamptz);
    create table user_roles(user_id uuid,role text);
    create table patients(id uuid primary key default gen_random_uuid(),full_name text,email text,customer_user_id uuid unique,status text default 'active',created_by uuid);
    create table bookings(id uuid default gen_random_uuid(),patient_id uuid,customer_user_id uuid,practitioner_id uuid,status text);
    create table practitioners(id uuid default gen_random_uuid(),user_id uuid);
    create table patient_assignments(patient_id uuid,user_id uuid,assigned_by uuid,ended_at timestamptz);
    create unique index active_assignment on patient_assignments(patient_id,user_id) where ended_at is null;
    create table security_audit_log(actor_user_id uuid,action text,object_type text,object_id text,request_id uuid,request_path text,metadata jsonb);
    grant select,update,insert on all tables in schema public to service_role;
    insert into profiles(full_name) values ('Owner'),('Staff'),('Ada'),('Ben'),('Clara'),('David'),('Ella'),('Frank');
    insert into user_roles select id,case full_name when 'Owner' then 'super_admin' when 'Staff' then 'employee' else 'customer' end from profiles;
    insert into auth.users select id,lower(full_name)||'@example.invalid',case when full_name<>'Frank' then now() end,null from profiles;
    insert into patients(full_name,email,status) values
      ('Ada','ADA@example.invalid','active'),('Ben Oud','oud@example.invalid','active'),
      ('Clara','clara@example.invalid','archived'),('Naamloos',null,'active'),('F','f@example.invalid','active');
    insert into patients(full_name,email) select 'Extra '||i,'t_%'||i||'@example.invalid' from generate_series(1,11)i;
    insert into practitioners(user_id) select id from profiles where full_name='Staff';
    insert into bookings(patient_id,status) select id,'confirmed' from patients where full_name='Ada';
    insert into bookings(customer_user_id,practitioner_id,status)
      select p.id,pr.id,'confirmed' from profiles p,practitioners pr where full_name in ('Ada','David');
  `);
  await db.exec(sql('20260924160000_admin_customer_accounts'));
  await db.exec(sql('20261214182046_customer_account_overview'));
  await db.exec(sql('20261117170000_practice_workflow_fixes').split('with repaired as')[0]);
  await db.exec(sql('20261214183835_customer_record_links'));
  const all=async(q,args=[])=>(await db.query(q,args)).rows;
  const ids=async table=>Object.fromEntries((await all('select id,full_name from '+table)).map(r=>[r.full_name,r.id]));
  const a=await ids('profiles'),r=await ids('patients');
  const choices=async(kind,id,term='',page=1,actor=a.Owner)=>(await all('select dashboard_record_choices($1,$2,$3,$4,$5) as data',[actor,kind,id,term,page]))[0].data;
  const account=(id,term='',page=1)=>choices('account',id,term,page);
  const review=async(account,record,{actor=a.Owner,create=record===null,assignee=null,verified=true,email=null}={})=>
    (await all('select confirm_customer_record($1,$2,$3,$4,$5,$6,$7,null) as result',[actor,account,record,create,assignee,verified,email]))[0].result;
  for (const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(account(a.Ada),{code:'42501'});
    await assert.rejects(review({},null),{code:'42501'});
    await assert.rejects(all('select * from commerce_private.link_identities'),{code:'42501'});
  }
  await db.exec('set role service_role');
  const ada=await account(a.Ada);
  await t.test('automatic suggestions, restricted roles, literal private search and paging',async()=>{
    assert.equal(ada.hasExact,true);
    assert.deepEqual(ada.items,[(await choices('record',r.Ada)).source]);
    assert.deepEqual((await choices('record',r.Ada)).items,[ada.source]);
    assert.equal((await account(a.Ada,'_%')).total,11);
    assert.equal((await account(a.Ada,'_%',2)).items.length,1);
    assert.equal((await choices('record',r.Ada,'STAFF')).total,0);
    for(const actor of [a.Ada,a.Staff]){
      await assert.rejects(choices('account',a.Ada,'',1,actor),/not_allowed/);
      await assert.rejects(review(ada.source,ada.items[0],{actor}),/not_allowed/);
    }
    await assert.rejects(review(ada.source,null),/potential_patient_match/);
    await assert.rejects(review(ada.source,ada.items[0],{verified:false}),/review_required/);
    await assert.rejects(review(ada.source,{...ada.items[0],name:'Verouderd'}),/identity_changed/);
  });
  await t.test('one link, earlier appointments on both sides, clinician access, no replay',async()=>{
    assert.equal(await review(ada.source,ada.items[0]),r.Ada);
    assert.equal((await choices('record',r.Ada)).linked.id,a.Ada);
    assert.equal((await account(a.Ada)).linked.id,r.Ada);
    await assert.rejects(review(ada.source,ada.items[0]),/identity_changed/);
    assert.equal((await all('select * from bookings where patient_id=$1 and customer_user_id=$2',[r.Ada,a.Ada])).length,2);
    assert.equal((await all('select * from patient_assignments where patient_id=$1',[r.Ada])).length,1);
    assert.equal((await account(a.Ben,'Ada')).total,0);
  });
  await t.test('different identities require extra verification, preserve original contact details',async()=>{
    const ben=await choices('record',r['Ben Oud'],'BEN@');
    const customer=ben.items[0];
    for(const email of [null,'','oud@example.invalid']) await assert.rejects(review(customer,ben.source,{email}),/identity_check_required/);
    assert.equal(await review(customer,ben.source,{email:'BEN@example.invalid'}),ben.source.id);
    assert.equal((await account(a.Ben)).linked.email,'oud@example.invalid');
    const frank=await account(a.Frank,'Naamloos');
    await assert.rejects(review(frank.source,frank.items[0],{email:frank.source.email}),/identity_check_required/);
  });
  await t.test('archived records cannot be linked or duplicated',async()=>{
    const clara=await account(a.Clara);
    assert(clara.items[0].archived);
    await assert.rejects(review(clara.source,clara.items[0]),/patient_archived/);
    await assert.rejects(review(clara.source,null),/potential_patient_match/);
  });
  await t.test('creating from account copies identity, assigns once, logs without contacts',async()=>{
    const david=(await account(a.David)).source;
    await assert.rejects(review(david,null,{assignee:a.Ada}),/invalid_assignee/);
    const id=await review(david,null,{assignee:a.Staff});
    assert.equal((await account(a.David)).linked.email,david.email);
    assert.equal((await choices('record',id)).source.name,'David');
    assert.equal((await all('select * from patient_assignments where patient_id=$1',[id])).length,1);
    await assert.rejects(review(david,null),/identity_changed/);
    const log=await all('select * from security_audit_log');
    assert.equal(log.length,3);
    assert(log.some(e=>e.metadata.extra_check));
    assert(!JSON.stringify(log).includes('@'));
  });
  await t.test('a conflicting appointment rolls back the link and audit',async()=>{
    await all('insert into bookings(patient_id,customer_user_id) values ($1,$2)',[r.Ada,a.Ella]);
    const ella=await account(a.Ella,'Naamloos');
    await assert.rejects(review(ella.source,ella.items[0],{email:ella.source.email}),/booking_patient_mismatch/);
    assert.equal((await account(a.Ella)).source.partner,null);
    assert.equal((await all('select * from security_audit_log')).length,3);
  });
  await t.test('a matching address already in another linked record cannot be duplicated',async()=>{
    await all('update patients set email=$1 where id=$2',['frank@example.invalid',r['Ben Oud']]);
    const frank=await account(a.Frank);
    assert.equal(frank.taken,true);
    assert.equal(frank.items.length,0);
    await assert.rejects(review(frank.source,null),/potential_patient_match/);
  });
});
