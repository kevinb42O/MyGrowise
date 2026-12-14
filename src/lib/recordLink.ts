import { type UserSession } from './adminAuth';
import { getPatientStaff } from './clientRecords';
import { auditActor, writeSecurityAudit } from './securityAudit';
import { getSupabaseAdmin } from './supabase/server';

export type Kind = 'account' | 'record';
export type Identity = {
  id: string;
  kind: Kind;
  name: string | null;
  email: string | null;
  confirmed: boolean | null;
  archived: boolean;
  partner: string | null;
};
export type Options = {
  source: Identity;
  linked?: Identity | null;
  hasExact: boolean;
  taken: boolean;
  items: Identity[];
  total: number;
  staff: { id: string; name: string }[];
};

export async function recordOptions(user: UserSession, requestId: string | undefined, kind: Kind, id: string, search='', page=1): Promise<Options> {
  if (!user.roles.includes('super_admin')) throw new Error('not_allowed');
  await writeSecurityAudit({
    actor: auditActor(user,requestId,'/api/admin/clienten/koppeling'),
    action:'patient.link_candidates_viewed', objectType:kind === 'account' ? 'customer' : 'patient', objectId:id,
  });
  const { data,error } = await getSupabaseAdmin().rpc('dashboard_record_choices',{
    p_actor:user.sub,p_kind:kind,p_id:id,p_search:search,p_page:page,
  });
  if (error || !data?.source) throw new Error('source_unavailable');
  const staff = kind === 'account' && !data.source.partner && !data.hasExact && !data.taken
    ? (await getPatientStaff()).map(({id,name})=>({id,name})) : [];
  return { items:[],total:0,hasExact:false,...data,staff };
}
