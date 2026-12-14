import type { APIRoute } from 'astro';
import { z } from 'zod';
import { isTrustedFormOrigin } from '../../../lib/adminAuth';
import { getSupabaseAdmin } from '../../../lib/supabase/server';

export const prerender=false;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
const input=z.object({
  id:z.uuid(), version:z.uuid().nullable(), archive:z.boolean(),
  name:z.string().trim().min(2).max(70), address:z.string().trim().max(125),
  types:z.array(z.uuid()).max(500),
});
const unavailable=()=>json({error:'De locaties zijn tijdelijk niet bereikbaar. Probeer opnieuw.'},503);

export const GET:APIRoute=async({locals})=>{
  const owner=locals.currentUser!.practitionerId!;
  const db=getSupabaseAdmin();
  try {
    const [places,offers]=await Promise.all([
      db.from('practice_locations').select('id,name,address,version').eq('practitioner_id',owner).eq('active',true).order('name'),
      db.from('practitioner_appointment_types').select('appointment_type_id,location_id,location_linked,active,bookable,duration_minutes,appointment_types!inner(name,active,duration_minutes)')
        .eq('practitioner_id',owner).order('id'),
    ]);
    if(places.error||offers.error) return unavailable();
    const types=offers.data.filter((o:any)=>!o.location_id && o.active && o.appointment_types.active).map((o:any)=>({
      id:o.appointment_type_id,name:o.appointment_types.name.replace(/\s*[-–—]\s*online\s*$/i,''),
      duration:o.duration_minutes??o.appointment_types.duration_minutes,bookable:o.bookable,
    })).sort((a,b)=>a.name.localeCompare(b.name,'nl'));
    const locations=places.data.map(p=>({...p,types:offers.data
      .filter(o=>o.location_id===p.id && o.location_linked && types.some(t=>t.id===o.appointment_type_id))
      .map(o=>o.appointment_type_id)}));
    return json({locations,types});
  } catch {return unavailable();}
};

export const POST:APIRoute=async({request,locals})=>{
  if(!isTrustedFormOrigin(request)) return json({error:'Ongeldige aanvraag.'},403);
  const parsed=input.safeParse(await request.json().catch(()=>null));
  if(!parsed.success) return json({error:'Controleer de locatienaam, het adres en de gekozen afspraaktypes.'},400);
  const user=locals.currentUser!;
  const {id,version,archive,name,address,types}=parsed.data;
  try {
    const {error}=await getSupabaseAdmin().rpc('save_practice_location',{
      p_actor:user.sub,p_owner:user.practitionerId,p_id:id,p_version:version,p_name:name,p_address:address,p_types:types,p_archive:archive,
    });
    if(!error) return json({saved:true,id});
    if(error.code==='23505') return json({error:'Je hebt al een locatie met deze naam. Kies een andere naam of bewerk de bestaande locatie.'},409);
    if(error.code==='40001') return json({error:'Deze locatie is intussen gewijzigd. Vernieuw de pagina en open ze opnieuw.'},409);
    if(error.message==='location_in_roster') return json({error:'Een toekomstig roosterblok gebruikt deze locatie of een gekozen afspraaktype. Pas eerst dat roosterblok aan.'},409);
    if(error.message==='location_has_bookings') return json({error:'Er staan nog afspraken op deze locatie. De naam, het adres en de betrokken afspraaktypes blijven behouden.'},409);
    if(error.message==='invalid_offer') return json({error:'Een gekozen afspraaktype is niet meer actief. Vernieuw de pagina.'},409);
    if(error.message==='invalid_location') return json({error:'Kies een fysieke locatienaam van minstens twee tekens. Online is al beschikbaar.'},400);
    return unavailable();
  } catch {return unavailable();}
};
