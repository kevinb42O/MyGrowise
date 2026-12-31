import {compileLetter} from './mime';
import {renderLetter} from './letter';
import {getSupabaseAdmin} from '../supabase/server';
import {definitiveFailure,practiceSender} from '../practiceMail';
import type {UserSession} from '../adminAuth';
import {recordFilesError,attachmentType} from '../recordMail';
import {verifiedExtension} from './attachmentValidation';
import type {Detail,SendResult} from './types';
import {Validation,asText,check,cleanHtml,oneLine,uuid,validAddress,validId} from './validation';
import {contacts} from './practice';
import {imap} from './imap';
import {transmit,saveSent} from './transport';
import {imageCids,unreadableImage} from './inlineImages';

const fields=new Set(['action','to','subject','html','files','images','requestKey','contactId','draftId','replyId','confirmedTo']);
type Receipt={status:SendResult['status'];stored:boolean;removed:boolean;previous_draft?:string;created_at?:string;draftId?:string};
function result(receipt:Receipt):SendResult {
  const {stored,removed,previous_draft}=receipt;
  const status=receipt.status==='sending' && Date.parse(receipt.created_at||'')<Date.now()-120000?'unknown':receipt.status;
  const old=previous_draft&&!removed?' Het oude concept staat mogelijk nog in Concepten.':'';
  switch(status){
    case 'sent':return {status,previousDraftKept:!!old,notice:(stored?'Mail verstuurd.':'Mail verstuurd. De kopie kon niet worden bevestigd in Verzonden. Verstuur deze mail niet opnieuw.')+old};
    case 'draft':return {status,draftId:receipt.draftId,previousDraftKept:!!old,notice:'Concept bewaard.'+old};
    case 'failed':return {status,notice:'Je mail is niet verstuurd. Controleer het adres en probeer opnieuw.'};
    case 'sending':return {status,notice:'Je opdracht wordt nog verwerkt. Controleer straks je mailbox.'};
    default:return {status:'unknown',notice:'Je opdracht kon niet worden bevestigd. Controleer je mailbox en vraag zo nodig de ontvanger of de mail is aangekomen voordat je opnieuw verstuurt.'};
  }
}
export async function compose(user:UserSession,form:FormData):Promise<SendResult>{
  const from=import.meta.env.SUPPORT_FROM_EMAIL?.trim();
  const sender=practiceSender(user);
  check(user.roles.includes('super_admin') && sender && from && validAddress(from),'Mailen is momenteel niet beschikbaar.');
  for(const name of form.keys())check(fields.has(name) && (name==='files'||name==='images'||(form.getAll(name).length===1&&typeof form.get(name)==='string')));
  const field=(k:string)=>String(form.get(k)??'');
  const kind=field('action'),key=field('requestKey'),draftId=field('draftId'),replyId=field('replyId');
  check((kind==='send'||kind==='draft') && uuid.test(key));
  const draft=kind==='draft';
  const subject=field('subject').trim(),to=field('to').trim(),contactId=field('contactId');
  check((draft&&!to)||validAddress(to),'Vul één geldig e-mailadres in.');
  check((draft||subject) && oneLine(subject,150),'Vul een onderwerp in van maximaal 150 tekens.');
  check(field('html').length<=50000,'Kort de tekst van je mail in.');
  const html=cleanHtml(field('html')),text=asText(html);
  check(draft||text,'Schrijf eerst een bericht.');
  check(draft||!/{{[^{}]*}}/.test(subject+text),'Vul alle velden van je sjabloon in.');
  check(!draftId||(validId.test(draftId)&&draftId.startsWith('drafts:')));
  check(!replyId||validId.test(replyId));
  const images=form.getAll('images');
  const cids=imageCids(html);
  check(images.length===cids.length,'Een afbeelding ontbreekt. Voeg ze opnieuw toe.');
  const files=[...images,...form.getAll('files')];
  check(files.every((f):f is File=>typeof f!=='string'));
  const invalid=recordFilesError(files);
  if(invalid)throw new Validation(invalid);
  const attachments=[];
  // Decode one file at a time to bound memory even for three large photos.
  for(const [index,file] of files.entries()){
    const contentType=attachmentType(file)!;
    const cid=cids[index];
    check(!cid||contentType==='image/jpeg'||contentType==='image/png','Kies een JPG of PNG voor je afbeelding.');
    const content=Buffer.from(await file.arrayBuffer());
    check(await verifiedExtension(contentType,content),contentType==='application/pdf'
      ? 'Een bijlage is beschadigd of van het verkeerde type.' : unreadableImage);
    attachments.push({contentType,filename:file.name,content,cid});
  }

  const db=getSupabaseAdmin();
  const messageId='<mailbox-'+key+'@mygrowise.be>';
  const previous=async()=>{
    const {data,error}=await db.from('mailbox_actions').select('status,stored,removed,previous_draft,created_at')
      .eq('actor',user.sub).eq('request_key',key).eq('kind',kind).maybeSingle();
    if(error)throw error;
    if(!data)return null;
    const response=result(data);
    // A client may retry the same request after losing the response. IMAP owns
    // the new UID. Recover it only for an exact match, never append a second copy.
    if(draft && (response.status==='draft' || response.status==='unknown')){
      const {items,hasMore}=await imap.list({folder:'drafts',filter:'all',page:1,search:messageId});
      if(!hasMore && items.length===1 && items[0].isDraft){
        const found=await imap.open(items[0].id);
        if(found.messageId===messageId)return result({...data,status:'draft',draftId:found.id});
      }
    }
    return response;
  };
  const existing=await previous();
  if(existing)return existing;
  let original:Detail|undefined;
  if(draftId){
    original=await imap.open(draftId);
    check(original.folder==='drafts'&&!original.multiRecipient,'Open dit concept in Webnode om alle ontvangers te behouden.');
    // Check the previous envelope too, including a save from an older tab.
    const previousTo=original.to[0]?.trim().toLowerCase();
    if(previousTo && previousTo!==to.toLowerCase()){
      check(form.has('confirmedTo') && field('confirmedTo')===to,
        'De ontvanger van je concept is gewijzigd. Open je concept opnieuw en controleer voor wie de mail bedoeld is.');
    }
  }
  if(replyId && replyId!==draftId)original=await imap.open(replyId);
  const ref=original?.folder==='drafts'?original.inReplyTo:original?.messageId;
  const inReplyTo=ref&&/^<[^<>\s\p{Cc}]{1,250}>$/u.test(ref)?ref:undefined;
  const raw=await compileLetter({
    from,to,replyTo:from,subject,inReplyTo,
    messageId,attachments,
    text:draft?text:text+'\n\n'+sender.signature,
    html:draft?html:renderLetter(html,sender.signature)
  });
  if(contactId){
    const person=(await contacts({id:contactId}))[0];
    check(person && person.email.toLowerCase()===to.toLowerCase(),'Het dossier of mailadres is gewijzigd. Controleer de ontvanger opnieuw.');
  }
  const receipt:Receipt={status:'sending',stored:false,removed:false,previous_draft:draftId||undefined};
  const claim=await db.from('mailbox_actions').insert({actor:user.sub,request_key:key,kind,previous_draft:draftId||null});
  if(claim.error){
    if(claim.error.code!=='23505')throw claim.error;
    const duplicate=await previous();
    if(duplicate)return duplicate;
    throw new Validation('Dit concept is al verwerkt in een ander venster. Vernieuw eerst je mailbox.');
  }
  // From here no transport, IMAP or database error may prompt the user to retry blindly.
  try{
    if(draft){
      receipt.draftId=await imap.append('drafts',raw);
      receipt.status='draft'; receipt.stored=true;
    }else{
      await transmit(raw,from,to);
      receipt.status='sent';
      receipt.stored=await saveSent(raw);
    }
  }catch(e){receipt.status=!draft&&definitiveFailure(e)?'failed':'unknown';}
  if(draftId && receipt.stored){
    try{await imap.removeDraft(draftId);receipt.removed=true;}catch{/* The replacement succeeded. Keep the warning. */}
  }
  try{
    await db.from('mailbox_actions').update({status:receipt.status,stored:receipt.stored,removed:receipt.removed})
      .eq('actor',user.sub).eq('request_key',key);
  }catch{/* The claim still excludes any concurrent or repeated send. */}
  return result(receipt);
}
