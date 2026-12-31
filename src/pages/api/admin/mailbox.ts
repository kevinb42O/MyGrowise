import type {APIRoute} from 'astro';
import {isTrustedFormOrigin} from '../../../lib/adminAuth';
import {websiteMailReady} from '../../../lib/commerce/websiteMail';
import {fillDates,saveDate} from '../../../lib/mailbox/followups';
import {validFollowUp} from '../../../lib/mailbox/followUpDate';
import {automaticMail,bookingExample,sentCopy} from '../../../lib/mailbox/automatic';
import {imap} from '../../../lib/mailbox/imap';
import {compose} from '../../../lib/mailbox/compose';
import {contacts,participants,editTemplate} from '../../../lib/mailbox/practice';
import {folders,type Folder,type MailFilter} from '../../../lib/mailbox/types';
import {Validation,check,cleanHtml,oneLine,validId,validAddress} from '../../../lib/mailbox/validation';

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const json=(data:unknown,status=200)=>Response.json(data,{headers,status});
const problem=(error:string,status=422)=>json({error},status);
const noAccess=()=>problem('Je hebt geen toegang tot deze mailbox.',403);
const unavailable=()=>problem('Je mailbox is even niet bereikbaar. Probeer straks opnieuw.',503);
const isFolder=(v:unknown):v is Folder=>folders.includes(v as Folder);

export const GET:APIRoute=async({locals})=>{
  if(!locals.currentUser?.roles.includes('super_admin'))return noAccess();
  if(!websiteMailReady())return unavailable();
  try{return json({unread:await imap.unread()});}catch{return unavailable();}
};

async function read(request:Request,multipart:boolean) {
  const max=multipart?3_250_000:300_000;
  check(request.body && !(Number(request.headers.get('content-length'))>max),'Dit bericht is te groot.');
  let size=0;
  const stream=request.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk,controller){
      size+=chunk.length;
      if(size>max)return controller.error(new Error('size'));
      controller.enqueue(chunk);
    }
  }));
  const r=new Response(stream,{headers:{'content-type':request.headers.get('content-type')!}});
  try{return multipart ? await r.formData() : await r.json() as Record<string,unknown>;}
  catch{throw new Validation('Je bericht is te groot of onvolledig. Controleer je tekst en bijlagen.');}
}

export const POST:APIRoute=async({locals,request})=>{
  const owner=locals.currentUser;
  if(!owner?.roles.includes('super_admin')||!request.headers.has('origin')||!isTrustedFormOrigin(request))return noAccess();
  try{
    const type=request.headers.get('content-type')||'';
    const multipart=/^multipart\/form-data\s*;/i.test(type);
    check(multipart||/^application\/json(?:;|$)/i.test(type));
    const input=await read(request,multipart);
    if(input instanceof FormData)return websiteMailReady()?json(await compose(owner,input)):unavailable();
    check(input && typeof input==='object'&&!Array.isArray(input));
    const {action,id,folder,search,contact,flag,value,index}=input;
    // Reading the history does not require access to Webnode.
    if(action==='automatic')return json(await automaticMail(input));
    if(action==='sentCopy')return json(await sentCopy(input.queue,id));
    if(action==='bookingExample')return json(await bookingExample(id));
    if(!websiteMailReady())return unavailable();
    if(action==='template'||action==='deleteTemplate')return json(await editTemplate(owner.sub,input));
    if(action==='contacts'){
      check(typeof search==='string');
      return json(await contacts({search}));
    }
    if(action==='list'){
      const {filter,page}=input;
      check(isFolder(folder)&&typeof search==='string'&&oneLine(search,200));
      check(contact===undefined||(typeof contact==='string'&&validAddress(contact)));
      check(typeof page==='number'&&Number.isSafeInteger(page)&&page>=1&&page<=100000);
      check(typeof filter==='string'&&['all','unread','flagged'].includes(filter));
      return json(await imap.list({folder,search,contact,filter:filter as MailFilter,page},items=>fillDates(owner.sub,items)));
    }
    check(typeof id==='string'&&validId.test(id));
    if(action==='conversation')return json(await imap.conversation(id));
    if(action==='schedule'){
      check(/^(inbox|sent|archive):/.test(id));
      check(validFollowUp(input.date),'Kies vandaag of een latere datum.');
      const key=await imap.mark(id,'flagged',true);
      check(key);
      await saveDate(owner.sub,key,input.date);
      return json({ok:true});
    }
    if(action==='open'){
      const mail=await imap.open(id);
      if(mail.draftHtml)mail.draftHtml=cleanHtml(mail.draftHtml);
      const [matches,datesUnavailable]=await Promise.all([
        participants(mail).catch(()=>null),fillDates(owner.sub,[mail]).then(()=>false,()=>true),
      ]);
      return json({...mail,datesUnavailable,contacts:matches??[],contactsUnavailable:matches===null});
    }
    if(action==='file'){
      check(typeof index==='number'&&Number.isSafeInteger(index)&&index>=0);
      const file=await imap.file(id,index);
      const name=encodeURIComponent(file.filename.toWellFormed()).replaceAll("'","%27");
      const stream=new Blob([Uint8Array.from(file.content)]).stream();
      return new Response(stream,{headers:{...headers,'Content-Type':'application/octet-stream',
        'Content-Disposition':"attachment; filename*=UTF-8''"+name,'Content-Security-Policy':"default-src 'none'; sandbox",
        'X-Filename':name,'X-Content-Type':file.contentType}});
    }
    if(action==='mark'){
      check((flag==='read'||flag==='flagged')&&typeof value==='boolean');
      const key=await imap.mark(id,flag,value);
      if(key && flag==='flagged' && !value)await saveDate(owner.sub,key,null);
    }else if(action==='move'){
      check(isFolder(folder)&&['archive','inbox','trash','junk','drafts'].includes(folder));
      await imap.move(id,folder);
    }else throw new Validation('Onbekende mailboxactie.');
    return json({ok:true});
  }catch(e){
    if(e instanceof Validation)return problem(e.message);
    switch((e as Error)?.message){
      case 'mailbox_invalid':return problem('Controleer je zoekopdracht en probeer opnieuw.');
      case 'message_missing':return problem('Dit bericht werd verplaatst of verwijderd. Vernieuw je mailbox.',409);
      case 'attachment_missing':return problem('Deze bijlage is niet meer beschikbaar.',409);
      case 'message_large':return problem('Dit bericht is te groot. Open het in Webnode-webmail.');
      case 'mailbox_changed':return problem('Je mailbox is gewijzigd. Vernieuw eerst je overzicht.',409);
      default:return unavailable();
    }
  }
};
