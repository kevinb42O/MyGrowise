import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import * as contacts from '../src/lib/transferMail.ts';
import * as pagination from '../src/lib/adminPagination.ts';
import {requiredAdminPermission} from '../src/lib/adminPermissions.ts';

// Run the production branches with a fake DB and a single-recipient transport that never opens a socket.
function load(path, deps, env={}) {
  const src=readFileSync(new URL('../src/'+path,import.meta.url),'utf8').replaceAll('import.meta.env','env');
  const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  runInNewContext(js,{exports,env,Response,Date,console:{error(){}},require:key=>{
    const mod=deps[key.split('/lib/').at(-1).replace(/^\.\//,'')];
    assert.ok(mod,'unexpected dependency '+key);return mod;
  }});
  return exports;
}
const origin='https://owner.invalid',path='/api/admin/informatiemail/verzenden';
const actor={sub:randomUUID(),roles:['super_admin'],name:'Virginie Test'};
const contact={id:randomUUID(),email:'patient@care.example',updated_at:'2026-12-29T11:24:16.123456+00:00',full_name:'Fictief'};
const send={confirmed:true,action:'send',revision:4,subject:'Welkom',body:'Dag en welkom!',
  review:false,selection:[{id:contact.id,version:contact.updated_at}]};
function setup({env={},ready=true,capture=false,failures=[],finishFails=false,startError=null,rows=[contact],retry=1}={}){
  const calls=[],transmitted=[],jobs=[],receipts=[],waits=[];
  const claim=(recipient=contact.email)=>({subject:send.subject,body:send.body,recipient,patient_id:randomUUID(),claim_id:randomUUID()});
  const db={
    from(name){assert.equal(name,'patients');return this;},
    select(){return this;},eq(col,val){assert.equal(col,'status');assert.equal(val,'active');return this;},order(){return this;},
    async range(){return {data:rows,error:null};},
    async rpc(name,params){
      calls.push({name,params});
      switch(name){
        case 'start_transfer_mail':return startError?{error:{message:startError}}:{data:params.p_revision+1};
        case 'retry_transfer_mail':return {data:retry};
        case 'claim_transfer_mail':return {data:jobs.shift()||null};
        case 'finish_transfer_mail':receipts.push(params);return {data:!finishFails};
        case 'transfer_mail_status':return {data:{revision:5,started_at:'2026-12-29T11:24:17Z',recipients:[{
          patient_id:contact.id,status:'sent',changed_at:'2026-12-29T11:24:18Z',address_changed:false,
          recipient:contact.email,claim_id:randomUUID(),body:send.body}]}};
        default:throw Error('unexpected RPC '+name);
      }
    },
  };
  const shared={'supabase/server':{getSupabaseAdmin:()=>db},transferMail:contacts,adminPagination:pagination,
    'commerce/websiteMail':{captureMail:()=>capture,websiteMailReady:()=>ready,
      async sendWebsiteEmail(...args){transmitted.push(args);const failure=failures.shift();if(failure)throw failure;}}};
  const practiceMail=load('lib/practiceMail.ts',shared,{...env,PRACTICE_REPLY_TO:'practice@care.example'});
  const delivery=load('lib/transferDelivery.ts',{...shared,practiceMail},env);
  const api=load('pages/api/admin/informatiemail/verzenden.ts',{...shared,transferDelivery:delivery,
    adminAuth:{isTrustedFormOrigin:r=>r.headers.get('origin')===origin},'@vercel/functions':{waitUntil:promise=>waits.push(promise)}},env);
  const post=async(input=send,role=actor,site=origin)=>{
    const request=new Request(origin+path,{method:'POST',headers:{'Content-Type':'application/json',...(site?{origin:site}:{})},body:JSON.stringify(input)});
    const r=await api.POST({locals:{adminUser:role},request});
    assert.equal(r.headers.get('cache-control'),'private, no-store');
    return {status:r.status,...await r.json()};
  };
  return {api,post,calls,waits,delivery,transmitted,jobs,receipts,claim};
}

test('explicit action, owner, trusted origin, current selection and configured mail are mandatory',async()=>{
  for(const method of ['GET','POST'])assert.equal(requiredAdminPermission(path,method),'integrations.manage');
  const h=setup();
  for(const user of [null,{...actor,roles:['employee']},{...actor,roles:['practitioner']}]){
    assert.equal((await h.api.GET({locals:{adminUser:user}})).status,403);
    assert.equal((await h.post(send,user)).status,403);
  }
  for(const src of [null,'https://other.invalid'])assert.equal((await h.post(send,actor,src)).status,403);
  for(const patch of [{confirmed:false},{confirmed:1},{action:'save'},{review:true},{selection:[]},{subject:'X\nBcc: extra'},
    {action:'retry'},{revision:0}])assert.equal((await h.post({...send,...patch})).status,400);
  assert.equal((await h.post({...send,selection:[{...send.selection[0],id:randomUUID()}]})).status,409);
  assert.equal(h.calls.length,0);
  for(const opts of [{ready:false},{env:{DEV:true},capture:true},{env:{DEV:true,PUBLIC_SUPABASE_URL:'http://localhost:8765'}},
    {env:{DEV:true,PUBLIC_SUPABASE_URL:'https://remote.example'},capture:true}]){
    const x=setup(opts);assert.equal((await x.post()).status,409);
    await x.delivery.deliverTransferMail();assert.equal(x.calls.length,0);
  }
});

test('one committed send begins a background task and delivers only the claimed address, with the exact preview',async()=>{
  const h=setup(),job=h.claim();h.jobs.push(job);
  assert.deepEqual(await h.post({...send,to:'intruder@care.example',selection:[{...send.selection[0],email:'ignore@care.example'}]}),{status:200,started:true});
  assert.equal(h.waits.length,1);await Promise.all(h.waits);
  assert.equal(h.calls[0].name,'start_transfer_mail');
  assert.equal(h.calls[0].params.p_actor,actor.sub);
  assert.deepEqual(h.calls[0].params.p_selection,send.selection);
  const preview=contacts.transferMessage(job.subject,job.body);
  assert.deepEqual(JSON.parse(JSON.stringify(h.transmitted)),[[contact.email,preview.subject,preview.text,'practice@care.example',
    '<informatiemail-'+job.claim_id+'@mygrowise.be>',preview.html,[],587]]);
  assert.equal(h.receipts[0].p_claim,job.claim_id);assert.equal(h.receipts[0].p_status,'sent');
});

test('rejected, stale and ambiguous starts never trigger mail or expose database details',async()=>{
  for(const [startError,status] of [['transfer_started',409],['stale_draft',409],['stale_selection',409],['forbidden',403],['secret error',503]]){
    const h=setup({startError});h.jobs.push(h.claim());
    const result=await h.post();assert.equal(result.status,status);assert.doesNotMatch(result.error,/secret/);
    assert.equal(h.waits.length,0);assert.equal(h.transmitted.length,0);assert.equal(h.calls.length,1);
  }
});

test('reply rejection and lost acknowledgement have different outcomes; no retries by status check',async()=>{
  const h=setup({failures:[{responseCode:550},{code:'ETIMEDOUT'}]});
  h.jobs.push(h.claim(),h.claim('other@care.example'),h.claim('a@care.example,b@care.example'),h.claim('last@care.example'));
  const r=await h.delivery.deliverTransferMail(3);
  assert.equal(r.unknown,1);assert.equal(r.failed,2);assert.equal(h.jobs.length,1);
  assert.deepEqual(h.receipts.map(x=>x.p_status),['failed','unknown','failed']);
  assert.equal(h.transmitted.length,2);
  const result=await h.api.GET({locals:{adminUser:actor}});
  assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'private, no-store');
  const text=await result.text();assert.doesNotMatch(text,/claim_id|@care|Dag en welkom/);
  assert.equal(h.transmitted.length,2);assert.equal(h.jobs.length,1);
});
test('failed receipt storage stops processing without replaying the claimed recipient',async()=>{
  const h=setup({finishFails:true});h.jobs.push(h.claim(),h.claim('second@care.example'));
  await assert.rejects(h.delivery.deliverTransferMail(),/unconfirmed/);
  assert.equal(h.jobs.length,1);assert.equal(h.transmitted.length,1);assert.equal(h.receipts.length,1);
});
test('retry is a new confirmed action with the current revision, no replacement payload',async()=>{
  const h=setup(),input={action:'retry',confirmed:true,revision:6};
  assert.equal((await h.post({...input,selection:[]})).status,400);
  assert.equal((await h.post(input)).status,200);
  assert.equal(h.calls[0].name,'retry_transfer_mail');
  assert.equal(h.calls[0].params.p_revision,6);assert.equal(h.calls[0].params.p_actor,actor.sub);
  assert.equal(h.waits.length,1);await Promise.all(h.waits);
  const stale=setup({retry:0});assert.equal((await stale.post(input)).status,409);assert.equal(stale.waits.length,0);
});

test('daily fallback requires its secret, isolates failures and never starts a draft',async()=>{
  let called=0;
  const cron=load('pages/api/cron/support-mail.ts',{
    mailWorker:{deliverQueuedMail:async()=>({booking:{sent:0}})},
    transferDelivery:{deliverTransferMail:async()=>{called++;throw Error('offline');}},
    'supabase/server':{getSupabaseAdmin:()=>({})},reviewRetention:{removeExpiredReviews:async()=>{}},
  },{CRON_SECRET:'test'});
  const get=authorization=>cron.GET({request:new Request(origin,{headers:{authorization}})});
  assert.equal((await get('')).status,401);assert.equal(called,0);
  const r=await get('Bearer test');assert.equal(r.status,200);assert.equal(called,1);
  assert.deepEqual(await r.json(),{booking:{sent:0},transfer:{unavailable:true},reviewCleanup:true});
});
