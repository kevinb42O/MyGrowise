import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as validation from '../src/lib/mailbox/validation.ts';
import * as copyTools from '../src/lib/mailbox/saveCopy.ts';
import {bookingMailContent} from '../src/lib/bookingMailContent.ts';

function load(path,deps,env={}) {
 const exports={};
 const source=readFileSync(new URL('../src/'+path,import.meta.url),'utf8').replaceAll('import.meta.env','__env');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(code,{exports,require:name=>{assert.ok(Object.hasOwn(deps,name),name);return deps[name];},__env:env,URL,Date,Math,Error,Set,Buffer,Response,FormData,TransformStream});
 return exports;
}
const pagination=load('lib/adminPagination.ts',{});
function database(tables) {
 const calls=[];
 const db={rpc:async name=>{
  assert.equal(name,'admin_mail_counts');
  const groups=new Map();
  for(const row of tables.admin_mail_overview||[]){
   if(!['sent','pending','sending','failed','unconfirmed'].includes(row.display_status))continue;
   const key=row.queue+':'+row.display_status;
   const group=groups.get(key)||{queue:row.queue,status:row.display_status,total:0};group.total++;groups.set(key,group);
  }
  return {data:[...groups.values()],error:null};
 },from(table){
  const call={table,filters:[],orders:[],start:0,end:Infinity};calls.push(call);
  const match=(key,pattern)=>{
   const regex=new RegExp(pattern,'iu');
   return row=>row[key]!=null&&regex.test(row[key]);
  };
  const q={
   select(columns,options={}){call.columns=columns;call.head=options.head;return q;},
   eq(key,value){call.filters.push(row=>row[key]===value);return q;},
   gte(key,value){call.filters.push(row=>row[key]>=value);return q;},
   is(key,value){assert.equal(value,null);call.filters.push(row=>row[key]==null);return q;},
   not(key,op,value){assert.equal(op,'is');assert.equal(value,null);call.filters.push(row=>row[key]!=null);return q;},
   in(key,values){call.filters.push(row=>values.includes(row[key]));return q;},
   async maybeSingle(){const result=await q;return {...result,data:result.data[0]??null};},
   regexIMatch(key,pattern){call.filters.push(match(key,pattern));return q;},
   or(expression){
    const parts=[...expression.matchAll(/(\w+)\.imatch\.("(?:[^"\\]|\\.)*")/g)];
    assert.equal(parts.map(([part])=>part).join(','),expression);
    const filters=parts.map(([,key,value])=>match(key,JSON.parse(value)));
    call.filters.push(row=>filters.some(filter=>filter(row)));return q;
   },
   order(key,{ascending=true}={}){call.orders.push({key,ascending});return q;},
   range(start,end){call.start=start;call.end=end;return q;},
   then(resolve,reject){
    const rows=(tables[table]||[]).filter(row=>call.filters.every(fn=>fn(row)));
    rows.sort((a,b)=>{for(const {key,ascending} of call.orders){const c=String(a[key]).localeCompare(String(b[key]));if(c)return ascending?c:-c;}return 0;});
    const fields=call.columns.split(',');
    return Promise.resolve({data:call.head?null:rows.slice(call.start,call.end+1).map(row=>Object.fromEntries(fields.map(key=>[key,row[key]??null]))),count:rows.length,error:null}).then(resolve,reject);
   },
  };return q;
 }};
 return {db,calls};
}
function history(tables){const h=database({admin_mail_overview:Object.entries(tables).flatMap(([queue,rows])=>rows.map(row=>({...row,queue})))});return {...h,service:load('lib/adminMail.ts',{'./supabase/server':{getSupabaseAdmin:()=>h.db},'./adminPagination':pagination})};}
const sent=(id,extra={})=>({id,status:'sent',display_status:'sent',kind:'confirmation',recipient_email:'synthetic@example.invalid',recipient_name:'Noor Voorbeeld',client_name:'Noor Voorbeeld',recipient_source:'snapshot',sent_at:'2026-11-18T10:00:00Z',created_at:'2026-11-17T10:00:00Z',attempts:1,...extra});
const target='11111111-1111-4111-8111-111111111111';
const receipt=(id,extra={})=>sent(id,{kind:'record',recipient_email:null,recipient_source:'manual',client_name:null,practice_target:target,...extra});

function automaticMailbox(tables) {
 const {db,calls,service}=history(tables);
 const automatic=load('lib/mailbox/automatic.ts',{
  '../adminMail':service,'../adminPagination':pagination,'../bookingMailContent':{bookingMailContent},
  '../supabase/server':{getSupabaseAdmin:()=>db},'./validation':validation,'./saveCopy':copyTools,
 });
 const site='https://example.invalid';
 const {POST}=load('pages/api/admin/mailbox.ts',{
  '../../../lib/adminAuth':{isTrustedFormOrigin:req=>req.headers.get('origin')===site},
  '../../../lib/commerce/websiteMail':{websiteMailReady:()=>false},
  '../../../lib/mailbox/automatic':automatic,'../../../lib/mailbox/validation':validation,
  '../../../lib/mailbox/followUpDate':{},'../../../lib/mailbox/followups':{},
  '../../../lib/mailbox/imap':{},'../../../lib/mailbox/compose':{},'../../../lib/mailbox/practice':{},'../../../lib/mailbox/types':{},
 });
 const post=(input={},role='super_admin',origin=site)=>POST({
  locals:{currentUser:{roles:[role]}},
  request:new Request(site+'/api/admin/mailbox',{method:'POST',
   headers:{'content-type':'application/json',...(origin?{origin}:{})},
   body:JSON.stringify({action:'automatic',status:'all',queue:'',page:1,search:'',...input})}),
 });
 const page=async input=>{
  const res=await post(input);
  assert.equal(res.status,200);
  assert.equal(res.headers.get('cache-control'),'private, no-store');
  return res.json();
 };
 return {db,calls,post,page};
}

test('only the owner can request a current plain-text booking example with the stored details and no links',async()=>{
 const booking={id:target,status:'sent',kind:'confirmation',payload:{name:'Lea',practitioner:'Virginie',appointment:'Kennismaking',
  channel:'online',startsAt:'2027-01-05T13:00:00Z',endsAt:'2027-01-05T14:00:00Z',instructions:'Bekijk https://example.invalid/secret',token:'private'}};
 const {db,calls}=database({booking_mail_jobs:[booking]});
 const api=automaticMailbox({});
 api.db.from=db.from;
 const input={action:'bookingExample',id:target};
 assert.equal((await api.post(input,'support')).status,403);
 assert.equal((await api.post(input,'super_admin','')).status,403);
 assert.equal((await api.post({...input,id:'not-a-uuid'})).status,422);
 assert.equal(calls.length,0);
 const example=await api.page(input);
 assert.deepEqual(Object.keys(example).sort(),['subject','text']);
 assert.match(example.text,/Dag Lea/);
 assert.match(example.text,/5 januari 2027/);
 assert.match(example.text,/14:00/);
 assert.doesNotMatch(JSON.stringify(example),/https?:|secret|private|<html/);
 assert.equal(calls[0].columns,'kind,payload');
 for(const status of ['superseded','suppressed','failed']){
   booking.status=status;
   assert.equal((await api.post(input)).status,422);
 }
 booking.status='pending';
 booking.payload.startsAt='invalid';
 assert.equal((await api.post(input)).status,422);
});

test('automatic history checks the owner, origin and filters before any read and works without SMTP',async()=>{
 const {db,calls,post,page}=automaticMailbox({});
 assert.equal((await post({},'employee')).status,403);
 for(const origin of ['', 'https://other.invalid'])assert.equal((await post({},'super_admin',origin)).status,403);
 for(const input of [{queue:'practice_mail_receipts'},{queue:null},{status:'superseded'},{status:['sent']},
  {page:0},{page:1.2},{page:100001},{page:'1'},{contact:'invalid'},{contact:null},{search:1},{search:'x\n'},{search:'x'.repeat(255)}]){
  assert.equal((await post(input)).status,422);
 }
 assert.equal((await post({action:'list'})).status,503);
 assert.equal(calls.length,0);
 assert.equal((await page()).total,0);
 db.from=()=>{throw new Error('confidential provider response');};
 const error=await post();
 assert.equal(error.status,503);
 assert.doesNotMatch(await error.text(),/confidential/);
});

test('automatic history excludes manual and inactive jobs and returns display status and safe issues only',async()=>{
 const failed=code=>sent(code,{display_status:'failed',diagnosis_code:code,last_error:'secret',payload:'secret'});
 const {page,calls}=automaticMailbox({
  booking_mail_jobs:[sent('ok'),failed('lease_expired'),failed('recipient_changed'),sent('old',{display_status:'superseded'}),sent('off',{display_status:'suppressed'})],
  support_mail_jobs:[failed('smtp_not_configured'),failed('unknown'),sent('sending',{display_status:'sending',lease_until:'2030-01-01'})],
  website_mail_jobs:[sent('legacy',{display_status:'unconfirmed',completion_outcome:'unconfirmed',kind:'secret'}),sent('retry',{display_status:'pending',next_attempt_at:'2030-01-01'})],
  commerce_mail_jobs:[sent('skip',{display_status:'unconfirmed',completion_outcome:'skipped',diagnosis_code:'delivery_access_inactive'})],
  practice_mail_receipts:[receipt('manual')],platform_update_mail_jobs:[sent('internal')],
 });
 const all=await page();
 assert.equal(all.total,9);
 assert.equal(all.categories.length,4);
 assert.ok(all.categories.every(item=>Object.keys(item).sort().join(',')==='label,table'));
 assert.equal(calls[0].table,'admin_mail_overview');
 assert.doesNotMatch(calls[0].columns,/\b(status|payload|last_error|practice_target)\b/);
 assert.doesNotMatch(JSON.stringify(all),/secret|diagnosis_code|display_status|completion_outcome/);
 const byId=Object.fromEntries(all.items.map(row=>[row.id,row]));
 assert.equal(byId.ok.title,'Afspraakbevestiging');
 assert.equal(byId.ok.category,'Afspraken');
 assert.equal(byId.ok.issue,null);
 assert.equal(byId.skip.skipped,true);
 assert.equal(byId.skip.status,'unconfirmed');
 assert.equal(byId.skip.sent_at,null);
 assert.equal(byId.legacy.skipped,false);
 assert.equal(byId.legacy.sent_at,null);
 assert.equal(byId.retry.next_attempt_at,'2030-01-01');
 assert.equal(byId.sending.lease_until,'2030-01-01');
 assert.equal(byId.recipient_changed.issue,'recipient_changed');
 assert.equal(byId.lease_expired.issue,'lease_expired');
 assert.equal(byId.smtp_not_configured.issue,'not_configured');
 assert.equal(byId.unknown.issue,'other');
 assert.equal((await page({status:'failed',queue:'booking_mail_jobs'})).total,2);
 assert.deepEqual((await page({status:'sent'})).items.map(item=>item.id),['ok']);
});

test('automatic history searches names and addresses literally and scopes a dossier to one exact address',async()=>{
 const address='Lea+test_*%@example.invalid';
 const name='Anne "A", (B)\\[C].*?+^$|{}';
 const {page}=automaticMailbox({
  support_mail_jobs:[sent('one',{recipient_email:address,recipient_name:name}),sent('prefix',{recipient_email:'other'+address}),sent('suffix',{recipient_email:address+'.be'})],
  booking_mail_jobs:[sent('similar',{recipient_email:'lea+test_aaa@example.invalid'})],
  website_mail_jobs:[sent('team',{recipient_email:'info@example.invalid',client_name:'José Proef'})],
 });
 const matches=async input=>(await page(input)).items.map(item=>item.id).sort();
 assert.deepEqual(await matches({search:name.toLowerCase()}),['one']);
 assert.deepEqual(await matches({search:'sé Pr'}),['team']);
 assert.deepEqual(await matches({search:'TEST_*%'}),['one','prefix','suffix']);
 assert.deepEqual(await matches({contact:address.toLowerCase(),search:'Anne'}),['one']);
 assert.deepEqual(await matches({contact:address.toLowerCase()}),['one']);
 assert.deepEqual(await matches({contact:address,search:'Proef'}),[]);
 assert.deepEqual(await matches({search:'"),recipient_email.imatch.".*'}),[]);
});

test('automatic history sorts across queues before pagination and uses status-specific dates',async()=>{
 const rows=Array.from({length:14},(_,i)=>sent(String(i),{created_at:String(30-i),sent_at:String(10+i)}));
 const {page}=automaticMailbox({
  support_mail_jobs:rows,booking_mail_jobs:rows,
  website_mail_jobs:[sent('later',{display_status:'pending',next_attempt_at:'2030-03-01'}),sent('soon',{display_status:'pending',next_attempt_at:'2030-01-01'})],
 });
 const first=await page(),last=await page({page:2});
 assert.equal(first.pageSize,25);assert.equal(first.pages,2);assert.equal(last.page,2);assert.equal(last.items.length,5);
 const all=[...first.items,...last.items];
 assert.equal(new Set(all.map(row=>row.queue+row.id)).size,30);
 assert.equal(all[0].queue,'booking_mail_jobs');assert.equal(all[0].id,'0');
 assert.equal((await page({status:'sent'})).items[0].id,'13');
 assert.deepEqual((await page({status:'pending'})).items.map(row=>row.id),['soon','later']);
});

test('history and summary partition completed tasks consistently across every queue',async()=>{
 const tables={
  support_mail_jobs:[sent('support'),sent('no-date',{sent_at:null,display_status:'unconfirmed'})],
  booking_mail_jobs:[sent('booking'),sent('superseded',{status:'superseded',display_status:'superseded'}),sent('suppressed',{status:'suppressed',display_status:'suppressed'})],
  commerce_mail_jobs:[sent('commerce',{diagnosis_code:null}),sent('skip',{diagnosis_code:'delivery_access_inactive',display_status:'unconfirmed',completion_outcome:'skipped'}),sent('no-date',{sent_at:null,display_status:'unconfirmed'})],
  website_mail_jobs:[sent('website',{completion_outcome:'sent'}),sent('skip',{display_status:'unconfirmed',completion_outcome:'skipped',sent_at:null}),sent('legacy',{display_status:'unconfirmed',completion_outcome:'unconfirmed'}),sent('invalid',{display_status:'unconfirmed',sent_at:null})],
  practice_mail_receipts:[receipt('record')],
 };
 const h=history(tables);const counts=await h.service.getAdminMailCounts();
 for(const queue of counts){
  const successful=await h.service.getAdminMailPage(queue.table,'sent',1);
  const uncertain=await h.service.getAdminMailPage(queue.table,'unconfirmed',1);
  assert.equal(queue.states.sent,1,queue.table);
  assert.equal(successful.total,queue.states.sent);
  assert.equal(uncertain.total,queue.states.unconfirmed);
  assert.equal(successful.items.length,1);
  assert.ok(successful.items[0].sent_at);assert.equal(successful.items[0].recipient_email,queue.table==='practice_mail_receipts'?null:'synthetic@example.invalid');assert.equal(successful.items[0].recipient_name,'Noor Voorbeeld');
  assert.equal(successful.total+uncertain.total,tables[queue.table].filter(row=>row.status==='sent').length);
  assert.ok(successful.items.every(row=>!Object.hasOwn(row,'last_error')&&!Object.hasOwn(row,'delivery_outcome')));
 }
 const skipped=await h.service.getAdminMailPage('website_mail_jobs','unconfirmed',1);
 assert.match(skipped.items.find(row=>row.id==='skip').diagnosis,/geen e-mail verzonden/);
 assert.match(skipped.items.find(row=>row.id==='legacy').diagnosis,/niet bevestigd/);
});

test('manual history links only existing targets and keeps unknown and stale deliveries out of sent totals',async()=>{
 const queue='practice_mail_receipts';
 const {service}=history({[queue]:[
  receipt('record'),receipt('payment',{kind:'payment'}),
  receipt('deleted',{status:'failed',display_status:'failed',sent_at:null,practice_target:null,recipient_name:null}),
  receipt('unknown',{status:'unknown',display_status:'unconfirmed',sent_at:null}),
  receipt('expired',{status:'sending',display_status:'unconfirmed',sent_at:null}),
  receipt('active',{status:'sending',display_status:'sending',sent_at:null}),
 ],booking_mail_jobs:[sent('booking')]});
 assert.equal(service.selectedMailQueue(queue).label,'Dossier en betaling');
 assert.equal(service.ADMIN_MAIL_QUEUES.some(item=>item.table===queue),false);
 const counts=await service.getAdminMailCounts();
 assert.deepEqual({...service.scopedMailCounts(counts,queue)},{pending:0,sending:1,failed:1,sent:2,unconfirmed:2});
 const page=async status=>(await service.getAdminMailPage(queue,status,1)).items;
 const successful=await page('sent');
 assert.equal(successful.length,2);
 const record=successful.find(row=>row.id==='record'),payment=successful.find(row=>row.id==='payment');
 assert.equal(record.title,'Mail uit het dossier');assert.equal(record.targetPath,'/admin/clienten/'+target);
 assert.equal(payment.title,'Betalingsverzoek');assert.equal(payment.targetPath,'/admin/afspraken/'+target);
 const [deleted]=await page('failed');assert.equal(deleted.targetPath,undefined);assert.equal(deleted.recipient_name,null);
 const uncertain=await page('unconfirmed');
 assert.equal(uncertain.length,2);
 for(const row of uncertain)assert.match(row.diagnosis,/onzeker/);
 for(const row of [...successful,deleted,...uncertain,...await page('sending')]){
  assert.equal(row.manual,true);assert.equal(row.recipient_email,null);assert.equal(Object.hasOwn(row,'practice_target'),false);
 }
});

test('booking diagnostics identify address changes separately from interrupted delivery',async()=>{
 const rows=['lease_expired','recipient_changed'].map(code=>sent(code,{status:'failed',display_status:'failed',sent_at:null,diagnosis_code:code}));
 const {service}=history({booking_mail_jobs:rows});
 const {items}=await service.getAdminMailPage('booking_mail_jobs','failed',1);
 const interrupted=items.find(row=>row.id==='lease_expired'),changed=items.find(row=>row.id==='recipient_changed');
 assert.equal(changed.recipientChanged,true);assert.match(changed.diagnosis,/adres of dossier/);
 assert.equal(interrupted.recipientChanged,false);assert.match(interrupted.diagnosis,/al is aangekomen/);
 assert.ok(items.every(row=>!row.manual&&!row.targetPath&&!Object.hasOwn(row,'diagnosis_code')));
});

test('recent transmissions lead, tied dates have stable IDs and all pages remain reachable',async()=>{
 const rows=Array.from({length:61},(_,i)=>sent(String(i).padStart(3,'0'),{sent_at:new Date(Date.UTC(2026,10,1+Math.floor(i/2))).toISOString()}));
 const h=history({support_mail_jobs:rows});
 const first=await h.service.getAdminMailPage('support_mail_jobs','sent',1);
 assert.equal(first.items[0].id,'060');assert.equal(first.items[1].id,'058');assert.equal(first.items[2].id,'059');
 const second=await h.service.getAdminMailPage('support_mail_jobs','sent',2);
 const last=await h.service.getAdminMailPage('support_mail_jobs','sent',999);
 assert.equal(first.total,61);assert.equal(second.items.length,25);assert.equal(last.page,3);assert.equal(last.items.length,11);
 assert.equal(new Set([...first.items,...second.items,...last.items].map(row=>row.id)).size,61);
 assert.equal(pagination.adminPageHref(new URL('https://example.invalid/admin/mail?queue=support_mail_jobs&status=sent'),'pagina',2,'#mailtaken'),'/admin/mail?queue=support_mail_jobs&status=sent&pagina=2#mailtaken');
});

test('invalid filters fall back safely and an empty successful history is valid',async()=>{
 const h=history({support_mail_jobs:[sent('failed',{status:'failed',display_status:'failed'})]});
 const invalid=await h.service.getAdminMailPage('not_a_table','bogus',1);
 assert.equal(invalid.queue,null);assert.equal(invalid.status,'sent');assert.equal(invalid.total,0);
 const empty=await h.service.getAdminMailPage('support_mail_jobs','sent',1);
 assert.equal(empty.total,0);assert.equal(empty.pages,1);
});

test('combined pagination orders all categories together and uses queue plus ID for ties',async()=>{
 const queues=['support_mail_jobs','commerce_mail_jobs','booking_mail_jobs','website_mail_jobs'];
 const tables=Object.fromEntries(queues.map((queue,index)=>[queue,Array.from({length:17},(_,i)=>sent(String(i),{kind:'unknown',sent_at:new Date(Date.UTC(2026,10,1+i, index)).toISOString()}))]));
 tables.practice_mail_receipts=tables.website_mail_jobs.map(row=>receipt(row.id,{sent_at:row.sent_at}));
 const h=history(tables);const pages=await Promise.all([1,2,3,4].map(n=>h.service.getAdminMailPage('','sent',n)));
 const all=pages.flatMap(page=>page.items);
 assert.equal(pages[0].total,85);assert.equal(all.length,85);
 assert.equal(new Set(all.map(row=>row.queue+row.id)).size,85);
 assert.equal(all[0].queue,'practice_mail_receipts');assert.equal(all[0].id,'16');
 assert.equal(all[1].queue,'website_mail_jobs');assert.equal(all[1].id,'16');
 for(let i=1;i<all.length;i++)assert.ok(all[i-1].sent_at>=all[i].sent_at);
 const counts=await h.service.getAdminMailCounts();
 assert.equal(h.service.scopedMailCounts(counts,'').sent,85);
 assert.equal(h.service.scopedMailCounts(counts,'booking_mail_jobs').sent,17);
});

test('safe labels and filter links preserve scope while removing old page and outcome flags',()=>{
 const {service}=history({});
 assert.equal(service.mailTitle('booking_mail_jobs','confirmation'),'Afspraakbevestiging');
 assert.equal(service.mailTitle('website_mail_jobs','private text'),'Contact en aankooplinks');
 assert.equal(service.mailTitle('booking_mail_jobs','constructor'),'Afspraken');
 assert.equal(service.adminMailHref(new URL('https://example.invalid/admin/mail?pagina=5&processed=1'),'booking_mail_jobs','pending'),'/admin/mail?queue=booking_mail_jobs&status=pending');
 assert.equal(service.adminMailHref(new URL('https://example.invalid/admin/mail'),'unsafe','invalid'),'/admin/mail?status=sent');
});

function websiteWorker({known=false,kind='purchase_access',fail=false,updateFail=false}={}) {
 const updates=[],messages=[],copies=[];
 const job={id:'synthetic',kind,payload:{email:'synthetic@example.invalid',name:'Test',category:'Test',body:'Test'},attempts:1,lease_token:'lease'};
 const db={rpc:async()=>({data:[job]}),from(table){
  const q={update(value){updates.push(value);return q;},delete(){return q;},eq(){return q;},lt(){return q;},gte(){return q;},select(){return q;},limit(){return q;},
   then(resolve){return Promise.resolve({count:1,data:table==='commerce_buyers'&&known?[{id:'buyer',first_name:'Noor',last_name:'Voorbeeld'}]:[],error:updateFail&&updates.at(-1)?.status==='sent'?{message:'status failed'}:null}).then(resolve);}};
  return q;
 }};
 const service=load('lib/commerce/websiteMail.ts',{
  '../mailbox/saveCopy':{saveCopy:async(_,copy)=>copies.push(copy)},
  nodemailer:{default:{createTransport:()=>({sendMail:async msg=>{if(fail)throw new Error('SMTP failed');messages.push(msg);},close(){}})}},
  '../supabase/server':{getSupabaseAdmin:()=>db},'../supportMail':{supportMailReady:()=>true},
  './purchases':{makePurchaseLink:async()=>'https://example.invalid/synthetic'},
  '../emailTemplate':load('lib/emailTemplate.ts'),
 },{PROD:true,SUPPORT_FROM_EMAIL:'synthetic@example.invalid'});
 return {updates,messages,copies,run:()=>service.deliverWebsiteMail()};
}
test('known buyer and contact mail record a real transmission and timestamp',async()=>{
 for(const args of [{known:true},{kind:'contact'}]){
  const h=websiteWorker(args);const result=await h.run();
  assert.equal(h.copies.length,1);
  assert.equal(h.copies[0].mail.text,h.messages[0].text);
  for(const body of [h.messages[0].html,h.messages[0].text]){
   if(args.kind==='contact')assert.match(body,/rechtstreeks naar de afzender/);
   else assert.match(body,/één keer en is 30 minuten geldig/);
  }
  assert.equal(result.sent,1);assert.equal(h.messages.length,1);assert.equal(h.updates[1].delivery_outcome,'sent');assert.ok(h.updates[1].sent_at);assert.equal(h.updates[1].recipient_email_snapshot,args.kind==='contact'?'info@mygrowise.be':'synthetic@example.invalid');assert.equal(h.updates[1].recipient_name_snapshot,args.kind==='contact'?'MyGrowise-team':'Noor Voorbeeld');
 }
});
test('an unknown buyer completes without sending, counting or dating a transmission',async()=>{
 const h=websiteWorker();const result=await h.run();
 assert.equal(result.sent,0);assert.equal(h.copies.length,0);assert.equal(result.failed,0);assert.equal(h.messages.length,0);
 assert.equal(h.updates[1].status,'sent');assert.equal(h.updates[1].delivery_outcome,'skipped');assert.equal(h.updates[1].sent_at,null);
});
test('transport and status persistence failures remain retryable and never count as successful',async()=>{
 for(const args of [{known:true,fail:true},{known:true,updateFail:true}]){
  const h=websiteWorker(args);const result=await h.run();
  assert.equal(result.sent,0);assert.equal(h.copies.length,0);assert.equal(result.failed,1);assert.equal(h.updates.at(-1).status,'pending');assert.ok(h.updates.at(-1).next_attempt_at);
 }
});

test('commerce stores the actual customer or team destination with client context',async()=>{
 for(const target of ['customer','team']){
  const updates=[],destinations=[];
  const order={status:'paid',contact_snapshot:{email:'checkout@example.invalid',first_name:'Noor',last_name:'Voorbeeld'},commerce_buyers:{email:'other@example.invalid',first_name:'Andere',last_name:'Naam'},order_items:[{id:'item',product_type:'module',product_title:'Module'}],provider_reference:'SYNTHETIC',total_cents:100};
  const job={id:'job',event:'paid',target,attempts:1,lease_token:'lease',order_id:'order'};
  const db={rpc:async()=>({data:[job]}),from:table=>{
   const q={select:()=>q,eq:()=>q,single:()=>q,update:value=>{updates.push(value);return q;},then:resolve=>Promise.resolve({data:table==='orders'?order:null,error:null}).then(resolve)};return q;
  }};
  const service=load('lib/catalog/mail.ts',{
   '../mailbox/saveCopy':copyTools,
   '../ebooks/server':{},'../ebooks/book':{isEbook:()=>false},'../commerce/websiteMail':{websiteMailReady:()=>true,sendWebsiteEmail:async to=>destinations.push(to)},
   '../commerce/purchases':{makePurchaseLink:async()=>'https://example.invalid/test'},'../supabase/server':{getSupabaseAdmin:()=>db},'./pricing':{money:()=> '€1'},'../commerce/termsArchive':{legacyTerms20261029:'Test'},'../emailTemplate':load('lib/emailTemplate.ts'),
  });
  const result=await service.deliverCommerceMail();assert.equal(result.sent,1);
  assert.equal(updates[0].recipient_email_snapshot,destinations[0]);
  assert.equal(destinations[0],target==='team'?'info@mygrowise.be':'checkout@example.invalid');
  assert.equal(updates[0].recipient_name_snapshot,target==='team'?'MyGrowise-team':'Noor Voorbeeld');
  assert.equal(updates[0].client_name_snapshot,'Noor Voorbeeld');
 }
});

test('support records the address passed to SMTP for guests and accounts',async()=>{
 for(const guest of [true,false])for(const kind of ['reply','receipt','access']){
  const updates=[],destinations=[];
  const conversation={id:'conversation',guest_email:guest?'guest@example.invalid':null,guest_name:guest?'Gast Cliënt':null,customer_user_id:guest?null:'account'};
  const db={rpc:async()=>({data:[{id:'job',conversation_id:'conversation',kind,attempts:1}]}),auth:{admin:{getUserById:async()=>({data:{user:{email:'account@example.invalid',user_metadata:{full_name:'Account Cliënt'}}}})}},from:table=>{
   const q={select:()=>q,eq:()=>q,single:()=>q,insert:()=>q,update:value=>{updates.push(value);return q;},then:resolve=>Promise.resolve({data:table==='support_conversations'?conversation:null,error:null}).then(resolve)};return q;
  }};
  const service=load('lib/supportMail.ts',{
   './mailbox/saveCopy':copyTools,
   'node:crypto':{createHash:()=>({update:()=>({digest:()=> 'hash'})}),randomBytes:()=>({toString:()=> 'synthetic'})},
   nodemailer:{default:{createTransport:()=>({sendMail:async msg=>destinations.push(msg),close(){}})}},
   './supabase/server':{getSupabaseAdmin:()=>db},'./emailTemplate':load('lib/emailTemplate.ts'),
  },{SUPPORT_SMTP_VERIFIED:'true',SUPPORT_SMTP_USER:'test',SUPPORT_SMTP_PASSWORD:'test',SUPPORT_FROM_EMAIL:'test@example.invalid'});
  const result=await service.deliverSupportMail();assert.equal(result.sent,1);
  assert.equal(updates[0].recipient_email_snapshot,destinations[0].to);
  for(const body of [destinations[0].html,destinations[0].text]){
   assert.equal(body.includes('24 uur geldig'),guest);
   assert.ok(body.includes(guest?'/berichten/toegang':'/account/ondersteuning'));
   assert.ok(body.includes(kind==='reply'?'Lees ons antwoord':kind==='access'?'Hier is je link':'Bedankt voor je bericht'));
  }
  assert.equal(updates[0].recipient_name_snapshot,guest?'Gast Cliënt':'Account Cliënt');
 }
});

test('sent copies are owner-only, expire, match both keys and never return the text in a list', async()=>{
 const queue='booking_mail_jobs';
 const job=sent(target,{queue});
 const copy={job_id:target,queue,subject:'Test',body:'private text',created_at:new Date().toISOString(),hidden_links:true,attachment_name:'terms.txt',attachment_text:'Conditions'};
 const {db,calls}=database({admin_mail_overview:[job],mailbox_sent_copies:[copy]});
 const api=automaticMailbox({});
 api.db.from=db.from;
 const input={action:'sentCopy',queue,id:target};
 assert.equal((await api.post(input,'employee')).status,403);
 assert.equal((await api.post(input,'super_admin','')).status,403);
 assert.equal((await api.post({...input,id:'other'})).status,422);
 assert.equal((await api.post({...input,queue:'practice_mail_receipts'})).status,422);
 assert.equal(calls.length,0);
 const list=await api.page();
 assert.equal(list.items[0].hasCopy,true);
 assert.equal(calls.at(-1).columns,'queue,job_id');
 assert.doesNotMatch(JSON.stringify(list),/private text|Conditions/);
 assert.deepEqual(await api.page(input),{subject:'Test',text:'private text',hiddenLinks:true,attachment:{name:'terms.txt',text:'Conditions'}});
 job.display_status='pending';
 assert.equal((await api.post(input)).status,422);
 job.display_status='sent';
 copy.queue='website_mail_jobs';
 assert.equal((await api.page()).items[0].hasCopy,false);
 assert.equal((await api.post(input)).status,422);
 copy.queue=queue;
 copy.created_at='2020-01-01T00:00:00.000Z';
 assert.equal((await api.page()).items[0].hasCopy,false);
 assert.equal((await api.post(input)).status,422);
});
