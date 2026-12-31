import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as crypto from 'node:crypto';
import ts from 'typescript';
import {createClient} from '@supabase/supabase-js';
import {saveCopy} from '../src/lib/mailbox/saveCopy.ts';
import * as template from '../src/lib/emailTemplate.ts';
import {bookingMailContent} from '../src/lib/bookingMailContent.ts';

const hidden = '[Persoonlijke link verborgen]';
const purchase = 'https://example.invalid/aankopen/toegang?next=%2Faankopen#token=PERSONAL&next=%2Faankopen';
const uid = '88888888-0000-4000-8000-000000000001';
const email = 'noor@example.invalid';
const env = {PROD:true, PUBLIC_SITE_URL:'https://example.invalid', SUPPORT_FROM_EMAIL:'info@example.invalid',
  SUPPORT_SMTP_USER:'test', SUPPORT_SMTP_PASSWORD:'test', SUPPORT_SMTP_VERIFIED:'true'};
const compiled = new Map();
function load(file,deps) {
  if (!compiled.has(file)) {
    const text=readFileSync(new URL('../src/lib/'+file+'.ts',import.meta.url),'utf8').replaceAll('import.meta.env','env');
    compiled.set(file,ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
  }
  const exports={};
  vm.runInNewContext(compiled.get(file),{exports,env,URL,require:key=>{assert.ok(Object.hasOwn(deps,key),key);return deps[key];}});
  return exports;
}

// Use the real workers, templates and database client, with local transport and HTTP substitutes.
async function worker(queue,options={}) {
  const {skip=false, failure='', contact=false, team=false, account=false}=options;
  const table=queue+'_mail_jobs';
  const copies=[], messages=[], events=[];
  const payload={name:'Noor Test',email,appointment:'Kennismaking',practitioner:'Ada',location:'Gent',channel:'practice',
    instructions:'Breng je kaart mee.', startsAt:'2030-01-21T09:00Z',endsAt:'2030-01-21T09:50Z',
    body:'Kan je me helpen?\nhttps://example.invalid/berichten/toegang?token=PASTED',category:'Vraag'};
  const job={id:uid,lease_token:'lease',attempts:1,recipient:email,payload,conversation_id:uid,order_id:uid,
    event:skip?'delivery':'created',target:team?'team':'buyer',
    kind:{booking:'confirmation',support:'reply',website:contact?'contact':'purchase_access'}[queue]};
  const order={status:skip?'cancelled':'paid',provider_reference:'REF',total_cents:5000,order_items:[{product_type:'module',product_title:'Boek'}],
    contact_snapshot:{email,first_name:'Noor',last_name:'Test',terms_text:'Voorwaarden\nhttps://example.invalid/privacy'}};
  const fetch=async (input,init)=>{
    const url=new URL(input), name=url.pathname.split('/').at(-1);
    const body=init.body && JSON.parse(init.body);
    if(url.pathname.includes('/rpc/'))return Response.json([job]);
    if(name==='support_conversations')return Response.json({id:uid,guest_name:'Noor',guest_email:account?null:email,customer_user_id:uid,public_reference:'REF'});
    if(name==='support_guest_tokens'||init.method==='DELETE')return new Response(null,{status:204});
    if(name==='commerce_buyers')return Response.json([]);
    if(name==='orders')return Response.json(queue==='website'?(skip?[]:[order]):order);
    if(name===table&&init.method==='GET')return Response.json([{booking_mail_disposition:skip?'obsolete':'ready'}]);
    if(name===table&&init.method==='PATCH'){
      if(!url.searchParams.has('id'))return new Response(null,{status:204}); // website queue cleanup
      events.push(body.status);
      if(failure==='status')return Response.json({message:'not recorded'},{status:400});
      if(queue==='booking')return Response.json(failure==='lost'?[]:[{id:uid}]);
      if(body.status==='sent')assert.match(new Headers(init.headers).get('prefer'),/count=exact/);
      return new Response(null,{status:204,headers:{'content-range':failure==='lost'?'*/0':'*/1'}});
    }
    if(name==='mailbox_sent_copies'){
      events.push('copy');
      assert.equal(init.method,'POST');
      assert.equal(new Headers(init.headers).has('prefer'),false,'no merge of earlier copies');
      copies.push(body);
      if(failure==='copy')return Response.json({message:'storage failed'},{status:400});
      return new Response(null,{status:201});
    }
    throw new Error('Unexpected request '+name);
  };
  const db=createClient('https://mock.invalid','test',{global:{fetch},auth:{persistSession:false,autoRefreshToken:false}});
  db.auth.admin.getUserById=async()=>({data:{user:{email,user_metadata:{full_name:'Noor'}}}});
  const server={getSupabaseAdmin:()=>db};
  const nodemailer={default:{createTransport:()=>({close(){},async sendMail(mail){
    events.push('smtp');
    if(failure==='smtp')throw new Error('timeout');
    messages.push(mail);
  }})}};
  const support=load('supportMail',{nodemailer,'node:crypto':crypto,'./supabase/server':server,'./emailTemplate':template,'./mailbox/saveCopy':{saveCopy}});
  const common={'../supabase/server':server,'../emailTemplate':template,'../mailbox/saveCopy':{saveCopy}};
  const purchases={makePurchaseLink:async()=>purchase};
  const website=load('commerce/websiteMail',{...common,nodemailer,'../supportMail':support,'./purchases':purchases});
  const commerce=load('catalog/mail',{...common,'../commerce/websiteMail':website,'../commerce/purchases':purchases,
    '../ebooks/book':{isEbook:()=>false},'./pricing':{money:()=>'€50'},'../commerce/termsArchive':{}});
  const booking=load('bookingMail',{'./commerce/websiteMail':website,'./supabase/server':server,
    './practiceMail':{definitiveFailure:()=>false},'./bookingMailContent':{bookingMailContent},'./mailbox/saveCopy':{saveCopy}});
  const deliver={support:support.deliverSupportMail,website:website.deliverWebsiteMail,booking:booking.deliverBookingMail,commerce:commerce.deliverCommerceMail};
  const result=await deliver[queue](1);
  return {copies,messages,events,result};
}

test('copies are captured only after acceptance and a confirmed final update in each queue',async()=>{
  for(const [queue,options] of [['booking'],['support'],['support',{account:true}],['website'],['website',{contact:true}],['commerce'],['commerce',{team:true}]]){
    const {events,messages:[sent],copies:[copy],result}=await worker(queue,options);
    assert.deepEqual(events,['smtp','sent','copy'],queue);
    assert.equal(result.sent,1);
    assert.equal(copy.job_id,uid);
    assert.equal(copy.queue,queue+'_mail_jobs');
    assert.equal(copy.subject,sent.subject);
    assert.equal(copy.hidden_links,queue!=='booking');
    assert.equal(copy.body,queue==='booking'?sent.text:sent.text.replace(/https?:\/\/\S+/g,hidden));
    assert.equal(copy.attachment_name,sent.attachments?.[0]?.filename??null);
    assert.equal(copy.attachment_text,sent.attachments?.[0]?.content??null);
    assert.doesNotMatch(JSON.stringify(copy),/PASTED|PERSONAL|token=|conversation=|<html/);
    if(queue==='website'&&!options?.contact)assert.ok(sent.text.includes(purchase));
    if(queue==='commerce'&&!options?.team)assert.match(copy.attachment_text,/Voorwaarden\nhttps:\/\/example.invalid\/privacy/);
    if(queue==='booking')assert.match(copy.body,/Breng je kaart mee\./);
  }
});

test('skipped, rejected and unconfirmed deliveries never get a copy, and a failed copy never triggers SMTP again',async()=>{
  for(const queue of ['website','commerce','booking','support']){
    if(queue!=='support'){
      const {copies,messages}=await worker(queue,{skip:true});
      assert.equal(copies.length,0);
      assert.equal(messages.length,0);
    }
    for(const failure of ['smtp','status','lost']){
      const {copies,messages}=await worker(queue,{failure});
      assert.equal(copies.length,0);
      assert.equal(messages.length,failure==='smtp'?0:1);
    }
    const {events,result}=await worker(queue,{failure:'copy'});
    assert.deepEqual(events,['smtp','sent','copy']);
    assert.equal(result.sent,1);
    assert.equal(result.failed,0);
  }
});

test('redaction also covers pasted links, encoded secrets and the attached terms without changing public URLs',async()=>{
  const inserted=[];
  const db={from:()=>({insert:row=>({abortSignal:async()=>{inserted.push(row);}})})};
  const privateLink='https://example.invalid/FUTURE';
  const publicLink='https://www.mygrowise.be/profielen/persoonlijkheidsprofiel-volwassenen';
  const personal=[privateLink,purchase,'/berichten/toegang?token=HIDDEN','https://user:pass@example.invalid/',
    'https://host.invalid/#access_token=HIDDEN','https://host.invalid/?x=1&amp;token_hash=HIDDEN',
    'https://host.invalid/welcome?redirect='+encodeURIComponent(encodeURIComponent(purchase)),
    'https://host.invalid/%61uth/v1/verify?code=HIDDEN','m'.repeat(43),
    'https://example.invalid/guest/HIDDEN','https://example.invalid/?access_token&#61;HIDDEN',
    'token = HIDDEN','Bearer HIDDEN','"refresh_token": "HIDDEN"'];
  const mail={subject:'Onderwerp '+purchase,text:['Dag Noor,',publicLink,...personal].join('\n')};
  const attachment={filename:'Voorwaarden.txt',content:'Voorwaarden '+publicLink+'\nhttps://example.invalid/?password=HIDDEN'};
  const copy={queue:'commerce_mail_jobs',jobId:uid,mail,attachment,privateLink};
  await saveCopy(db,copy);
  assert.equal(inserted[0].hidden_links,true);
  assert.equal(inserted[0].subject,'Onderwerp '+hidden);
  assert.equal(inserted[0].body,['Dag Noor,',publicLink,...personal.map(()=>hidden)].join('\n'));
  assert.equal(inserted[0].attachment_text,'Voorwaarden '+publicLink+'\n'+hidden);
  assert.ok(mail.text.includes(purchase));
  assert.ok(attachment.content.includes('HIDDEN'));
  await assert.doesNotReject(saveCopy({from(){throw new Error('offline');}},copy));
});
