-- Existing availability_exceptions remain the sole source of blocked intervals.
create table public.practice_block_series (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references public.practitioners(id) on delete cascade,
  version uuid not null default gen_random_uuid(),
  definition jsonb not null check (jsonb_typeof(definition)='object'),
  unique(practitioner_id,id)
);
create table public.practice_block_receipts (
  practitioner_id uuid not null references public.practitioners(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  token uuid not null,
  fingerprint text not null,
  created_at timestamptz not null default now(),
  primary key (practitioner_id,actor_id,token)
);
alter table public.practice_block_series enable row level security;
alter table public.practice_block_receipts enable row level security;
revoke all on public.practice_block_series, public.practice_block_receipts from public,anon,authenticated;
grant select,insert,update on public.practice_block_series to service_role;
grant select,insert on public.practice_block_receipts to service_role;

alter table public.availability_exceptions
  add column series_id uuid,
  add column original_day date,
  add column adjusted boolean not null default false,
  add constraint practice_block_owner foreign key (practitioner_id,series_id)
    references public.practice_block_series(practitioner_id,id) on delete cascade,
  add constraint practice_block_day check ((series_id is null)=(original_day is null) and (series_id is null or kind='unavailable')),
  add constraint practice_block_unique unique(series_id,original_day);

-- Old clients may still post 'unblock'. Series membership can only be changed
-- through the versioned transaction, not through the standalone delete action.
create function practice_private.protect_series_member() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if old.series_id is not null and pg_trigger_depth()=1 and
     current_setting('mygrowise.block_series',true) is distinct from old.series_id::text then
    raise exception 'agenda_changed' using errcode='40001';
  end if;
  return old;
end; $$;
revoke all on function practice_private.protect_series_member() from public,anon,authenticated;
create trigger protect_series_member before delete on public.availability_exceptions
for each row when (old.series_id is not null) execute function practice_private.protect_series_member();

-- Paginate groups, not individual dates. One daily series takes one place.
create function public.practice_block_list(p_actor uuid,p_owner uuid,p_offset int)
returns table(id uuid, starts_at timestamptz, ends_at timestamptz, private_reason text,
 series_id uuid, definition jsonb, remaining bigint)
language sql stable security invoker set search_path='' as $$
  with ranked as (
    select e.*, row_number() over w as pos,
      count(*) over (partition by coalesce(e.series_id,e.id)) as remaining
    from public.availability_exceptions e
    join public.practitioners p on e.practitioner_id=p.id and p.user_id=p_actor
    where p.id=p_owner and e.kind='unavailable' and e.ends_at>now()
      and exists(select from public.user_roles where user_id=p_actor and role='practitioner')
    window w as (partition by coalesce(e.series_id,e.id) order by e.starts_at,e.id)
  )
  select r.id,r.starts_at,r.ends_at,r.private_reason,r.series_id,s.definition,r.remaining
  from ranked r left join public.practice_block_series s on s.id=r.series_id
  where r.pos=1 order by r.starts_at,r.id limit 13 offset greatest(p_offset,0)
$$;

-- The server calculates the plan from civil dates. Both preview and apply use
-- these exact occupancy checks. Only apply serializes with the booking writers.
create function public.practice_block_apply(p_actor uuid,p_owner uuid,p_plan jsonb,
  p_token uuid,p_fingerprint text,p_confirm_external boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_old uuid := (p_plan->>'series')::uuid;
  v_new uuid;
  v_remove uuid[] := array(select jsonb_array_elements_text(p_plan->'remove')::uuid);
  v_items jsonb := p_plan->'items';
  v_previous text;
  v_problems jsonb;
  v_coverage boolean;
  v_count int;
begin
  if not exists(select from public.practitioners p join public.user_roles r on r.user_id=p.user_id
    where p.id=p_owner and p.user_id=p_actor and r.role='practitioner') then
    raise exception 'not_allowed' using errcode='42501';
  end if;
  if jsonb_typeof(v_items) is distinct from 'array' or jsonb_array_length(v_items)>366
    or cardinality(v_remove)>366 or p_plan->>'action' not in ('create','edit','remove','extend')
    or (p_plan->>'action'='remove' and jsonb_array_length(v_items)>0)
    or (p_plan->>'action'='create' and (v_old is not null or cardinality(v_remove)>0))
    or exists(select from jsonb_to_recordset(v_items) x("start" timestamptz,"end" timestamptz,day date,reason text)
      where x.start is null or x.end is null or x.day is null or x.start>=x.end
        or x.end-x.start>interval '367 days' or char_length(x.reason)>80) then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  if p_token is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
    select fingerprint into v_previous from public.practice_block_receipts
      where practitioner_id=p_owner and actor_id=p_actor and token=p_token;
    if found then
      if v_previous is distinct from p_fingerprint then raise exception 'idempotency_conflict' using errcode='22023'; end if;
      return jsonb_build_object('saved',true);
    end if;
  end if;
  if v_old is not null and not exists(select from public.practice_block_series
    where id=v_old and practitioner_id=p_owner and version=(p_plan->>'version')::uuid) then
    raise exception 'agenda_changed' using errcode='40001';
  end if;
  select count(*) into v_count from public.availability_exceptions e
    where e.id=any(v_remove) and e.practitioner_id=p_owner and e.kind='unavailable'
    and e.series_id is not distinct from v_old
    and (e.starts_at>clock_timestamp() or (v_old is null and p_plan->>'action'='remove'));
  if v_count<>cardinality(v_remove) then raise exception 'agenda_changed' using errcode='40001'; end if;

  with slots as materialized (
    select x.day,x.start,x.end,tstzrange(x.start,x.end,'[)') as span
    from jsonb_to_recordset(v_items) x(day date,"start" timestamptz,"end" timestamptz)
  ), checked as (
    select s.day,case
      when exists(select from public.bookings b where b.practitioner_id=p_owner and b.status in ('pending','confirmed')
        and b.time_range && s.span) then 'Afspraak'
      when exists(select from public.practice_calendar_events e where e.practitioner_id=p_owner and e.status='confirmed'
        and e.starts_at<s.end and e.ends_at>s.start) then 'Agendamoment'
      when exists(select from public.availability_exceptions e where e.practitioner_id=p_owner
        and e.kind='unavailable' and not (e.id=any(v_remove)) and e.starts_at<s.end and e.ends_at>s.start) then 'Bestaande blokkade'
      when exists(select from slots b where b.day<>s.day and b.span && s.span) then 'Overlap binnen de reeks'
    end as problem from slots s
  )
  select coalesce(jsonb_object_agg(day,problem) filter(where problem is not null),'{}'::jsonb),
    coalesce((select practice_private.mijndiad_covers(p_owner,max(s.end)) from slots s having count(*)>0),true)
  into v_problems,v_coverage from checked;
  if p_token is null or v_problems<>'{}'::jsonb or (not v_coverage and not coalesce(p_confirm_external,false)) then
    return jsonb_build_object('saved',false,'conflicts',v_problems,'external',not v_coverage);
  end if;
  if (jsonb_array_length(v_items)=0 and p_plan->>'action'<>'remove')
    or (cardinality(v_remove)=0 and p_plan->>'action' in ('edit','remove')) then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  if v_old is not null then
    update public.practice_block_series set definition=p_plan->'previous',version=gen_random_uuid()
      where id=v_old and practitioner_id=p_owner;
    perform set_config('mygrowise.block_series',v_old::text,true);
  end if;
  delete from public.availability_exceptions where practitioner_id=p_owner and id=any(v_remove);
  perform set_config('mygrowise.block_series','',true);
  if jsonb_typeof(p_plan->'next')='object' then
    insert into public.practice_block_series(practitioner_id,definition) values(p_owner,p_plan->'next') returning id into v_new;
  elsif p_plan->>'scope'='one' or p_plan->>'action'='extend' then
    v_new:=v_old;
  end if;
  insert into public.availability_exceptions(practitioner_id,kind,starts_at,ends_at,private_reason,series_id,original_day,adjusted)
    select p_owner,'unavailable',x.start,x.end,nullif(x.reason,''),
      case when x.detached is not true then v_new end,
      case when v_new is not null and x.detached is not true then x.day end,coalesce(x.adjusted,false)
    from jsonb_to_recordset(v_items) x("start" timestamptz,"end" timestamptz,day date,reason text,adjusted boolean,detached boolean);
  insert into public.practice_block_receipts(practitioner_id,actor_id,token,fingerprint)
    values(p_owner,p_actor,p_token,p_fingerprint);
  insert into public.security_audit_log(actor_user_id,action,object_type,object_id,request_id,request_path,metadata)
    values(p_actor,'availability.blocks_'||(p_plan->>'action'),'availability_exception',coalesce(v_new,v_old,p_owner)::text,
      p_token,'/api/praktijk/blokkades',jsonb_build_object('scope',p_plan->>'scope','removed',v_count,'added',jsonb_array_length(v_items)));
  return jsonb_build_object('saved',true);
end; $$;

revoke all on function public.practice_block_list(uuid,uuid,int), public.practice_block_apply(uuid,uuid,jsonb,uuid,text,boolean)
  from public,anon,authenticated;
grant execute on function public.practice_block_list(uuid,uuid,int), public.practice_block_apply(uuid,uuid,jsonb,uuid,text,boolean)
  to service_role;
notify pgrst,'reload schema';
