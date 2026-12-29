import type {APIRoute} from 'astro';
import {getPatientReference} from '../../../../../lib/clientRecords';
import {getSupabaseAdmin} from '../../../../../lib/supabase/server';
import {sessionDateRange} from '../../../../../lib/brusselsTime';
export const prerender=false;
export const GET:APIRoute=async({locals,params,url})=>{
 const patient=await getPatientReference(locals.currentUser!,params.id||'',locals.requestId);
 if(!patient)return new Response('Dossier niet gevonden.',{status:404});
 const from=url.searchParams.get('van')||'',to=url.searchParams.get('tot')||'';
 let period;
 try { period=sessionDateRange(from,to); }
 catch { return new Response('Controleer de datums. De einddatum mag niet vóór de begindatum liggen.',{status:400}); }
 const rows:string[]=[`Uitgevoerde sessies — ${patient.fullName}`,''];
 for(let offset=0;;offset+=1000){
 let query=getSupabaseAdmin().from('bookings').select('id,starts_at,appointment_name,practitioners(name)').eq('patient_id',patient.id).eq('status','completed').order('starts_at').order('id').range(offset,offset+999);
 if(period.from)query=query.gte('starts_at',period.from);
 if(period.until)query=query.lt('starts_at',period.until);
 const {data,error}=await query;if(error)return new Response('Sessiedata konden niet worden geladen.',{status:503});
 rows.push(...(data||[]).map((b:any)=>`${new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels',dateStyle:'medium',timeStyle:'short'}).format(new Date(b.starts_at))} — ${b.appointment_name} — ${b.practitioners?.name||'Therapeut'}`));
 if(!data||data.length<1000)break;
 }
 return new Response(rows.join('\n'),{headers:{'content-type':'text/plain; charset=utf-8','content-disposition':'attachment; filename="sessiedata.txt"','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
};
