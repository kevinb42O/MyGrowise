-- One reviewed mailing. Retry revisions are independent from the frozen draft.
create table public.transfer_mail_delivery (
  singleton boolean primary key default true check(singleton),
  revision integer not null check(revision>0),
  started_at timestamptz not null default clock_timestamp()
);
-- Keep a receipt even if the original dossier disappears. No names or addresses.
create table public.transfer_mail_recipients (
  patient_id uuid primary key,
  patient_version timestamptz not null,
  address_fingerprint bytea unique not null check(octet_length(address_fingerprint)=32),
  status text not null default 'pending' check(status in ('pending','sending','sent','failed','unknown','skipped')),
  changed_at timestamptz not null default clock_timestamp(),
  claim_id uuid unique,
  check((status='sending')=(claim_id is not null))
);
create index transfer_mail_pending on public.transfer_mail_recipients(patient_id) where status='pending';
alter table public.transfer_mail_delivery enable row level security;
alter table public.transfer_mail_recipients enable row level security;
revoke all on public.transfer_mail_delivery,public.transfer_mail_recipients from public,anon,authenticated,service_role;

create function public.lock_started_transfer_mail() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.transfer_mail_delivery) then raise exception 'transfer_started'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.lock_started_transfer_mail() from public,anon,authenticated,service_role;
create trigger transfer_mail_draft_lock before update or delete on public.transfer_mail_draft
for each row execute function public.lock_started_transfer_mail();

create function public.start_transfer_mail(
  p_actor uuid,p_revision integer,p_subject text,p_body text,p_selection jsonb
) returns integer language plpgsql security definer set search_path='' as $start$
declare
  next_revision integer;
  selected integer;
begin
  -- This takes the owner, singleton draft and selected dossier locks until commit.
  next_revision := public.save_transfer_mail_draft(p_actor,p_revision,p_subject,p_body,p_selection,true);
  insert into public.transfer_mail_delivery(revision) values(next_revision);
  -- Match the address eligibility checks used by transferContacts in addition to
  -- the review RPC's version, activity, length and uniqueness checks.
  with chosen as (
    select p.id,p.updated_at,lower(btrim(p.email)) as address
    from jsonb_to_recordset(p_selection) pick(id uuid,version timestamptz)
    join public.patients p on p.id=pick.id and p.updated_at=pick.version and p.status='active'
  )
  insert into public.transfer_mail_recipients(patient_id,patient_version,address_fingerprint)
  select id,updated_at,pg_catalog.sha256(convert_to(address,'UTF8'))
  from chosen
  where address collate "C" ~ $pattern$^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$$pattern$
    and address !~ '(^\.|\.\.|\.@|\.(invalid|localhost|test)$|@example\.(org|net|com)$|@mygrowise\.be$)';
  get diagnostics selected = row_count;
  if selected<>jsonb_array_length(p_selection) then raise exception 'stale_selection'; end if;
  insert into public.security_audit_log(actor_user_id,action,object_type,object_id,metadata)
  values(p_actor,'transfer_mail.started','transfer_mail','draft',
    jsonb_build_object('revision',next_revision,'selected',selected));
  return next_revision;
end;
$start$;

create function public.transfer_mail_status() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('revision',d.revision,'started_at',d.started_at,'recipients',
    (select jsonb_agg(jsonb_build_object(
      'patient_id',r.patient_id,'changed_at',r.changed_at,
      'status',case when r.status='sending' and r.changed_at<statement_timestamp()-interval '5 minutes'
                    then 'unknown' else r.status end,
      'address_changed',p.id is null
    ) order by r.patient_id)
    from public.transfer_mail_recipients r
    left join public.patients p on p.id=r.patient_id and p.status='active' and p.updated_at=r.patient_version
      and pg_catalog.sha256(convert_to(lower(btrim(p.email)),'UTF8'))=r.address_fingerprint))
  from public.transfer_mail_delivery d where d.singleton;
$$;

create function public.claim_transfer_mail() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  item public.transfer_mail_recipients%rowtype;
  destination text;
  token uuid;
begin
  loop
    select * into item from public.transfer_mail_recipients
      where status='pending' order by patient_id limit 1 for update skip locked;
    if not found then return null; end if;
    select btrim(p.email) into destination from public.patients p
      where p.id=item.patient_id and p.status='active' and p.updated_at=item.patient_version
        and pg_catalog.sha256(convert_to(lower(btrim(p.email)),'UTF8'))=item.address_fingerprint
      for share;
    if not found then
      update public.transfer_mail_recipients set status='skipped',changed_at=clock_timestamp()
        where patient_id=item.patient_id;
      continue;
    end if;
    token := gen_random_uuid();
    update public.transfer_mail_recipients set status='sending',claim_id=token,changed_at=clock_timestamp()
      where patient_id=item.patient_id;
    return (select jsonb_build_object('claim_id',token,'patient_id',item.patient_id,
      'recipient',destination,'subject',d.subject,'body',d.body)
      from public.transfer_mail_draft d where d.singleton);
  end loop;
end;
$$;

create function public.finish_transfer_mail(p_claim uuid,p_status text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_status is null or p_status not in ('sent','failed','unknown') then return false; end if;
  -- The owner may already have seen an expired claim as unknown. Do not
  -- let a delayed worker change it to a retryable failure.
  update public.transfer_mail_recipients
    set status=p_status,claim_id=null,changed_at=clock_timestamp()
    where claim_id=p_claim and status='sending' and changed_at>=clock_timestamp()-interval '5 minutes';
  return found;
end;
$$;

create function public.retry_transfer_mail(p_actor uuid,p_revision integer) returns integer
language plpgsql security definer set search_path='' as $$
declare
  next_revision integer;
  retried integer;
begin
  perform 1 from public.user_roles where user_id=p_actor and role='super_admin' for share;
  if not found then raise exception 'forbidden'; end if;
  -- Consume the retry request even when nothing is eligible. A replay must
  -- never retry a later failure that the owner has not reviewed.
  update public.transfer_mail_delivery set revision=revision+1
    where singleton and revision=p_revision returning revision into next_revision;
  if not found then raise exception 'stale_draft'; end if;
  if exists(select from public.transfer_mail_recipients
    where status='pending' or (status='sending' and changed_at>=statement_timestamp()-interval '5 minutes'))
    then raise exception 'stale_draft'; end if;
  with eligible as materialized (
    select r.patient_id from public.transfer_mail_recipients r
    join public.patients p on p.id=r.patient_id and p.status='active' and p.updated_at=r.patient_version
      and pg_catalog.sha256(convert_to(lower(btrim(p.email)),'UTF8'))=r.address_fingerprint
    where r.status='failed' for share of p
  )
  update public.transfer_mail_recipients r set status='pending',changed_at=clock_timestamp()
    from eligible e where r.patient_id=e.patient_id and r.status='failed';
  get diagnostics retried = row_count;
  insert into public.security_audit_log(actor_user_id,action,object_type,object_id,metadata)
  values(p_actor,'transfer_mail.retried','transfer_mail','draft',
    jsonb_build_object('revision',next_revision,'selected',retried));
  return retried;
end;
$$;

revoke all on function public.start_transfer_mail(uuid,integer,text,text,jsonb),public.transfer_mail_status(),
  public.claim_transfer_mail(),public.finish_transfer_mail(uuid,text),public.retry_transfer_mail(uuid,integer)
  from public,anon,authenticated;
grant execute on function public.start_transfer_mail(uuid,integer,text,text,jsonb),public.transfer_mail_status(),
  public.claim_transfer_mail(),public.finish_transfer_mail(uuid,text),public.retry_transfer_mail(uuid,integer)
  to service_role;
