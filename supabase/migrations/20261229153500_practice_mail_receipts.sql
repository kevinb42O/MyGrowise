-- Only server routes can claim delivery. The text, recipient and files never go into the receipt.
create table public.practice_mail_receipts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('record','payment')),
  target_id uuid not null,
  actor_id uuid not null,
  request_key uuid not null,
  status text not null default 'sending' check (status in ('sending','sent','failed','unknown')),
  sequence_no bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  changed_at timestamptz not null default clock_timestamp(),
  unique (actor_id, request_key)
);
alter table public.practice_mail_receipts enable row level security;
revoke all on public.practice_mail_receipts from public, anon, authenticated, service_role;
grant select,insert,update(status,changed_at) on public.practice_mail_receipts to service_role;
create index practice_mail_history on public.practice_mail_receipts (kind,target_id,sequence_no desc);
-- A successful or potentially successful request must also block a different tab or a status correction.
create unique index practice_mail_payment_once on public.practice_mail_receipts(target_id)
  where kind='payment' and status <> 'failed';

create function public.claim_practice_mail(
  p_kind text, p_target uuid, p_actor uuid, p_request uuid, p_recipient text,
  p_revision timestamptz default null, p_outcome text default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  owner_access boolean;
  linked_patient uuid;
  receipt public.practice_mail_receipts%rowtype;
  acquired boolean;
begin
  if p_recipient is null or btrim(p_recipient) = '' or p_actor is null or p_request is null then
    raise exception 'invalid_mail_request';
  end if;
  perform 1 from public.user_roles where user_id=p_actor and role='super_admin' for share;
  owner_access := found;
  -- Serialize the final eligibility check with address changes, archiving and booking corrections.
  if p_kind = 'record' then
    if not owner_access then
      perform 1 from public.user_roles where user_id=p_actor and role in ('employee','practitioner') for share;
      if not found then raise exception 'mail_unavailable'; end if;
      perform 1 from public.patient_assignments
        where patient_id=p_target and user_id=p_actor and ended_at is null for share;
      if not found then raise exception 'mail_unavailable'; end if;
    end if;
    perform 1 from public.patients where id=p_target and status='active'
      and lower(btrim(email))=lower(btrim(p_recipient)) for update;
    if not found then raise exception 'mail_unavailable'; end if;
  elsif p_kind = 'payment' and owner_access and p_outcome in ('completed','no_show') then
    select patient_id into linked_patient from public.bookings where id=p_target and status::text=p_outcome
      and updated_at=p_revision and (patient_id is not null or lower(btrim(client_email))=lower(btrim(p_recipient)))
      and (status::text <> 'no_show' or no_show_billing in ('invoiced','unreviewed')) for update;
    if not found then raise exception 'mail_unavailable'; end if;
    if linked_patient is not null then
      perform 1 from public.patients where id=linked_patient and status='active'
        and lower(btrim(email))=lower(btrim(p_recipient)) for share;
      if not found then raise exception 'mail_unavailable'; end if;
    end if;
  else
    raise exception 'mail_unavailable';
  end if;

  insert into public.practice_mail_receipts(kind,target_id,actor_id,request_key)
    values(p_kind,p_target,p_actor,p_request)
    on conflict do nothing returning * into receipt;
  acquired := found;
  if not acquired then
    select * into receipt from public.practice_mail_receipts
      where kind=p_kind and target_id=p_target and
        ((actor_id=p_actor and request_key=p_request) or (kind='payment' and status<>'failed'))
      order by sequence_no desc limit 1;
    if not found then raise exception 'mail_conflict'; end if;
  end if;
  return jsonb_build_object('claimed',acquired,'id',receipt.id,'status',receipt.status,'changed_at',receipt.changed_at);
end;
$$;
revoke all on function public.claim_practice_mail(text,uuid,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.claim_practice_mail(text,uuid,uuid,uuid,text,timestamptz,text) to service_role;
