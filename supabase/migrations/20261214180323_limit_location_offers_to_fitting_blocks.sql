-- A roster open to all linked types may be shorter than some of them.
-- A full but correctly configured schedule can still show its empty state.
create or replace function public.scheduled_location_offers()
returns table(id uuid) language sql stable security invoker set search_path='' as $$
  select o.id from public.practitioner_appointment_types o
  join public.appointment_types t on t.id=o.appointment_type_id and t.active
  join public.practice_locations l on l.id=o.location_id and l.active
  where o.active and o.bookable and o.location_linked
    and exists(select from public.availability_exceptions e where e.practitioner_id=o.practitioner_id
      and e.roster is not null and e.roster->>'location'='place:'||o.location_id::text and e.ends_at>now()
      and make_interval(mins=>coalesce(o.duration_minutes,t.duration_minutes))<=e.ends_at-e.starts_at
      and (e.roster->'offers'='null'::jsonb or (e.roster->'offers') ? o.id::text))
  order by o.id
$$;
