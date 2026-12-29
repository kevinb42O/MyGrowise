// Local, isolated PostgreSQL only. No transport, live database or real contacts.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';

const migration=name=>readFileSync(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
const owner=randomUUID(),employee=randomUUID();
const version='2026-12-29T12:00:00.123456Z';
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const pick=n=>({id:id(n),version});
const contacts=Array.from({length:13},(_,i)=>pick(i+1));
const email=n=>'synthetic'+n+'@care.example';
const denied={code:'42501'};

test('one-off transfer delivery through restricted RPCs in isolated PostgreSQL',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const rows=async(sql,params=[])=>(await db.query(sql,params)).rows;
  const rpc=async(name,...args)=>(await rows('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args))[0].result;
  const start=(selection=contacts,revision=1,actor=owner)=>rpc('start_transfer_mail',actor,revision,' Reviewed subject ',' Reviewed body ',JSON.stringify(selection));
  const status=()=>rpc('transfer_mail_status');
  const claim=()=>rpc('claim_transfer_mail');
  const finish=(token,outcome)=>rpc('finish_transfer_mail',token,outcome);
  const retry=(rev,actor=owner)=>rpc('retry_transfer_mail',actor,rev);
  const draft=async()=>(await rows('select * from transfer_mail_draft'))[0];
  const logs=()=>rows('select action,metadata,actor_user_id from security_audit_log order by id');
  const admin=async sql=>{await db.exec('reset role');try{return await db.exec(sql);}finally{await db.exec('set role service_role');}};
  const recipient=async n=>(await status()).recipients.find(r=>r.patient_id===id(n));

  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; create role public_probe;
    create table user_roles(user_id uuid,role text,primary key(user_id,role));
    create table patients(id uuid primary key,full_name text,email text,status text default 'active',updated_at timestamptz not null);
    create table security_audit_log(id bigint generated always as identity primary key,
      actor_user_id uuid,action text,object_type text,object_id text,metadata jsonb);
    grant select on security_audit_log to service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
  `);
  await db.exec(migration('20261229160100_transfer_mail_draft'));
  await db.exec(migration('20261229170000_transfer_mail_delivery'));
  await rows("insert into user_roles values ($1,'super_admin'),($2,'employee')",[owner,employee]);
  for(let n=1;n<=14;n++){
    await rows("insert into patients(id,full_name,email,updated_at) values ($1,'Synthetic Person',$2,$3)",
      [id(n),n===14?'  '+email(1).toUpperCase()+' ':n===5?' '+email(n)+' ':email(n),version]);
  }

  await t.test('no direct queue access and only service_role can call the five RPCs',async()=>{
    const tables=['transfer_mail_delivery','transfer_mail_recipients'];
    for(const table of tables){
      assert.equal((await rows('select relrowsecurity from pg_class where oid=$1::regclass',[table]))[0].relrowsecurity,true);
    }
    for(const role of ['public_probe','anon','authenticated','service_role']){
      await db.exec('set role '+role);
      for(const table of tables){
        for(const sql of ['select * from '+table,'insert into '+table+' default values','delete from '+table,'truncate '+table]){
          await assert.rejects(rows(sql),denied);
        }
      }
      await assert.rejects(rows("update transfer_mail_recipients set status='pending'"),denied);
      await assert.rejects(rows('update transfer_mail_delivery set revision=1'),denied);
      if(role==='service_role')continue;
      for(const call of [start,status,claim,()=>finish(randomUUID(),'sent'),()=>retry(1)])await assert.rejects(call(),denied);
    }
    assert.equal(await status(),null);assert.equal(await claim(),null);
    assert.equal(await finish(randomUUID(),'sent'),false);
    await assert.rejects(retry(1),{message:'stale_draft'});
    for(const actor of [null,employee,randomUUID()]){
      await assert.rejects(start(contacts,1,actor),{message:'forbidden'});
      await assert.rejects(retry(1,actor),{message:'forbidden'});
    }
  });

  await t.test('eligibility, duplicate address, stale revision, patient edits and audit errors roll back the whole start',async()=>{
    await assert.rejects(start([],1),{message:'invalid_draft'});
    await assert.rejects(start(contacts,10),{message:'stale_draft'});
    for(const selection of [[pick(1),pick(1)],[pick(1),pick(14)],[pick(50)],[{id:id(2),version:'2026-12-29T12:00:00.123455Z'}]]){
      await assert.rejects(start(selection),{message:'stale_selection'});
    }
    for(const invalid of ['a@example.org','bad..name@care.example','bad@-domain.example','no-address','test@mygrowise.be','demo@care.invalid']){
      await admin("update patients set email='"+invalid+"' where id='"+id(14)+"'");
      await assert.rejects(start([pick(1),pick(14)]),{message:'stale_selection'});
    }
    await admin("alter table security_audit_log add constraint simulate_failure check(action<>'transfer_mail.started')");
    await assert.rejects(start(),{code:'23514'});
    await admin('alter table security_audit_log drop constraint simulate_failure');
    assert.equal((await draft()).revision,1);assert.deepEqual(await logs(),[]);
    assert.equal(await status(),null);assert.equal(await claim(),null);
  });

  await t.test('only one start can win and every subsequent edit or start is blocked',async()=>{
    // PGlite serializes statements. Both calls carry the same displayed revision.
    const input=contacts.map(c=>({...c,email:'override@care.example',full_name:'Synthetic Person'}));
    const results=await Promise.allSettled([start(input),start(input)]);
    assert.deepEqual(results.filter(r=>r.status==='fulfilled').map(r=>r.value),[2]);
    assert.equal(results.find(r=>r.status==='rejected').reason.message,'stale_draft');
    await assert.rejects(start(contacts,2),{message:'transfer_started'});
    const saved=await draft();
    for(const review of [false,true]){
      await assert.rejects(rpc('save_transfer_mail_draft',owner,2,'Changed','Changed',JSON.stringify([pick(1)]),review),{message:'transfer_started'});
    }
    await assert.rejects(admin('delete from transfer_mail_draft'),{message:'transfer_started'});
    assert.deepEqual(await draft(),saved);assert.deepEqual(saved.selection,contacts);assert.equal(saved.reviewed_by,owner);
    const current=await status();
    assert.equal(current.revision,2);assert.ok(Date.parse(current.started_at));
    assert.deepEqual(current.recipients.map(r=>r.patient_id),contacts.map(c=>c.id));
    for(const row of current.recipients){
      assert.deepEqual(Object.keys(row).sort(),['address_changed','changed_at','patient_id','status']);
      assert.equal(row.address_changed,false);assert.equal(row.status,'pending');assert.ok(Date.parse(row.changed_at));
    }
    await db.exec('reset role');
    const stored=await rows("select *,encode(address_fingerprint,'hex') as digest from transfer_mail_recipients order by patient_id");
    assert.equal(stored[4].digest,createHash('sha256').update(email(5)).digest('hex'));
    assert.doesNotMatch(JSON.stringify([current,stored,saved]),/@|Synthetic Person/);
    await assert.rejects(rows('insert into transfer_mail_recipients(patient_id,patient_version,address_fingerprint) select gen_random_uuid(),patient_version,address_fingerprint from transfer_mail_recipients limit 1'),{code:'23505'});
    await db.exec('set role service_role');
  });

  const claimed=new Map();
  await t.test('skip stale, archived, missing and address-only changes, then claim once with a fresh token',async()=>{
    await admin(`update patients set updated_at=updated_at+interval '1 microsecond' where id='${id(1)}';
      update patients set status='archived' where id='${id(2)}';
      update patients set email='different@care.example' where id='${id(3)}';
      delete from patients where id='${id(4)}';`);
    for(const n of [1,2,3,4])assert.equal((await recipient(n)).address_changed,true);
    const jobs=await Promise.all(Array.from({length:8},()=>claim()));
    assert.equal(new Set(jobs.map(j=>j.claim_id)).size,8);
    for(const n of [1,2,3,4])assert.equal((await recipient(n)).status,'skipped');
    for(let n=5;n<=12;n++){
      const job=jobs.find(j=>j.patient_id===id(n));
      assert.ok(job.claim_id);
      assert.deepEqual(job,{patient_id:id(n),recipient:email(n),claim_id:job.claim_id,subject:'Reviewed subject',body:'Reviewed body'});
      claimed.set(n,job.claim_id);
      assert.equal((await recipient(n)).status,'sending');
    }
    assert.equal((await recipient(13)).status,'pending');
    assert.doesNotMatch(JSON.stringify(await status()),/@|claim_id|fingerprint|Reviewed|Synthetic Person/);
  });

  await t.test('accept one terminal result per claim; a lost acknowledgement stays uncertain',async()=>{
    for(const invalid of [null,'skipped','pending','sending','bad'])assert.equal(await finish(claimed.get(5),invalid),false);
    for(const [n,outcome] of [[5,'sent'],[6,'unknown'],[7,'failed'],[8,'failed'],[9,'failed'],[10,'failed']]){
      assert.equal(await finish(claimed.get(n),outcome),true);
      assert.equal(await finish(claimed.get(n),'failed'),false);
      assert.equal((await recipient(n)).status,outcome);
    }
    await admin(`update transfer_mail_recipients set changed_at=now()-interval '6 minutes' where patient_id='${id(11)}';
      update patients set updated_at=updated_at+interval '1 second' where id='${id(8)}';
      update patients set email='changed@care.example' where id='${id(9)}';
      update patients set status='archived' where id='${id(10)}';`);
    for(const n of [8,9,10])assert.equal((await recipient(n)).address_changed,true);
    assert.equal((await recipient(11)).status,'unknown');
    assert.equal(await finish(claimed.get(11),'failed'),false);
    assert.equal((await recipient(11)).status,'unknown');
    assert.equal((await recipient(12)).status,'sending');
  });

  await t.test('reject retries while any pending or unexpired sending jobs remain',async()=>{
    assert.equal(await finish(claimed.get(12),'sent'),true);
    assert.equal((await recipient(13)).status,'pending');
    await assert.rejects(retry(2),{message:'stale_draft'});
    const last=await claim();assert.equal(last.patient_id,id(13));
    assert.equal((await recipient(13)).status,'sending');
    await assert.rejects(retry(2),{message:'stale_draft'});
    assert.equal((await status()).revision,2);assert.equal((await recipient(7)).status,'failed');
    assert.equal(await finish(last.claim_id,'sent'),true);assert.equal(await claim(),null);
  });

  await t.test('only an owner may requeue current failures once per revision, with no draft unlock',async()=>{
    const before=await status(),frozen=await draft();
    await assert.rejects(retry(2,employee),{message:'forbidden'});
    await assert.rejects(retry(1),{message:'stale_draft'});
    await admin("alter table security_audit_log add constraint simulate_failure check(action<>'transfer_mail.retried')");
    await assert.rejects(retry(2),{code:'23514'});
    await admin('alter table security_audit_log drop constraint simulate_failure');
    assert.deepEqual(await status(),before);
    assert.equal(await retry(2),1);
    const after=await status();
    assert.equal(after.revision,3);assert.equal(after.started_at,before.started_at);
    assert.equal((await recipient(7)).status,'pending');
    assert.deepEqual(after.recipients.filter(r=>r.patient_id!==id(7)),before.recipients.filter(r=>r.patient_id!==id(7)));
    const again=await claim();assert.equal(again.patient_id,id(7));assert.notEqual(again.claim_id,claimed.get(7));
    assert.equal(await finish(claimed.get(7),'sent'),false);
    assert.equal(await finish(again.claim_id,'failed'),true);
    await assert.rejects(retry(2),{message:'stale_draft'});
    assert.equal((await recipient(7)).status,'failed');
    assert.equal(await retry(3),1);
    await admin("update patients set email=null where id='"+id(7)+"'");
    assert.equal(await claim(),null);assert.equal((await recipient(7)).status,'skipped');
    assert.equal(await retry(4),0);assert.equal((await status()).revision,5);
    assert.equal(await finish(claimed.get(11),'failed'),false);
    await assert.rejects(retry(4),{message:'stale_draft'});
    assert.equal(await claim(),null);
    assert.equal((await recipient(11)).status,'unknown');
    await assert.rejects(start([pick(5)],2),{message:'transfer_started'});
    assert.deepEqual(await draft(),frozen);
    assert.deepEqual(await logs(),['reviewed','started','retried','retried','retried'].map((action,i)=>({
      actor_user_id:owner,action:'transfer_mail.'+action,metadata:{revision:[2,2,3,4,5][i],selected:[13,13,1,1,0][i]},
    })));
  });
});
