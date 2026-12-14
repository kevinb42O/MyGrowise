import type { APIRoute } from 'astro';
import { isTrustedFormOrigin } from '../../../../lib/adminAuth';
import { getSupabaseAdmin } from '../../../../lib/supabase/server';
import { recordOptions } from '../../../../lib/recordLink';

const uuid = (value:unknown) => typeof value === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const reply = (data:unknown,status=200) => Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const invalid = () => reply({error:'Controleer je keuze en probeer opnieuw.'},400);
const messages: Record<string,string> = {
  identity_changed: 'Het account of dossier is intussen gewijzigd of gekoppeld. Vernieuw de pagina en controleer de gegevens.',
  potential_patient_match: 'Er bestaat al een dossier met dit e-mailadres. Vernieuw de pagina en controleer dat dossier.',
  patient_archived: 'Herstel het gearchiveerde dossier voor je het koppelt.',
  identity_check_required: 'Controleer de identiteit en vul het bevestigde e-mailadres van het account in.',
  booking_patient_mismatch: 'Een afspraak hoort al bij een ander dossier of account. Controleer de afspraken eerst.',
  invalid_assignee: 'Kies een beschikbare behandelaar.',
  invalid_patient: 'Controleer de naam op het klantaccount. Een naam moet 2 tot 120 tekens bevatten.',
  email_required: 'Het account heeft nog geen e-mailadres.',
};

export const POST: APIRoute = async ({request,locals})=>{
  const user=locals.currentUser;
  if (!user?.roles.includes('super_admin') || !isTrustedFormOrigin(request)) return reply({error:'Geen toegang.'},403);
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return invalid();
  const body=await request.json().catch(()=>null);
  if (body?.action==='search') {
    if (!uuid(body.id) || !['account','record'].includes(body.kind) || typeof body.search!=='string' ||
      body.search.length>254 || !Number.isSafeInteger(body.page) || body.page<1) return invalid();
    try {
      return reply(await recordOptions(user,locals.requestId,body.kind,body.id,body.search,body.page));
    } catch {
      return reply({error:'Ophalen lukt nu niet. Probeer opnieuw.'},503);
    }
  }
  if (body?.action!=='confirm' || body.verified!==true || !uuid(body.account?.id) || body.account.kind!=='account'
    || typeof body.create!=='boolean' || (body.create ? body.record!==null : (!uuid(body.record?.id) || body.record.kind!=='record'))
    || (body.assignee!==null && (!body.create || !uuid(body.assignee)))
    || typeof body.check!=='string' || body.check.length>254) return invalid();
  const {data,error}=await getSupabaseAdmin().rpc('confirm_customer_record',{
    p_actor:user.sub,p_account:body.account,p_record:body.record,p_create:body.create,p_assignee:body.assignee,
    p_verified:true,p_email_check:body.check,p_request:locals.requestId || null,
  });
  if(error || !uuid(data)){
    const message = error && Object.hasOwn(messages,error.message) ? messages[error.message] : null;
    return reply({error:message || 'Koppelen lukt nu niet. Vernieuw de pagina en controleer de koppeling.'},message?409:503);
  }
  return reply({recordId:data});
};
