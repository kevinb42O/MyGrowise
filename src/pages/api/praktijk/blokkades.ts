import type { APIRoute } from 'astro';
import { isTrustedFormOrigin } from '../../../lib/adminAuth';
import { agendaError, agendaUuid } from '../../../lib/agendaData';
import { BlockInputError } from '../../../lib/blockPattern';
import { blockContext, blockList, checkBlocks, rosterOptions } from '../../../lib/practiceBlocks';

export const prerender=false;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
function failure(cause:unknown) {
  if (cause instanceof BlockInputError) return json({error:cause.message},400);
  if (cause instanceof Error && cause.message==='agenda_changed') {
    return json({error:'Deze reeks is intussen gewijzigd. Vernieuw de pagina en open de reeks opnieuw.'},409);
  }
  const {message,status}=agendaError(cause);
  return json({error:message},status);
}
export const GET:APIRoute=async ({locals,url})=>{
  const user=locals.currentUser!;
  try {
    if (url.searchParams.get('options')==='roster') return json(await rosterOptions(user.practitionerId!));
    const id=url.searchParams.get('id');
    if (id && agendaUuid.test(id)) return json(await blockContext(user.practitionerId!,id));
    const page=Number(url.searchParams.get('page')||0);
    if (id || !Number.isSafeInteger(page) || page<0 || page>10000) throw new BlockInputError('Kies een geldige pagina of blokkade.');
    return json(await blockList(user.practitionerId!,user.sub,page,url.searchParams.get('kind')==='roster'));
  } catch (cause) { return failure(cause); }
};
export const POST:APIRoute=async ({locals,request})=>{
  if (!isTrustedFormOrigin(request)) return json({error:'Ongeldige aanvraag.'},403);
  const user=locals.currentUser!;
  try {
    const body=await request.json().catch(()=>null);
    return json(await checkBlocks(user.practitionerId!,user.sub,body));
  } catch (cause) { return failure(cause); }
};
