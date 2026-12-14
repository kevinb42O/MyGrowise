-- Roster windows grant selected offers time. Private blocks still veto every offer.
alter table public.availability_exceptions
  add column roster jsonb,
  drop constraint practice_block_day,
  add constraint practice_block_day check ((series_id is null)=(original_day is null)
    and (series_id is null or kind='unavailable' or roster is not null)
    and (roster is null or (kind='available' and jsonb_typeof(roster)='object')));
create index practice_roster_periods on public.availability_exceptions(practitioner_id,starts_at,ends_at)
  where roster is not null;

create function public.practice_roster_offers(p_owner uuid)
returns table(id uuid,name text,location text,duration integer)
language sql stable security invoker set search_path='' as $$
  select o.id,t.name,case when t.channel='online' then 'online' else 'in_person:'||trim(coalesce(t.location,'')) end,
    coalesce(o.duration_minutes,t.duration_minutes)::integer
  from public.practitioner_appointment_types o join public.appointment_types t on t.id=o.appointment_type_id
  where o.practitioner_id=p_owner and o.active and o.bookable and t.active
  order by t.name,o.id
$$;

-- Recompute offer membership at booking time so a changed location never leaks across windows.
create function practice_private.roster_slots(p_owner uuid,p_offer uuid,p_duration integer,p_days integer)
returns table(slot_start timestamptz, slot_end timestamptz)
language sql stable security invoker set search_path='' as $$
  with dates as (
    select timezone('Europe/Brussels',now())::date + n as day from generate_series(0,p_days) n
  ), windows as materialized (
    select e.starts_at a,e.ends_at b,e.roster
    from public.availability_exceptions e
    where e.practitioner_id=p_owner and e.roster is not null
      and e.starts_at >= timezone('Europe/Brussels',now())::date::timestamp at time zone 'Europe/Brussels'
      and e.starts_at < (timezone('Europe/Brussels',now())::date+p_days+1)::timestamp at time zone 'Europe/Brussels'
  ), weekly as (
    select (d.day+r.start_time) at time zone 'Europe/Brussels' a,
           (d.day+r.end_time) at time zone 'Europe/Brussels' b
    from dates d join public.availability_rules r on r.practitioner_id=p_owner and r.weekday=extract(isodow from d.day)
  ), allowed as (
    select w.a,w.b from windows w join public.practice_roster_offers(p_owner) o
      on o.id=p_offer and o.location=w.roster->>'location'
      and (w.roster->'offers'='null'::jsonb or (w.roster->'offers') ? o.id::text)
  )
  select t,t+make_interval(mins=>p_duration)
    from weekly r cross join lateral generate_series(r.a,r.b-make_interval(mins=>p_duration),interval '15 minutes') t
    where not exists(select 1 from windows w where w.a<t+make_interval(mins=>p_duration) and w.b>t)
  union all
  select t,t+make_interval(mins=>p_duration)
    from allowed r cross join lateral generate_series(r.a,r.b-make_interval(mins=>p_duration),interval '15 minutes') t
$$;

revoke all on function public.practice_roster_offers(uuid),practice_private.roster_slots(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.practice_roster_offers(uuid),practice_private.roster_slots(uuid,uuid,integer,integer) to service_role;

CREATE OR REPLACE FUNCTION practice_private.mijndiad_offer_slots_snapshot(p_offer uuid, p_days integer DEFAULT 30)
 RETURNS TABLE(practitioner_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with selected as (
 select p.id,coalesce(o.duration_minutes,t.duration_minutes) duration,s.minimum_notice_hours,s.booking_horizon_days
 from public.practitioner_appointment_types o join public.appointment_types t on t.id=o.appointment_type_id
 join public.practitioners p on p.id=o.practitioner_id join public.practitioner_settings s on s.practitioner_id=p.id
 where o.id=p_offer and o.active and o.bookable and t.active and p.active and s.requests_enabled
 ), candidates as (
 select p.id,x.slot_start starts_at,x.slot_end ends_at
 from selected p cross join lateral practice_private.roster_slots(
   p.id,p_offer,p.duration,least(greatest(coalesce(p_days,30),1),p.booking_horizon_days)) x
 ) select distinct c.id,c.starts_at,c.ends_at from candidates c join selected p on p.id=c.id
 where timezone('Europe/Brussels',c.starts_at)::date>timezone('Europe/Brussels',now())::date and c.starts_at>=now()+make_interval(hours=>p.minimum_notice_hours)
 and not exists(select 1 from public.bookings b where b.practitioner_id=c.id and b.status in ('pending','confirmed') and b.time_range&&tstzrange(c.starts_at,c.ends_at,'[)'))
 and not exists(select 1 from public.availability_exceptions e where e.practitioner_id=c.id and e.kind='unavailable' and tstzrange(e.starts_at,e.ends_at,'[)')&&tstzrange(c.starts_at,c.ends_at,'[)'))
 and not exists(select 1 from public.practice_calendar_events e where e.practitioner_id=c.id and e.status='confirmed' and tstzrange(e.starts_at,e.ends_at,'[)')&&tstzrange(c.starts_at,c.ends_at,'[)'))
 order by c.starts_at;
$function$;

CREATE OR REPLACE FUNCTION public.get_customer_reschedule_slots(p_customer uuid, p_booking uuid, p_days integer DEFAULT 90)
 RETURNS TABLE(starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_owner uuid; v_state jsonb;
begin
 select b.practitioner_id into v_owner from public.bookings b
 where b.id=p_booking and b.customer_user_id=p_customer and b.status='confirmed';
 if not found then return; end if;
 if practice_private.confirmed_email(p_customer) is null
 or not exists(select 1 from public.user_roles where user_id=p_customer and role='customer')
 or exists(select 1 from public.user_roles where user_id=p_customer and role<>'customer') then return; end if;
 v_state:=practice_private.ensure_mijndiad_fresh(v_owner,60);
 if v_state->>'usable'='false' or not practice_private.mijndiad_covers(v_owner,now()) then raise exception 'external_calendar_unavailable' using errcode='55000'; end if;
 return query
 with selected as (
   select b.id,b.offer_id,b.practitioner_id,b.starts_at original_start,
     (extract(epoch from (b.ends_at-b.starts_at))/60)::integer duration,
     s.minimum_notice_hours,s.booking_horizon_days
   from public.bookings b
   join public.practitioner_appointment_types o on o.id=b.offer_id and o.practitioner_id=b.practitioner_id
   join public.appointment_types t on t.id=o.appointment_type_id
   join public.practitioners p on p.id=b.practitioner_id
   join public.practitioner_settings s on s.practitioner_id=p.id
   where b.id=p_booking and b.customer_user_id=p_customer and b.status='confirmed'
     and b.starts_at>now() and b.starts_at>=now()+make_interval(hours=>s.minimum_notice_hours)
     and o.active and o.bookable and t.active and p.active and s.requests_enabled
 ), candidates as (
   select s.*,x.slot_start candidate_start,x.slot_end candidate_end
   from selected s cross join lateral practice_private.roster_slots(
     s.practitioner_id,s.offer_id,s.duration,least(greatest(coalesce(p_days,90),1),s.booking_horizon_days)) x
 ) select distinct c.candidate_start,c.candidate_end from candidates c
 where c.candidate_start<>c.original_start
   and practice_private.mijndiad_covers(v_owner,c.candidate_end)
   and c.candidate_start>=now()+make_interval(hours=>c.minimum_notice_hours)
   and not exists(select 1 from public.bookings b where b.practitioner_id=c.practitioner_id and b.id<>c.id
     and b.status in ('pending','confirmed') and b.time_range&&tstzrange(c.candidate_start,c.candidate_end,'[)'))
   and not exists(select 1 from public.availability_exceptions e where e.practitioner_id=c.practitioner_id and e.kind='unavailable'
     and tstzrange(e.starts_at,e.ends_at,'[)')&&tstzrange(c.candidate_start,c.candidate_end,'[)'))
   and not exists(select 1 from public.practice_calendar_events e where e.practitioner_id=c.practitioner_id and e.status='confirmed'
     and tstzrange(e.starts_at,e.ends_at,'[)')&&tstzrange(c.candidate_start,c.candidate_end,'[)'))
 order by c.candidate_start;
end; $function$;

-- The old untyped booking path cannot assign a location or appointment type.
CREATE OR REPLACE FUNCTION public.get_bookable_slots(p_practitioner_slug text, p_days integer DEFAULT 14)
 RETURNS TABLE(practitioner_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_owner uuid; v_state jsonb;
begin
  select p.id into v_owner from public.practitioners p where p.slug=lower(trim(p_practitioner_slug));
  v_state:=practice_private.ensure_mijndiad_fresh(v_owner,300);
  if v_state->>'usable'='false' or not practice_private.mijndiad_covers(v_owner,now()) then
    raise exception 'external_calendar_unavailable' using errcode='55000';
  end if;
  return query select s.* from practice_private.mijndiad_bookable_slots_snapshot(p_practitioner_slug,p_days) s
    where practice_private.mijndiad_covers(v_owner,s.ends_at)
      and not exists(select from public.availability_exceptions e where e.practitioner_id=v_owner
        and e.roster is not null and e.starts_at<s.ends_at and e.ends_at>s.starts_at);
end;
$function$;

-- Paginate groups, not individual dates. One daily series takes one place.
create function public.practice_roster_list(p_actor uuid,p_owner uuid,p_offset int)
returns table(id uuid, starts_at timestamptz, ends_at timestamptz, private_reason text,
 series_id uuid, definition jsonb, remaining bigint, roster jsonb)
language sql stable security invoker set search_path='' as $$
  with ranked as (
    select e.*, row_number() over w as pos,
      count(*) over (partition by coalesce(e.series_id,e.id)) as remaining
    from public.availability_exceptions e
    join public.practitioners p on e.practitioner_id=p.id and p.user_id=p_actor
    where p.id=p_owner and e.roster is not null and e.ends_at>now()
      and exists(select from public.user_roles where user_id=p_actor and role='practitioner')
    window w as (partition by coalesce(e.series_id,e.id) order by e.starts_at,e.id)
  )
  select r.id,r.starts_at,r.ends_at,r.private_reason,r.series_id,s.definition,r.remaining,r.roster
  from ranked r left join public.practice_block_series s on s.id=r.series_id
  where r.pos=1 order by r.starts_at,r.id limit 13 offset greatest(p_offset,0)
$$;


-- The server calculates the plan from civil dates. Both preview and apply use
-- these exact occupancy checks. Only apply serializes with the booking writers.
create or replace function public.practice_block_apply(p_actor uuid,p_owner uuid,p_plan jsonb,
  p_token uuid,p_fingerprint text,p_confirm_external boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_roster boolean := coalesce((p_plan->>'bookable')::boolean,false);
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
    where e.id=any(v_remove) and e.practitioner_id=p_owner and (case when v_roster then e.roster is not null else e.kind='unavailable' end)
    and e.series_id is not distinct from v_old
    and (e.starts_at>clock_timestamp() or (v_old is null and p_plan->>'action'='remove'));
  if v_count<>cardinality(v_remove) then raise exception 'agenda_changed' using errcode='40001'; end if;

  if v_roster and exists(
    select 1 from jsonb_to_recordset(v_items) x("start" timestamptz,"end" timestamptz,roster jsonb)
    where (x.start at time zone 'Europe/Brussels')::date<>(x.end at time zone 'Europe/Brussels')::date
      or not exists(select from public.practice_roster_offers(p_owner) o where o.location=x.roster->>'location'
        and make_interval(mins=>o.duration)<=x.end-x.start
        and (x.roster->'offers'='null'::jsonb or (x.roster->'offers') ? o.id::text))
      or (jsonb_typeof(x.roster->'offers')='array' and exists(
        select from jsonb_array_elements_text(x.roster->'offers') a(id)
        where not exists(select from public.practice_roster_offers(p_owner) o where o.location=x.roster->>'location'
          and o.id::text=a.id and make_interval(mins=>o.duration)<=x.end-x.start)))
  ) then raise exception 'invalid_roster' using errcode='22023'; end if;

  with slots as materialized (
    select x.day,x.start,x.end,tstzrange(x.start,x.end,'[)') as span
    from jsonb_to_recordset(v_items) x(day date,"start" timestamptz,"end" timestamptz)
  ), checked as (
    select s.day,case
      when v_roster and exists(select from public.availability_exceptions e where e.practitioner_id=p_owner
        and e.roster is not null and not (e.id=any(v_remove)) and e.starts_at<s.end and e.ends_at>s.start) then 'Bestaand roosterblok'
      when exists(select from slots b where b.day<>s.day and b.span && s.span) then 'Overlap binnen de reeks'
      when v_roster then null
      when exists(select from public.bookings b where b.practitioner_id=p_owner and b.status in ('pending','confirmed')
        and b.time_range && s.span) then 'Afspraak'
      when exists(select from public.practice_calendar_events e where e.practitioner_id=p_owner and e.status='confirmed'
        and e.starts_at<s.end and e.ends_at>s.start) then 'Agendamoment'
      when exists(select from public.availability_exceptions e where e.practitioner_id=p_owner
        and e.kind='unavailable' and not (e.id=any(v_remove)) and e.starts_at<s.end and e.ends_at>s.start) then 'Bestaande blokkade'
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
  insert into public.availability_exceptions(practitioner_id,kind,starts_at,ends_at,private_reason,series_id,original_day,adjusted,roster)
    select p_owner,case when v_roster then 'available' else 'unavailable' end,x.start,x.end,nullif(x.reason,''),
      case when x.detached is not true then v_new end,
      case when v_new is not null and x.detached is not true then x.day end,coalesce(x.adjusted,false),case when v_roster then x.roster end
    from jsonb_to_recordset(v_items) x("start" timestamptz,"end" timestamptz,day date,reason text,adjusted boolean,detached boolean,roster jsonb);
  insert into public.practice_block_receipts(practitioner_id,actor_id,token,fingerprint)
    values(p_owner,p_actor,p_token,p_fingerprint);
  insert into public.security_audit_log(actor_user_id,action,object_type,object_id,request_id,request_path,metadata)
    values(p_actor,(case when v_roster then 'availability.roster_' else 'availability.blocks_' end)||(p_plan->>'action'),'availability_exception',coalesce(v_new,v_old,p_owner)::text,
      p_token,'/api/praktijk/blokkades',jsonb_build_object('scope',p_plan->>'scope','removed',v_count,'added',jsonb_array_length(v_items)));
  return jsonb_build_object('saved',true);
end; $$;

revoke all on function public.practice_roster_list(uuid,uuid,int), public.practice_block_apply(uuid,uuid,jsonb,uuid,text,boolean)
  from public,anon,authenticated;
grant execute on function public.practice_roster_list(uuid,uuid,int), public.practice_block_apply(uuid,uuid,jsonb,uuid,text,boolean)
  to service_role;
notify pgrst,'reload schema';

-- Dashboard totals count distinct start times, never duplicate them across offers.
create function public.practice_workday_slots(p_practitioner_slug text,p_days integer)
returns table(practitioner_id uuid,starts_at timestamptz,ends_at timestamptz)
language plpgsql security invoker set search_path='' as $$
declare owner_id uuid;
begin
  select id into owner_id from public.practitioners where slug=p_practitioner_slug;
  if not exists(select from public.availability_exceptions e where e.practitioner_id=owner_id
    and e.roster is not null and e.ends_at>now() and e.starts_at<now()+make_interval(days=>p_days+1)) then
    return query select * from public.get_bookable_slots(p_practitioner_slug,p_days);
    return;
  end if;
  return query select owner_id,(s->>0)::timestamptz,min((s->>1)::timestamptz)
    from public.agenda_offer_availability(owner_id,now(),
      ((timezone('Europe/Brussels',now())::date+p_days) + time '23:59:59') at time zone 'Europe/Brussels') a
    cross join lateral jsonb_array_elements(a.slots) s
    group by 2 order by 2;
end; $$;
revoke all on function public.practice_workday_slots(text,integer) from public,anon,authenticated;
grant execute on function public.practice_workday_slots(text,integer) to service_role;
notify pgrst,'reload schema';
