import { renderMessage } from './emailTemplate.ts';

export type Contact = {id:string; full_name:string; email:string|null; updated_at:string};
export type Selection = {id:string; version:string};
export type TransferDraft = {revision:number; subject:string; body:string; selection:Selection[]; reviewed_at:string|null};
export const subjectLimit=150;
export const bodyLimit=4000;
const address=/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function usableTransferAddress(email:string) {
  return email.length<=254 && address.test(email) && !email.includes('..') && !/^\.|\.@/.test(email)
    && !/(?:^|\.)(?:invalid|localhost|test)$|@example\.(?:org|net|com)$|@mygrowise\.be$/i.test(email);
}

export function transferContacts(contacts: Contact[], selected:Selection[]) {
  const chosen=new Map(selected.map(s=>[s.id,s.version]));
  const counts=new Map<string,number>();
  const entries=contacts.map(contact=>{
    const email=(contact.email||'').trim();
    const key=email.toLowerCase();
    const usable=usableTransferAddress(email);
    if(usable) counts.set(key,(counts.get(key)||0)+1);
    return {...contact,email,key,usable};
  });
  const rows=entries.map(c=>({...c,shared:(counts.get(c.key)||0)>1,
    picked:c.usable && chosen.get(c.id)===c.updated_at}));
  const current=rows.filter(c=>c.picked);
  return {rows,unique:counts.size,stale:selected.length-current.length};
}

export function readTransferInput(input:unknown) {
  if(!input || typeof input!=='object')return null;
  const {revision,subject,body,selection,review}=input as Record<string,unknown>;
  if(typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<1||revision>=2147483647||
    typeof subject!=='string'||!subject.trim()||subject.length>subjectLimit||/[\p{Cc}\u2028\u2029]/u.test(subject)||
    typeof body!=='string'||!body.trim()||body.length>bodyLimit||/[\u0000-\u0008\u000b-\u001f\u007f]/.test(body)||
    typeof review!=='boolean'||!Array.isArray(selection)||(review&&!selection.length))return null;
  const ids=new Set<string>();
  const picked:Selection[]=[];
  for(const entry of selection){
    if(typeof entry?.id!=='string'||!/^([a-f0-9]{8})-([a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(entry.id)
      || typeof entry.version!=='string'||!/^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(entry.version)
      ||!Number.isFinite(Date.parse(entry.version))||new Date(entry.version.slice(0,10)+'T00:00:00Z').toISOString().slice(0,10)!==entry.version.slice(0,10)
      ||ids.has(entry.id.toLowerCase()))return null;
    ids.add(entry.id.toLowerCase());
    picked.push({id:entry.id,version:entry.version});
  }
  return {revision,subject:subject.trim(),body:body.trim(),selection:picked,review};
}

export function transferMessage(subject:string,body:string) {
  return renderMessage(subject.trim(),{
    title:subject.trim(),preheader:'Zo vind je je afspraken terug bij MyGrowise.',
    greeting:'Dag,',paragraphs:body.trim().split(/\n\s*\n/),
    action:{label:'Bekijk mijn afspraken',url:'https://www.mygrowise.be/account/begeleiding'},
    signature:'Hartelijke groeten,\nVirginie van MyGrowise',
  });
}
