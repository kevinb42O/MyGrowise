import {getSupabaseAdmin} from '../supabase/server';
import {getWiseManualDetails} from '../wiseCheckout';
import {paymentIban} from '../paymentRequest';
import {practiceSender} from '../practiceMail';
import type {UserSession} from '../adminAuth';
import type {Contact,Settings,Template,Detail} from './types';
import {asText,check,cleanHtml,oneLine,uuid,validAddress} from './validation';

export async function templates(actor:string):Promise<Template[]> {
  const {data,error}=await getSupabaseAdmin().from('mailbox_templates')
    .select('id,name,subject,html').eq('actor',actor).order('name');
  if(error)throw error;
  return (data||[]).map(t=>({...t,html:cleanHtml(t.html)}));
}
export async function editTemplate(actor:string,input:Record<string,unknown>) {
  const table=getSupabaseAdmin().from('mailbox_templates');
  const {id,action}=input;
  if(id || action==='deleteTemplate')check(typeof id==='string' && uuid.test(id));
  if(action==='deleteTemplate'){
    const {error}=await table.delete().eq('actor',actor).eq('id',id).select('id').single();
    if(error)throw error;
  }else{
    const {name,subject,html}=input;
    check(typeof name==='string' && name.trim() && oneLine(name,80),'Kies een korte naam voor het sjabloon.');
    check(typeof subject==='string' && oneLine(subject,150));
    check(typeof html==='string' && html.length<=50000);
    const safe=cleanHtml(html);
    check(!/<img\b/i.test(safe),'Afbeeldingen horen bij één mail. Voeg ze toe nadat je het sjabloon hebt ingevuld.');
    check(asText(safe) && safe.length<=50000,'Vul de tekst van je sjabloon in.');
    const values={name:name.trim(),subject:subject.trim(),html:safe};
    const query=id?table.update(values).eq('actor',actor).eq('id',id):table.insert({...values,actor});
    const {error}=await query.select('id').single();
    if(error)throw error;
  }
  return templates(actor);
}

export async function settings(user:UserSession):Promise<Settings> {
  const sender=practiceSender(user);
  const address=import.meta.env.SUPPORT_FROM_EMAIL?.trim();
  if(!sender||!address||!validAddress(address)||!user.roles.includes('super_admin'))throw new Error('mailbox_unavailable');
  const bank=getWiseManualDetails();
  const personal = await templates(user.sub).catch(()=>null);
  return {address,signature:sender.signature,iban:bank?paymentIban(bank.iban):'',
    beneficiary:bank?.accountName||'',templates:personal??[],templatesUnavailable:personal===null};
}

type Lookup = {id:string}|{address:string}|{search:string};
const literal=(s:string)=>s.replace(/[\\%_]/g,'\\$&');
export async function contacts(lookup:Lookup):Promise<Contact[]> {
  const db=getSupabaseAdmin();

  const profiles=new Map<string,Contact>();
  const load=async(column:'id'|'email'|'full_name', value:string)=>{
    const base=db.from('patients').select('id,full_name,email').eq('status','active').not('email','is',null);
    const q=column==='id'?base.eq(column,value):base.ilike(column,value);
    const {data,error}=await q.order('full_name').limit(15);
    if(error)throw error;
    for(const row of data||[]){
      const email=row.email?.trim(), id=row.id;
      if(!email||!validAddress(email)||!uuid.test(id))continue;
      if('address' in lookup&&email.toLowerCase()!==lookup.address.toLowerCase())continue;
      profiles.set(id,{id,name:row.full_name||'Naam ontbreekt',email,dossierUrl:'/admin/clienten/'+id,
        agendaUrl:'/admin/agenda#vervolg=client/'+id});
    }
  };
  if('id' in lookup) {
    check(uuid.test(lookup.id));
    await load('id',lookup.id);
  } else if('address' in lookup) {
    if(!validAddress(lookup.address))return [];
    await load('email',literal(lookup.address));
  } else {
    const term=lookup.search.trim();
    if(!term||!oneLine(term,254))return [];
    const key='%'+literal(term.replaceAll('*',''))+'%';
    if(key==='%%')return [];
    await Promise.all([load('full_name',key),load('email',key)]);
  }
  const found=[...profiles.values()].sort((a,b)=>a.name.localeCompare(b.name,'nl')).slice(0,15);
  if(!found.length)return found;
  const {data,error}=await db.from('bookings').select('patient_id,starts_at').in('patient_id',found.map(p=>p.id))
    .eq('status','confirmed').gte('starts_at',new Date().toISOString()).order('starts_at');
  if(error)throw error;
  for(const person of found){
    const row=data?.find(b=>b.patient_id===person.id);
    if(!row)continue;
    const when=new Date(row.starts_at);
    person.date=when.toLocaleDateString('nl-BE',{dateStyle:'long',timeZone:'Europe/Brussels'});
    person.time=when.toLocaleTimeString('nl-BE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Brussels'});
  }
  return found;
}

export async function participants(message:Detail) {
  const own=import.meta.env.SUPPORT_FROM_EMAIL.trim().toLowerCase();
  const outbound=message.folder==='sent'||message.folder==='drafts'||message.from.toLowerCase()===own;
  const address=message.replyTo && message.replyTo.toLowerCase()!==own && message.folder!=='sent' && message.folder!=='drafts'
    ? message.replyTo : outbound ? (message.to.length===1 ? message.to[0] : '') : message.from;
  if(!address||address.toLowerCase()===own)return [];
  return contacts({address});
}
