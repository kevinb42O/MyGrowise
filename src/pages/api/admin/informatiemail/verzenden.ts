import {waitUntil} from '@vercel/functions';
import type {APIRoute} from 'astro';
import {isTrustedFormOrigin} from '../../../../lib/adminAuth';
import {readAllAdminRows} from '../../../../lib/adminPagination';
import {getSupabaseAdmin} from '../../../../lib/supabase/server';
import {readTransferInput,transferContacts,type Contact} from '../../../../lib/transferMail';
import {deliverTransferMail,getTransferDelivery,transferSender} from '../../../../lib/transferDelivery';

export const prerender=false;
const reply=(status:number,result:object)=>Response.json(result,{status,headers:{'Cache-Control':'private, no-store'}});
const denied=()=>reply(403,{error:'Geen toegang.'});
const conflict=()=>reply(409,{error:'Het concept, de verzending of een dossier is intussen gewijzigd. Open de informatiemail opnieuw en controleer de status.'});
const unavailable=()=>reply(503,{error:'Het is niet zeker of de verzending is gestart. Controleer eerst de status.'});

export const GET:APIRoute=async({locals})=>{
  if (!locals.adminUser?.roles.includes('super_admin')) return denied();
  try {return reply(200,{delivery:await getTransferDelivery()});}
  catch {return reply(503,{error:'De verzendstatus is tijdelijk niet beschikbaar.'});}
};

export const POST:APIRoute=async({locals,request})=>{
  const actor=locals.adminUser;
  if(!actor?.roles.includes('super_admin') || !request.headers.get('origin') || !isTrustedFormOrigin(request)) return denied();
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return reply(415,{error:'Ongeldig formulier.'});
  const input=await request.json().catch(()=>null);
  if(!input || input.confirmed!==true || !['send','retry'].includes(input.action) ||
    !Number.isSafeInteger(input.revision) || input.revision<1 || input.revision>=2147483647)
    return reply(400,{error:'Controleer en bevestig de verzending.'});
  if(!transferSender(actor))return reply(409,{error:'De maildienst is niet beschikbaar. Probeer het later opnieuw.'});
  try {
    const db=getSupabaseAdmin();
    const common={p_actor:actor.sub,p_revision:input.revision};
    const retry=input.action==='retry';
    let result;
    if(retry){
      // A retry never takes replacement recipients, subject or text from the browser.
      if(Object.keys(input).some(key=>!['action','confirmed','revision'].includes(key)))
        return reply(400,{error:'Open de verzendstatus opnieuw.'});
      result=await db.rpc('retry_transfer_mail',common);
    }else{
      const draft=readTransferInput(input);
      if(!draft || draft.review || !draft.selection.length)
        return reply(400,{error:'Controleer de mail en kies minstens één ontvanger.'});
      const current=await readAllAdminRows<Contact>((start,end)=>db.from('patients').select('id,full_name,email,updated_at')
        .eq('status','active').order('id').range(start,end));
      const {stale,rows}=transferContacts(current,draft.selection);
      if(stale||new Set(rows.filter(r=>r.picked).map(r=>r.key)).size!==draft.selection.length) return conflict();
      result=await db.rpc('start_transfer_mail',{...common,p_subject:draft.subject,p_body:draft.body,p_selection:draft.selection});
    }
    if(result.error){
      if(result.error.message==='forbidden')return denied();
      if(['stale_draft','stale_selection','invalid_draft','transfer_started'].includes(result.error.message))return conflict();
      return unavailable();
    }
    if(!Number.isSafeInteger(result.data) || (!retry && result.data!==input.revision+1))return unavailable();
    if(retry && result.data<1)return conflict();
    // Start only this one mailing. A daily fallback can finish pending recipients if
    // this function is interrupted, even if the owner closes the browser immediately.
    const delivery=deliverTransferMail().catch(()=>console.error('transfer_mail_processing_interrupted'));
    if(import.meta.env.DEV)await delivery;
    else waitUntil(delivery);
    return reply(200,{started:true});
  }catch{return unavailable();}
};
export const ALL:APIRoute=()=>reply(405,{error:'Methode niet toegestaan.'});
