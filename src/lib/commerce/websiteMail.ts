import nodemailer from 'nodemailer';
import {getSupabaseAdmin} from '../supabase/server';
import {supportMailReady} from '../supportMail';
import {makePurchaseLink} from './purchases';
import {renderMessage,renderTextEmail} from '../emailTemplate';
import {saveCopy} from '../mailbox/saveCopy';
export const captureMail=()=>!import.meta.env.PROD&&import.meta.env.WEBSITE_MAIL_MODE==='capture';
export const websiteMailReady=()=>captureMail()||supportMailReady();
export type WebsiteMailAttachment = {filename:string;content:string|Buffer;contentType:string};
export async function sendWebsiteEmail(to:string,subject:string,text:string,replyTo='info@mygrowise.be',messageId?:string,html=renderTextEmail(subject,text),attachments:WebsiteMailAttachment[]=[],smtpPort:465|587=465){
 if(import.meta.env.DEV&&captureMail()){
  const {captureEmail}=await import('./captureMail');
  return captureEmail(to,subject,text,replyTo,messageId,html,attachments);
 }
 if(!supportMailReady())throw new Error('mail_unavailable');
 // The owner can find personal dossier and payment correspondence alongside mailbox replies.
 // Keep automatic access links, notifications and bulk delivery out of the personal mailbox.
 if(import.meta.env.PROD && messageId?.startsWith('<practice-')){
  const {compileLetter}=await import('../mailbox/mime');
  const {transmit,saveSent}=await import('../mailbox/transport');
  const from=import.meta.env.SUPPORT_FROM_EMAIL;
  const raw=await compileLetter({from,to,replyTo,subject,messageId,attachments,text,html});
  await transmit(raw,from,to);
  // Failure to file a copy must never trigger SMTP redelivery.
  await saveSent(raw);
  return;
 }
 const transport=nodemailer.createTransport({host:'smtp.mail.webnode.com',port:smtpPort,secure:smtpPort===465,...(smtpPort===587?{requireTLS:true}:{}),auth:{user:import.meta.env.SUPPORT_SMTP_USER,pass:import.meta.env.SUPPORT_SMTP_PASSWORD},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:10000});
 try{await transport.sendMail({from:`MyGrowise <${import.meta.env.SUPPORT_FROM_EMAIL}>`,to,replyTo,subject,text,html,messageId,attachments});}finally{transport.close();}
}
export async function queueWebsiteMail(kind:'contact'|'purchase_access',payload:Record<string,string>,submission?:string){
 if(kind==='purchase_access'){
  const {data,error}=await getSupabaseAdmin().from('website_mail_jobs').insert({kind,payload}).select('id').single();
  if(error||!data)throw new Error('mail_queue_failed');return data.id as string;
 }
 const {error}=await getSupabaseAdmin().from('website_mail_jobs').upsert({kind,payload,submission_key:submission||null},{onConflict:'submission_key',ignoreDuplicates:true});if(error)throw new Error('mail_queue_failed');
}
export async function deliverWebsiteMail(limit=10,immediateJobId?:string){
 if(!websiteMailReady())return {sent:0,failed:0,configured:false};
 const db=getSupabaseAdmin();await db.from('website_mail_jobs').update({status:'failed',lease_until:null}).eq('status','sending').gte('attempts',6).lt('lease_until',new Date().toISOString());// Claim a freshly requested access mail directly, so an older backlog cannot delay it.
 // The conditional update competes safely with the cron worker; only one lease wins.
 const {data,error}=immediateJobId?await db.from('website_mail_jobs')
  .update({status:'sending',attempts:1,lease_token:immediateJobId,lease_until:new Date(Date.now()+5*60000).toISOString()})
  .eq('id',immediateJobId).eq('kind','purchase_access').eq('status','pending').eq('attempts',0).select('*')
  :await db.rpc('claim_website_mail',{p_limit:limit});if(error)throw new Error('mail_claim_failed');let sent=0,failed=0;
 for(const job of data||[]){try{
  const p=job.payload as Record<string,string>;
  let mail:ReturnType<typeof renderMessage>|undefined;
  let privateLink:string|undefined;
  let recipientName=job.kind==='contact'?'MyGrowise-team':'';
  let clientName=job.kind==='contact'?String(p.name||''):'';
  if(job.kind==='contact'){
   mail=renderMessage('Nieuw bericht via de website — MyGrowise',{
    title:'Iemand schreef je via de website',preheader:'Je kan rechtstreeks op deze mail antwoorden.',
    paragraphs:['Als je op deze mail antwoordt, gaat je bericht rechtstreeks naar de afzender.'],
    details:[['Van',p.name],['E-mailadres',p.email],['Onderwerp',p.category]],
    sections:[{title:'Bericht',body:p.body}],
   });
   await sendWebsiteEmail('info@mygrowise.be',mail.subject,mail.text,p.email,undefined,mail.html);
  }else{
   const contact=await db.from('orders').select('id,contact_snapshot').eq('contact_snapshot->>email',p.email).limit(1);
   if(contact.error)throw new Error('buyer_lookup');
   const known=await db.from('commerce_buyers').select('id,first_name,last_name').eq('email',p.email).limit(1);
   if(known.error)throw new Error('buyer_lookup');
   if(known.data?.length||contact.data?.length){
    const buyer=known.data?.[0];
    const contactName=contact.data?.[0]?.contact_snapshot;
    clientName=[contactName?.first_name||buyer?.first_name,contactName?.last_name||buyer?.last_name].filter(Boolean).join(' ').trim();
    recipientName=clientName;
    privateLink=await makePurchaseLink(p.email,p.next);
    const book=p.next?.startsWith('/aankopen/boeken/')===true;
    mail=renderMessage(book?'Je persoonlijke link naar je boek — MyGrowise':'Je persoonlijke link naar Mijn aankopen — MyGrowise',{
     title:book?'Hier is de link naar je boek':'Hier is je link naar Mijn aankopen',
     preheader:'Je kan de link één keer gebruiken, binnen 30 minuten.',
     paragraphs:book?['Open de link op het toestel waarop je wil lezen. Zodra Virginie je betaling heeft bevestigd, kan je het hele boek lezen. Je hebt geen account of activatiecode nodig.']
       :['Je kan meteen naar je aankopen, ook zonder account of wachtwoord. Je vindt er ook de uitleg en de rapporten die al voor je klaarstaan.'],
     action:{label:book?'Open mijn boek':'Open mijn aankopen',url:privateLink},
     note:'Deze link is alleen voor jou. Hij werkt één keer en is 30 minuten geldig. Deel hem dus niet. Heb je geen link gevraagd? Dan mag je deze mail negeren.',
    });
    await sendWebsiteEmail(p.email,mail.subject,mail.text,undefined,undefined,mail.html);
   }
  }
  const done=await db.from('website_mail_jobs').update({
   status:'sent',sent_at:mail?new Date().toISOString():null,delivery_outcome:mail?'sent':'skipped',
   recipient_email_snapshot:mail?(job.kind==='contact'?'info@mygrowise.be':p.email):null,
   recipient_name_snapshot:mail?recipientName||null:null,client_name_snapshot:mail?clientName||null:null,lease_until:null,
  },{count:'exact'}).eq('id',job.id).eq('lease_token',job.lease_token);
  if(done.error)throw new Error('mail_status_failed');
  if(mail){
   sent++;
   if(done.count===1)await saveCopy(db,{queue:'website_mail_jobs',jobId:job.id,mail,privateLink});
  }
 }catch{await db.from('website_mail_jobs').update({status:job.attempts>=6?'failed':'pending',next_attempt_at:new Date(Date.now()+Math.min(2**job.attempts*60000,21600000)).toISOString(),lease_until:null}).eq('id',job.id).eq('lease_token',job.lease_token);failed++;}}
 await db.from('commerce_access_tokens').delete().lt('expires_at',new Date().toISOString());
 await db.from('commerce_sessions').delete().lt('expires_at',new Date().toISOString());
 await db.from('website_mail_jobs').delete().eq('status','sent').lt('created_at',new Date(Date.now()-365*86400000).toISOString());
 return {sent,failed,configured:true};
}
