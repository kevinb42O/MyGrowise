import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { bookingMailDisplay } from '../src/lib/bookingMailDisplay.ts';

function load(filename, dependencies) {
 const source=readFileSync(new URL('../src/lib/'+filename+'.ts',import.meta.url),'utf8').replaceAll('import.meta.env','({})');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 vm.runInNewContext(code,{exports,require:name=>{assert.ok(dependencies[name],name);return dependencies[name];},Promise,Date,Math,Error,URLSearchParams});
 return exports;
}
const practiceMail=load('practiceMail',{'./supabase/server':{},'./commerce/websiteMail':{}});
function queueHarness({count=25,decision='ready',smtpError,saveError,checkError=false,rows=[]}={}) {
 const queue=Array.from({length:count},(_,id)=>({id:String(id),kind:'reminder',payload:{},recipient:'synthetic@example.invalid',attempts:1,lease_token:'lease'}));
 const claims=[],updates=[],queries=[];let active=0,peak=0,deliveries=0;
 const db={rpc:async(name,args)=>{
  assert.equal(name,'claim_booking_mail');claims.push(args.p_limit);return {data:queue.splice(0,args.p_limit)};
 },from(table){
   assert.equal(table,'booking_mail_jobs');
   const filters={},exclude={};
   let fields,patch;
   return {
     select(value){fields=value;return this;},
     update(value){patch=value;return this;},
     eq(key,value){filters[key]=value;return this;},
     neq(key,value){exclude[key]=value;return this;},
     order(){return this;},limit(){return this;},
     async maybeSingle(){
       queries.push({fields,filters,exclude});
       if(patch){
         updates.push(patch);
         if(patch.status==='sent'&&saveError==='throw')throw new Error('test failed update');
         if(patch.status==='sent'&&saveError==='empty')return {data:null};
         if(saveError==='all'||patch.status==='sent'&&saveError==='reported')return {error:new Error('db unavailable')};
         return {data:{id:filters.id}};
       }
       if(fields==='booking_mail_disposition') {
         if(checkError)return {error:new Error('preflight failed')};
         return {data:decision?{booking_mail_disposition:decision}:null};
       }
       return {data:rows.find(row=>Object.entries(filters).every(([key,v])=>row[key]===v)
           && Object.entries(exclude).every(([key,v])=>row[key]!==v))};
     },
   };
 }};
 const dependencies={
  './mailbox/saveCopy':{saveCopy:async()=>{}},
  './supabase/server':{getSupabaseAdmin:()=>db},
  './practiceMail':practiceMail,
  './bookingMailContent':{bookingMailContent:()=>({subject:'Reminder',text:'Synthetic',html:'<p>Synthetic</p>'})},
  './commerce/websiteMail':{websiteMailReady:()=>true,sendWebsiteEmail:async()=>{active++;peak=Math.max(peak,active);try{await new Promise(resolve=>setTimeout(resolve,1));if(smtpError)throw smtpError;deliveries++;}finally{active--;}}},
 };
 const api=load('bookingMail',dependencies);
 return {run:()=>api.deliverBookingMail(100),attempt:api.attemptAgendaBookingMail,claims,updates,queries,metrics:()=>({peak,deliveries})};
}

test('the daily booking worker drains more than one batch with at most four simultaneous deliveries',async()=>{
 const h=queueHarness();const result=await h.run();assert.equal(result.sent,25);assert.equal(result.failed,0);assert.equal(result.processed,25);
 assert.ok(h.claims.every(n=>n<=4));assert.equal(h.metrics().deliveries,25);assert.ok(h.metrics().peak>1&&h.metrics().peak<=4);
 assert.ok(h.queries.every(q=>q.filters.status==='sending'&&q.filters.lease_token==='lease'&&q.filters.id));
});

test('obsolete or redirected mail is blocked after claim, and a lost lease never writes an outcome',async()=>{
 for(const [decision,status] of [['obsolete','superseded'],['recipient_changed','failed'],['unconfirmed','failed'],[null,null]]){
  const h=queueHarness({count:1,decision});const result=await h.run();
  assert.equal(result.sent,0);assert.equal(h.metrics().peak,0);
  assert.equal(h.updates[0]?.status??null,status);
  if(decision==='recipient_changed')assert.equal(h.updates[0].last_error,'recipient_changed');
  if(decision==='unconfirmed')assert.equal(h.updates[0].last_error,'lease_expired');
 }
});

test('definite SMTP rejection and preflight failure permit bounded retries without stopping the rest of the batch',async()=>{
 for(const failure of [{smtpError:{responseCode:451}}, {smtpError:{code:'EAUTH'}}, {checkError:true}]){
  const h=queueHarness({count:6,...failure});const result=await h.run();
  assert.equal(result.failed,6);assert.equal(result.sent,0);
  assert.equal(h.updates.filter(u=>u.status==='pending'&&u.next_attempt_at).length,6);
 }
});

test('an uncertain send or lost write after acceptance is never returned to the automatic queue',async()=>{
 for(const failure of [{smtpError:{code:'ESOCKET',command:'CONN'}},{smtpError:new Error('timeout')},
                       {saveError:'reported'},{saveError:'empty'},{saveError:'throw'},{saveError:'all'}]){
  const h=queueHarness({count:1,...failure});const result=await h.run();
  assert.equal(result.failed,1);assert.equal(result.sent,0);
  assert.equal(h.metrics().deliveries,failure.saveError?1:0);
  assert.equal(h.updates.at(-1).status,'failed');
  assert.equal(h.updates.at(-1).last_error,'lease_expired');
  assert.ok(h.updates.every(row=>row.status!=='pending'));
 }
});

test('immediate confirmation feedback excludes a later reminder, explicit retries track their own job',async()=>{
 const rows=[
  {id:'future',booking_id:'same',kind:'reminder',status:'pending'},
  {id:'confirmed',booking_id:'same',kind:'confirmation',status:'sent',sent_at:'2026-01-03T11:00:00Z'},
  {id:'retry',booking_id:'same',kind:'reminder',status:'failed',last_error:'lease_expired'},
 ];
 const h=queueHarness({count:0,rows});
 assert.equal(await h.attempt('same'),'sent');
 assert.equal(await h.attempt('same','future'),'pending');
 assert.equal(await h.attempt('same','retry'),'unknown');
 assert.equal(await h.attempt('other','retry'),'unknown');
});

test('appointment history retains successful mail and restricts retries to eligible previous attempts',()=>{
 const row={created_at:'created',scheduled_for:'due',next_attempt_at:'next',sent_at:null};
 const show=(status,decision)=>bookingMailDisplay({...row,status,booking_mail_disposition:decision,sent_at:status==='sent'?'accepted':null});
 assert.equal(show('pending','scheduled').at,'due');
 assert.equal(show('pending','ready').at,'next');
 assert.equal(show('sent','recipient_changed').at,'accepted');
 assert.match(show('sent','recipient_changed').note,/e-mailadres/);
 assert.match(show('failed','unconfirmed').note,/niet automatisch/);
 for(const state of ['sent','failed','pending','sending','suppressed','superseded']){
  for(const decision of ['ready','obsolete','scheduled','recipient_changed','unconfirmed']){
   assert.equal(show(state,decision).canRetry,decision==='ready'&&['sent','failed'].includes(state));
  }
 }
});

function reminderRoute({configured=true,fail=false}={}){
 let calls=0;
 const source=readFileSync(new URL('../src/pages/api/cron/booking-reminders.ts',import.meta.url),'utf8').replaceAll('import.meta.env',JSON.stringify(configured?{CRON_SECRET:'synthetic-cron-secret'}:{}));
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 vm.runInNewContext(code,{exports,Response,Boolean,require:()=>({deliverBookingMail:async limit=>{assert.equal(limit,100);calls++;if(fail)throw new Error('private transport details');return {sent:2};}})});
 const context=token=>({request:new Request('https://example.invalid/api/cron/booking-reminders',{headers:token?{Authorization:`Bearer ${token}`}:{}})});
 return {route:exports,context,calls:()=>calls};
}
test('reminder endpoint requires its secret and its deployment probe never sends mail',async()=>{
 const h=reminderRoute();
 assert.equal((await h.route.GET(h.context())).status,401);
 assert.equal((await h.route.GET(h.context('wrong'))).status,401);
 assert.equal((await h.route.HEAD(h.context('synthetic-cron-secret'))).status,204);
 assert.equal(h.calls(),0);
 const missing=reminderRoute({configured:false});
 assert.equal((await missing.route.GET(missing.context('synthetic-cron-secret'))).status,401);
});
test('authorized reminder calls drain the queue and transport errors remain private',async()=>{
 const h=reminderRoute();const response=await h.route.GET(h.context('synthetic-cron-secret'));
 assert.equal(response.status,200);assert.equal((await response.json()).sent,2);assert.equal(h.calls(),1);
 const broken=reminderRoute({fail:true});const failure=await broken.route.GET(broken.context('synthetic-cron-secret'));
 assert.equal(failure.status,503);assert.doesNotMatch(await failure.text(),/private transport/);
});

test('a manual retry is scoped to the displayed booking and follows the exact job created by the retry', async () => {
 const bookingId='booking-1', jobId='mail-1', target='mail-2';
 const user={sub:'staff-1',roles:['super_admin']};
 const calls=[];
 let original={status:'sent',booking_mail_disposition:'ready'};
 const db={
  from(table){
   const filters={};
   return {
    select(){return this;},eq(key,value){filters[key]=value;return this;},
    order(){return this;},limit(){return this;},
    async maybeSingle(){
     if(table==='bookings')return {data:{id:bookingId}};
     assert.equal(table,'booking_mail_jobs');
     assert.deepEqual(filters,{booking_id:bookingId,id:jobId});
     return {data:original};
    },
    then(resolve){return resolve({data:[],error:null});},
   };
  },
  async rpc(name,input){
   calls.push([name,{...input}]);
   return {data:target};
  },
 };
 const {loadAppointmentPage}=load('appointmentDetail',{
  './staffBooking':{},'./supabase/server':{getSupabaseAdmin:()=>db},
  './appointmentCatalog':{fail:error=>{if(error)throw error;}},'./adminAuth':{isTrustedFormOrigin:()=>true},
  './clientRecords':{},'./brusselsTime':{},'./practiceStore':{},
  './bookingMail':{attemptAgendaBookingMail:async (...args)=>{calls.push(args);return 'sent';}},
  './agendaData':{agendaUuid:/^mail-\d$/,agendaError:()=>({message:'unexpected error'})},
 });
 const url = new URL('https://example.invalid/admin/afspraken/'+bookingId);
 const post=()=>loadAppointmentPage({
  locals:{currentUser:user},url,params:{id:bookingId},
  request:new Request(url,{method:'POST',body:new URLSearchParams({operation:'mail',job_id:jobId})}),
  redirect:(path,status)=>({location:new URL(path,url),status}),
 });
 const response=await post();
 assert.equal(response.status,303);
 assert.equal(response.location.searchParams.get('mail'),'sent');
 assert.equal(response.location.searchParams.get('opgeslagen'),'mail');
 assert.deepEqual(calls,[['retry_booking_mail',{p_actor:user.sub,p_job:jobId}],[bookingId,target]]);
 calls.length=0;
 for(const invalid of [null,{status:'pending',booking_mail_disposition:'ready'},
    {status:'sent',booking_mail_disposition:'obsolete'},
    {status:'failed',booking_mail_disposition:'unconfirmed'},
    {status:'failed',booking_mail_disposition:'recipient_changed'}]){
  original=invalid;
  const result=await post();
  assert.match(result.error,/niet meer/);
  assert.equal(calls.length,0);
 }
});
