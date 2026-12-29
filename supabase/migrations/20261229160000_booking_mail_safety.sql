-- Share exactly the same decision between the worker, the appointment page and retry_booking_mail.
-- PostgREST exposes this as an opt-in computed field, without returning the queued address.
create function public.booking_mail_disposition(j public.booking_mail_jobs)
returns text language sql stable security invoker set search_path = '' as $$
  select case
    when j.last_error = 'lease_expired'
      or (j.status = 'sending' and (j.lease_until is null or j.lease_until <= now()))
      or (j.status = 'sent' and j.sent_at is null) then 'unconfirmed'
    when not public.booking_mail_is_relevant(j.id) then 'obsolete'
    when not exists (
      select 1 from public.bookings b
      left join public.patients p on p.id=b.patient_id
      where b.id=j.booking_id
        and length(j.recipient) <= 254
        and j.recipient ~ '^[^[:space:][:cntrl:]<>@,;:"()\\]+@([a-zA-Z0-9-]+[.])+[a-zA-Z]{2,63}$'
        and lower(j.recipient)=lower(btrim(b.client_email))
        and (b.patient_id is null or (p.status='active' and lower(j.recipient)=lower(btrim(p.email))))
    ) then 'recipient_changed'
    when j.kind='reminder' and j.scheduled_for>now() then 'scheduled'
    else 'ready'
  end;
$$;
revoke all on function public.booking_mail_disposition(public.booking_mail_jobs) from public,anon,authenticated;
grant execute on function public.booking_mail_disposition(public.booking_mail_jobs) to service_role;

create or replace function public.booking_mail_is_current(p_job uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select from public.booking_mail_jobs j
    where j.id=p_job and public.booking_mail_disposition(j)='ready'
  );
$$;

-- An expired lease may mean SMTP accepted the message but the final database write never
-- returned. Leave these for individual review. Only pending work is automatically eligible.
create or replace function public.claim_booking_mail(p_limit integer default 10,p_booking uuid default null)
returns setof public.booking_mail_jobs language plpgsql security invoker set search_path = '' as $$
declare
  v_job public.booking_mail_jobs%rowtype;
  decision text;
begin
  p_limit := least(greatest(coalesce(p_limit,10),1),20);
  update public.booking_mail_jobs j
     set status='failed',lease_token=null,lease_until=null,last_error='lease_expired'
   where (p_booking is null or j.booking_id=p_booking) and j.status='sending'
     and (j.lease_until is null or j.lease_until<=now());
  update public.booking_mail_jobs j set status='superseded',lease_token=null,lease_until=null
   where (p_booking is null or j.booking_id=p_booking) and j.status='pending'
     and not public.booking_mail_is_relevant(j.id);

  for v_job in
    select j.* from public.booking_mail_jobs j
    where (p_booking is null or j.booking_id=p_booking)
      and j.status='pending' and j.attempts<6 and j.next_attempt_at<=now()
      and (j.kind<>'reminder' or j.scheduled_for<=now())
      and not exists(select 1 from public.booking_mail_jobs active where active.booking_id=j.booking_id
        and active.status='sending' and active.lease_until>now())
    order by j.created_at,j.id for update of j skip locked
  loop
    if pg_try_advisory_xact_lock(hashtextextended(v_job.booking_id::text,2)) and
      not exists (select 1 from public.booking_mail_jobs active where active.booking_id=v_job.booking_id
        and active.status='sending' and active.lease_until>now()) then
      decision := public.booking_mail_disposition(v_job);
      if decision in ('recipient_changed','unconfirmed') then
        update public.booking_mail_jobs set status='failed',lease_token=null,lease_until=null,
          last_error=case when decision='unconfirmed' then 'lease_expired' else 'recipient_changed' end
          where id=v_job.id;
      elsif decision='ready' then
        return query update public.booking_mail_jobs j set status='sending',attempts=j.attempts+1,
          lease_token=gen_random_uuid(),lease_until=now()+interval '5 minutes'
          where j.id=v_job.id returning j.*;
        p_limit := p_limit-1;
        exit when p_limit <= 0;
      end if;
    end if;
  end loop;
end;
$$;
