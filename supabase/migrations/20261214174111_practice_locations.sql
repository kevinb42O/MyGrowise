-- A physical offer shares its base appointment type, but has its own identity,
-- booking link and availability. Existing offers and bookings keep their IDs.
create table public.practice_locations (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references public.practitioners(id) on delete cascade,
  name text not null check(length(trim(name)) between 2 and 70 and lower(trim(name))<>'online'),
  address text not null default '' check(length(address)<=125),
  active boolean not null default true,
  version uuid not null default gen_random_uuid(),
  unique(practitioner_id,id)
);
create unique index practice_locations_name on public.practice_locations(practitioner_id,lower(trim(name))) where active;
alter table public.practice_locations enable row level security;
revoke all on public.practice_locations from public,anon,authenticated;
grant select,insert,update on public.practice_locations to service_role;
alter table public.practitioner_appointment_types
  add column location_id uuid,
  add column location_linked boolean not null default true,
  add constraint offer_place foreign key(practitioner_id,location_id)
    references public.practice_locations(practitioner_id,id),
  drop constraint practitioner_appointment_type_practitioner_id_appointment_t_key,
  add constraint offer_identity unique nulls not distinct (practitioner_id,appointment_type_id,location_id);

create function practice_private.onsite_name(p_name text) returns text
language sql immutable security invoker set search_path='' as $$
 select regexp_replace(p_name,'[[:space:]]*[-–—][[:space:]]*online[[:space:]]*$','','i')
$$;

-- Propagate changes made through appointment management without re-enabling
-- an explicitly unlinked location or changing the duration of a booked session.
create function practice_private.sync_location_offers() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  update public.practitioner_appointment_types l set
    active=new.active and l.location_linked,bookable=new.bookable,duration_minutes=new.duration_minutes
  where l.practitioner_id=new.practitioner_id and l.appointment_type_id=new.appointment_type_id and l.location_id is not null;
  return new;
end; $$;
create trigger sync_location_offers after update of active,bookable,duration_minutes on public.practitioner_appointment_types
 for each row when (new.location_id is null) execute function practice_private.sync_location_offers();

-- Set the snapshot before the existing confirmation and reminder jobs are created.
create function practice_private.snapshot_booking_place() returns trigger
language plpgsql security invoker set search_path='' as $$
declare place record;
begin
  select l.name,l.address,l.active and o.active as usable into place
    from public.practitioner_appointment_types o join public.practice_locations l on l.id=o.location_id
    where o.id=new.offer_id and o.practitioner_id=new.practitioner_id;
  if found then
    if not place.usable then raise exception 'offer_unavailable' using errcode='22023'; end if;
    new.channel:='in_person';
    new.location:=concat_ws(' · ',place.name,nullif(place.address,''));
    new.instructions:='';
    new.appointment_name:=practice_private.onsite_name(new.appointment_name);
  end if;
  return new;
end; $$;
create trigger snapshot_booking_place before insert on public.bookings for each row
 when (new.offer_id is not null) execute function practice_private.snapshot_booking_place();

create function public.save_practice_location(p_actor uuid,p_owner uuid,p_id uuid,p_version uuid,
  p_name text,p_address text,p_types uuid[],p_archive boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  previous public.practice_locations%rowtype;
  selected uuid[]:=array(select distinct unnest(p_types));
  label text:=trim(regexp_replace(p_name,'[[:space:]]+',' ','g'));
  street text:=trim(regexp_replace(coalesce(p_address,''),'[[:space:]]+',' ','g'));
begin
  if not exists(select from public.practitioners p join public.user_roles u on u.user_id=p.user_id
    where p.id=p_owner and p.user_id=p_actor and u.role='practitioner') then
    raise exception 'not_allowed' using errcode='42501';
  end if;
  if label is null or length(label) not between 2 and 70 or lower(label)='online' or length(street)>125 then
    raise exception 'invalid_location' using errcode='22023';
  end if;
  if p_archive then selected:='{}'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
  select * into previous from public.practice_locations where practitioner_id=p_owner and id=p_id for update;
  if found then
    if previous.name=label and previous.address=street and previous.active=not p_archive
      and selected <@ array(select appointment_type_id from public.practitioner_appointment_types where location_id=p_id and location_linked)
      and selected @> array(select appointment_type_id from public.practitioner_appointment_types where location_id=p_id and location_linked)
      then return p_id; end if;
    if previous.version is distinct from p_version or not previous.active then
      raise exception 'location_changed' using errcode='40001';
    end if;
  elsif p_version is not null or p_archive then raise exception 'location_changed' using errcode='40001';
  end if;
  if exists(select from unnest(selected) t(id) where not exists(
    select from public.practitioner_appointment_types o join public.appointment_types a on a.id=o.appointment_type_id
    where o.practitioner_id=p_owner and o.location_id is null and o.appointment_type_id=t.id and o.active and a.active
  )) then raise exception 'invalid_offer' using errcode='22023'; end if;
  if exists(select from public.bookings b join public.practitioner_appointment_types o on o.id=b.offer_id
    where o.location_id=p_id and b.ends_at>now() and b.status in ('confirmed','pending')
      and (previous.name<>label or previous.address<>street or not (o.appointment_type_id=any(selected)))) then
    raise exception 'location_has_bookings' using errcode='22023';
  end if;
  if exists(select from public.availability_exceptions e where e.practitioner_id=p_owner
    and e.ends_at>now() and e.roster->>'location'='place:'||p_id::text and (
      p_archive or not exists(select from public.practitioner_appointment_types o join public.appointment_types a on a.id=o.appointment_type_id
        where o.practitioner_id=p_owner and o.location_id is null and o.appointment_type_id=any(selected)
          and o.active and o.bookable and a.active and make_interval(mins=>coalesce(o.duration_minutes,a.duration_minutes))<=e.ends_at-e.starts_at)
      or exists(select from public.practitioner_appointment_types o where o.location_id=p_id
        and (e.roster->'offers') ? o.id::text and not (o.appointment_type_id=any(selected)))
    )) then raise exception 'location_in_roster' using errcode='22023'; end if;
  if previous.id is null then
    insert into public.practice_locations(id,practitioner_id,name,address) values(p_id,p_owner,label,street);
  else
    update public.practice_locations set name=label,address=street,active=not p_archive,version=gen_random_uuid()
      where practitioner_id=p_owner and id=p_id;
  end if;
  update public.practitioner_appointment_types set active=false,location_linked=false
    where practitioner_id=p_owner and location_id=p_id and not (appointment_type_id=any(selected));
  insert into public.practitioner_appointment_types(practitioner_id,appointment_type_id,location_id,active,bookable,duration_minutes)
    select p_owner,o.appointment_type_id,p_id,o.active,o.bookable,o.duration_minutes
    from public.practitioner_appointment_types o where o.practitioner_id=p_owner and o.location_id is null
      and o.appointment_type_id=any(selected)
    on conflict on constraint offer_identity do update set active=excluded.active,location_linked=true,
      bookable=excluded.bookable,duration_minutes=excluded.duration_minutes;
  insert into public.security_audit_log(actor_user_id,action,object_type,object_id)
    values(p_actor,case when p_archive then 'practice_location.archived' else 'practice_location.saved' end,'practice_location',p_id::text);
  return p_id;
end; $$;

-- Hide unplanned physical variants from public catalogues and booking links.
create function public.scheduled_location_offers()
returns table(id uuid) language sql stable security invoker set search_path='' as $$
  select o.id from public.practitioner_appointment_types o where o.location_id is not null and o.active and o.bookable
    and exists(select from public.availability_exceptions e where e.practitioner_id=o.practitioner_id
      and e.roster is not null and e.roster->>'location'='place:'||o.location_id::text and e.ends_at>now()
      and (e.roster->'offers'='null'::jsonb or (e.roster->'offers') ? o.id::text))
$$;
revoke all on function public.scheduled_location_offers(),public.save_practice_location(uuid,uuid,uuid,uuid,text,text,uuid[],boolean),
  practice_private.onsite_name(text),practice_private.snapshot_booking_place(),practice_private.sync_location_offers() from public,anon,authenticated;
grant execute on function public.scheduled_location_offers(),public.save_practice_location(uuid,uuid,uuid,uuid,text,text,uuid[],boolean),
  practice_private.onsite_name(text) to service_role;

CREATE OR REPLACE FUNCTION public.save_appointment_type(p_actor uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_id uuid; v_group uuid; v_slug text;
begin
 if not public.is_practice_manager(p_actor) then raise exception 'not_allowed' using errcode='42501'; end if;
 v_id:=coalesce(nullif(p_data->>'id','')::uuid,gen_random_uuid());
 v_group:=nullif(p_data->>'group_id','')::uuid;
 if exists(select 1 from public.bookings b join public.practitioner_appointment_types o on o.id=b.offer_id where o.appointment_type_id=v_id)
 and exists(select 1 from public.appointment_types t where t.id=v_id and (t.treatment_group_id is distinct from v_group or t.session_kind is distinct from p_data->>'session_kind' or t.channel is distinct from p_data->>'channel')) then
 raise exception 'used_type_identity_change' using errcode='22023'; end if;
 if v_group is null then
   insert into public.treatment_groups(name,color) values(trim(p_data->>'group_name'),p_data->>'color') returning id into v_group;
 else
   update public.treatment_groups set color=p_data->>'color' where id=v_group;
   if not found then raise exception 'invalid_group' using errcode='22023'; end if;
 end if;
 v_slug:=coalesce((select slug from public.appointment_types where id=v_id), 'type-'||v_id::text);
 insert into public.appointment_types(id,slug,name,treatment_group_id,session_kind,channel,location,duration_minutes,active)
 values(v_id,v_slug,trim(p_data->>'name'),v_group,p_data->>'session_kind',p_data->>'channel',coalesce(p_data->>'location',''),(p_data->>'duration_minutes')::int,coalesce((p_data->>'active')::boolean,true))
 on conflict(id) do update set name=excluded.name,treatment_group_id=excluded.treatment_group_id,session_kind=excluded.session_kind,channel=excluded.channel,location=excluded.location,duration_minutes=excluded.duration_minutes,active=excluded.active,updated_at=now();
 update public.practitioner_appointment_types set active=false where appointment_type_id=v_id and location_id is null;
 insert into public.practitioner_appointment_types(practitioner_id,appointment_type_id,duration_minutes,active,bookable)
 select (item->>'practitioner_id')::uuid,v_id,nullif(item->>'duration_minutes','')::int,true,coalesce((item->>'bookable')::boolean,true)
 from jsonb_array_elements(coalesce(p_data->'offers','[]')) item
 on conflict on constraint offer_identity do update set active=true,duration_minutes=excluded.duration_minutes,bookable=excluded.bookable;
 insert into public.security_audit_log(actor_user_id,action,object_type,object_id) values(p_actor,'appointment_type.saved','appointment_type',v_id::text);
 return v_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.practice_roster_offers(p_owner uuid)
 RETURNS TABLE(id uuid, name text, location text, duration integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select o.id,case when o.location_id is null then t.name else practice_private.onsite_name(t.name) end,
    case when o.location_id is not null then 'place:'||o.location_id::text when t.channel='online' then 'online' else 'in_person:'||trim(coalesce(t.location,'')) end,
    coalesce(o.duration_minutes,t.duration_minutes)::integer
  from public.practitioner_appointment_types o join public.appointment_types t on t.id=o.appointment_type_id
  where o.practitioner_id=p_owner and o.active and o.bookable and t.active
  order by t.name,o.id
$function$;

CREATE OR REPLACE FUNCTION practice_private.roster_slots(p_owner uuid, p_offer uuid, p_duration integer, p_days integer)
 RETURNS TABLE(slot_start timestamp with time zone, slot_end timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
    where not exists(select from public.practitioner_appointment_types o where o.id=p_offer and o.location_id is not null)
      and not exists(select 1 from windows w where w.a<t+make_interval(mins=>p_duration) and w.b>t)
  union all
  select t,t+make_interval(mins=>p_duration)
    from allowed r cross join lateral generate_series(r.a,r.b-make_interval(mins=>p_duration),interval '15 minutes') t
$function$;

CREATE OR REPLACE FUNCTION public.agenda_offer_availability(p_practitioner uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS TABLE(offer_id uuid, offer_name text, slot_day date, slots jsonb)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_state jsonb; v_days integer;
begin
  if p_from >= p_to or p_to - p_from > interval '62 days' then raise exception 'invalid_range' using errcode='22023'; end if;
  if p_to <= now() then return; end if;
  v_state := practice_private.ensure_mijndiad_fresh(p_practitioner, 300);
  if v_state->>'usable'='false' or not practice_private.mijndiad_covers(p_practitioner, now()) then
    raise exception 'external_calendar_unavailable' using errcode='55000';
  end if;
  v_days := (p_to at time zone 'Europe/Brussels')::date - (now() at time zone 'Europe/Brussels')::date;
  return query
    select o.id, case when l.id is null then t.name else practice_private.onsite_name(t.name)||' · '||l.name end, (s.starts_at at time zone 'Europe/Brussels')::date,
      jsonb_agg(jsonb_build_array(s.starts_at,s.ends_at) order by s.starts_at)
    from public.practitioner_appointment_types o join public.appointment_types t on t.id = o.appointment_type_id
    left join public.practice_locations l on l.id=o.location_id
    cross join lateral practice_private.mijndiad_offer_slots_snapshot(o.id, v_days) s
    where o.practitioner_id = p_practitioner and o.active and o.bookable and t.active
      and s.starts_at < p_to and s.ends_at > p_from and practice_private.mijndiad_covers(p_practitioner, s.ends_at)
    group by o.id,t.name,l.id,(s.starts_at at time zone 'Europe/Brussels')::date;
end;
$function$;

notify pgrst,'reload schema';
