export const folders = ['inbox','sent','drafts','archive','trash','junk'] as const;
export type Folder = typeof folders[number];
export type MailFilter = 'all'|'unread'|'flagged';
export type ListQuery = {folder:Folder; page:number; search:string; filter:MailFilter; contact?:string};
// A symbol is carried by object spreads but never serialized in API responses.
export const reminderKey = Symbol('reminder');
export type Header = {
  [reminderKey]?:string; followUp?:string;
  id:string; folder:Folder; subject:string; date:string; from:string; fromName:string; to:string[]; replyTo?:string;
  read:boolean; flagged:boolean; attachments:boolean; isDraft?:boolean;
};
export type Attachment = {index:number; filename:string; size:number; contentType:string; cid?:string};
export type Detail = Header & {text:string; files:Attachment[]; messageId?:string; inReplyTo?:string; draftHtml?:string; multiRecipient?:boolean};
export type ListResult = {items:Header[]; page:number; hasMore:boolean; unread:number; datesUnavailable?:boolean};
export type Contact = {id:string; name:string; email:string; dossierUrl:string; agendaUrl:string; date?:string; time?:string; amount?:string};
export type Template = {id:string; name:string; subject:string; html:string};
export type Settings = {address:string; signature:string; iban:string; beneficiary:string; templates:Template[]; templatesUnavailable?:boolean};
export type Compose = {mode:'new'|'reply'|'forward'|'draft'; message?:Detail; contact?:Contact; to?:string};
export type ComposeProps = {initial:Compose; settings:Settings; onClose:()=>void; onDone:(notice:string)=>void; onTemplates:(templates:Template[])=>void};
export type SendResult = {status:'sent'|'failed'|'unknown'|'sending'|'draft'; notice:string; draftId?:string; previousDraftKept?:boolean};
export type MailboxProps = {settings:Settings; initialContact?:Contact; initialAutomatic?:boolean};
export const endpoint='/api/admin/mailbox';
export class MailValidationError extends Error {}
export async function mailApi<T>(body:FormData|Record<string,unknown>,signal?:AbortSignal):Promise<T>{
  const form=body instanceof FormData;
  const response=await fetch(endpoint,{method:'POST',body:form?body:JSON.stringify(body),headers:form?{}:{'content-type':'application/json'},cache:'no-store',signal});
  const data=await response.json().catch(()=>null);
  // These responses are issued before dispatch. It is safe to keep editing the same mail.
  if(response.status===401)throw new MailValidationError('Meld je opnieuw aan in een ander tabblad. Je kunt hier daarna verder.');
  if(response.status===403)throw new MailValidationError('Je hebt geen toegang tot deze mailbox.');
  if(response.status===413)throw new MailValidationError('Je bericht is te groot. Kort je tekst in of verwijder een bijlage.');
  if([400,409,422].includes(response.status)&&data?.error)throw new MailValidationError(data.error);
  if(!response.ok||!data)throw new Error(data?.error||'De mailbox is even niet bereikbaar. Controleer je verbinding.');
  return data as T;
}
export async function downloadFile(id:string,index:number):Promise<File>{
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'file',id,index}),cache:'no-store'});
  if(!response.ok)throw new Error((await response.json().catch(()=>null))?.error||'De bijlage kon niet worden opgehaald.');
  const blob=await response.blob();
  return new File([blob],decodeURIComponent(response.headers.get('x-filename')||'bijlage'),{type:response.headers.get('x-content-type')||blob.type});
}
