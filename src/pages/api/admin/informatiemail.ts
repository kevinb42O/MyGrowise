import type {APIRoute} from 'astro';
import {isTrustedFormOrigin} from '../../../lib/adminAuth';
import {getSupabaseAdmin} from '../../../lib/supabase/server';
import {readTransferInput,transferContacts,type Contact} from '../../../lib/transferMail';
import {readAllAdminRows} from '../../../lib/adminPagination';

export const prerender=false;
const reply=(status:number,result:object)=>Response.json(result,{status,headers:{'Cache-Control':'private, no-store'}});
const conflict=()=>reply(409,{error:'Het concept of een dossier is intussen veranderd. Bewaar je eigen tekst en vernieuw de pagina om de adressen opnieuw te controleren.'});

// Saving is always inert. The old approval button must never turn into a send button.
export const POST:APIRoute=async({locals,request})=>{
  const actor=locals.adminUser;
  if(!actor?.roles.includes('super_admin')||!isTrustedFormOrigin(request))return reply(403,{error:'Geen toegang.'});
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return reply(415,{error:'Ongeldig formulier.'});
  const input=readTransferInput(await request.json().catch(()=>null));
  if(!input)return reply(400,{error:'Controleer het onderwerp, de tekst en je keuze van ontvangers.'});
  if(input.review)return reply(409,{error:'Je werkt in een oude versie. Open de informatiemail opnieuw om zelf te versturen.'});
  try {
    const db=getSupabaseAdmin();
    if(input.selection.length) {
      const current=await readAllAdminRows<Contact>((start,end)=>db.from('patients').select('id,full_name,email,updated_at')
        .eq('status','active').order('id').range(start,end));
      const {stale,rows}=transferContacts(current,input.selection);
      const addresses=new Set(rows.filter(r=>r.picked).map(r=>r.key));
      if(stale||addresses.size!==input.selection.length)return conflict();
    }
    const {data,error}=await db.rpc('save_transfer_mail_draft',{p_actor:actor.sub,p_revision:input.revision,
      p_subject:input.subject,p_body:input.body,p_selection:input.selection,p_review:false});
    if(error?.message==='stale_draft'||error?.message==='stale_selection'||error?.message==='transfer_started')return conflict();
    if(error||data!==input.revision+1)throw new Error('save_failed');
    return reply(200,{revision:data,reviewed:false});
  }catch{return reply(503,{error:'Opslaan is niet bevestigd. Je tekst staat hier nog. Controleer het concept voor je opnieuw opslaat.'});}
};
