import { createHash } from 'node:crypto';
import { z } from 'zod';
import { getSupabaseAdmin } from './supabase/server';
import { ensurePracticeCalendarFresh } from './mijndiadSync';
import { prepareBlocks } from './blockPlan';
import { BlockInputError, type Block, type BlockContext, type Change, type Series, type Preview, validDay } from './blockPattern';

const day = z.string().refine(validDay);
const local = z.string().regex(/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/).refine(v=>validDay(v.slice(0,10)));
const changeSchema = z.object({
  action:z.enum(['create','edit','remove','extend']), scope:z.enum(['one','from','all']),
  id:z.uuid().nullable(), version:z.uuid().nullable(), skip:z.array(day).max(366),
  pattern:z.object({
    roster:z.object({location:z.string().max(212),offers:z.array(z.uuid()).max(500).nullable()}).optional(),
    start:local, end:local, allDay:z.boolean(), reason:z.string().trim().max(80),
    repeat:z.enum(['once','day','week','month']), interval:z.number().int().min(1).max(366),
    days:z.array(z.number().int().min(1).max(7)).max(7).transform(v=>[...new Set(v)].sort()),
    monthly:z.enum(['date','ordinal','last']), stop:z.enum(['until','count']),
    until:z.string().max(10), count:z.number().int().min(1).max(366),
  }),
});
const command = z.object({
  change:changeSchema, save:z.boolean(), token:z.uuid(), fingerprint:z.string().length(64).optional(),
  acceptWarnings:z.boolean().default(false),
});
const digest = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fields = 'id,starts_at,ends_at,private_reason,series_id,original_day,adjusted,roster';

export async function blockContext(owner:string, id:string): Promise<BlockContext> {
  const db = getSupabaseAdmin();
  const base = () => db.from('availability_exceptions').select(fields).eq('practitioner_id',owner).or('kind.eq.unavailable,roster.not.is.null');
  const {data:current,error} = await base().eq('id',id).maybeSingle();
  if (error) throw error;
  if (!current) throw new Error('not_found');
  if (!current.series_id) return {current,version:null,series:null,future:[current]};
  const {data,error:seriesError} = await db.from('practice_block_series').select('definition,version')
    .eq('practitioner_id',owner).eq('id',current.series_id).single();
  if (seriesError) throw seriesError;
  const {data:future,error:rowsError}=await base().eq('series_id',current.series_id)
    .gt('starts_at',new Date().toISOString()).order('original_day').limit(367);
  if (rowsError) throw rowsError;
  return {current,series:data.definition,version:data.version,future:future||[]};
}

export type BlockSummary = Pick<Block,'roster'|'id'|'starts_at'|'ends_at'|'private_reason'|'series_id'> & {
  definition:Series|null; remaining:number;
};
export async function rosterOptions(owner:string) {
  const {data,error}=await getSupabaseAdmin().rpc('practice_roster_offers',{p_owner:owner});
  if (error) throw error;
  if (!data.some((o:{location:string})=>o.location.startsWith('place:'))) return data;
  const places=await getSupabaseAdmin().from('practice_locations').select('id,name').eq('practitioner_id',owner).eq('active',true);
  if (places.error) throw places.error;
  const names=new Map((places.data||[]).map(row=>['place:'+row.id,row.name]));
  return data.map((o:{location:string})=>({...o,place:names.get(o.location)}));
}
export async function blockList(owner:string, actor:string, page:number, bookable=false) {
  const {data,error} = await getSupabaseAdmin().rpc(bookable?'practice_roster_list':'practice_block_list',{p_actor:actor,p_owner:owner,p_offset:page*12});
  if (error) throw error;
  return {offers:bookable?await rosterOptions(owner):[],rows:(data as BlockSummary[]).slice(0,12),more:data.length>12};
}

export async function checkBlocks(owner:string, actor:string, body:unknown) {
  const parsed=command.safeParse(body);
  if (!parsed.success) throw new BlockInputError('Controleer de datums, uren en het aantal herhalingen (1 tot 366).');
  const {change,save,token,fingerprint,acceptWarnings}=parsed.data;
  const db=getSupabaseAdmin();
  const receipt=digest([change,fingerprint]);
  if (save) {
    const {data,error}=await db.from('practice_block_receipts').select('fingerprint')
      .eq('practitioner_id',owner).eq('actor_id',actor).eq('token',token).maybeSingle();
    if (error) throw error;
    if (data) {
      if (data.fingerprint!==receipt) throw new Error('idempotency_conflict');
      return {saved:true};
    }
  }
  const context=change.id ? await blockContext(owner,change.id) : null;
  const plan=prepareBlocks(change satisfies Change,context,Date.now());
  const signature=digest([change,plan.payload]);
  if (save && signature!==fingerprint) throw new Error('agenda_changed');
  const freshness=plan.payload.items.length ? await ensurePracticeCalendarFresh(owner,{required:false,maxAgeSeconds:60}) : null;
  const unavailable=!!freshness && (!freshness.usable || (freshness.sync?.coverageUncertain ?? 0)>0 || (freshness.sync?.pendingMissing ?? 0)>0);
  const valid=change.action==='remove' || (plan.dates.some(d=>!d.skipped) && !plan.dates.some(d=>!d.skipped && d.conflict));
  const apply=save && valid && (acceptWarnings || (!unavailable && !plan.warnings.length));
  const {data,error}=await db.rpc('practice_block_apply',{
    p_actor:actor,p_owner:owner,p_plan:plan.payload,p_token:apply?token:null,
    p_fingerprint:receipt,p_confirm_external:acceptWarnings,
  });
  if (error?.message==='invalid_roster') throw new BlockInputError('Controleer de locatie en de duur. Elk geselecteerd afspraaktype moet op deze locatie boekbaar zijn en binnen het blok passen.');
  if (error) throw error;
  if (data.saved) return {saved:true};
  const dates=plan.dates.map(d=>({...d,conflict:d.conflict || data.conflicts[d.day]}));
  for (const item of plan.payload.items.filter(item=>item.detached)) {
    if (data.conflicts[item.day]) throw new BlockInputError('Een eerder verplaatst moment overlapt. Pas dat moment eerst afzonderlijk aan.');
  }
  const preview:Preview={dates,removed:plan.removed,missing:plan.missing,warnings:plan.warnings,label:plan.label,
    fingerprint:signature,external:unavailable||data.external};
  return {saved:false,preview};
}
