-- Only identity information is needed to choose and review a link.
create view commerce_private.link_identities with (security_invoker = true) as
select 'account'::text as kind, a.id, trim(a.full_name) as name, lower(trim(a.email)) as email,
       a.confirmed, false as archived, p.id as partner
from commerce_private.customer_account_summary a
left join public.patients p on p.customer_user_id=a.id
union all
select 'record', p.id, trim(p.full_name), lower(trim(p.email)), null, p.status='archived', p.customer_user_id
from public.patients p;
revoke all on commerce_private.link_identities from public, anon, authenticated;
grant select on commerce_private.link_identities to service_role;

create function public.dashboard_record_choices(p_actor uuid, p_kind text, p_id uuid, p_search text, p_page integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  source_row commerce_private.link_identities%rowtype;
  term text := lower(trim(left(coalesce(p_search,''),254)));
  other_kind text := case p_kind when 'account' then 'record' else 'account' end;
begin
  if not exists(select 1 from public.user_roles where user_id=p_actor and role='super_admin') then
    raise exception 'not_allowed' using errcode='42501';
  end if;
  select * into source_row from commerce_private.link_identities where kind=p_kind and id=p_id;
  if not found then raise exception 'source_unavailable'; end if;
  if source_row.partner is not null then
    return jsonb_build_object('source',to_jsonb(source_row),'linked',
      (select to_jsonb(i) from commerce_private.link_identities i where kind=other_kind and id=source_row.partner));
  end if;
  return (
    with candidates as (
      select i.*, coalesce(nullif(source_row.email,'')=i.email,false) as same_email,
             coalesce(lower(nullif(source_row.name,''))=lower(i.name),false) as same_name
      from commerce_private.link_identities i where kind=other_kind and partner is null
    ), found as (
      select * from candidates
      where (term='' and (same_email or same_name))
         or (term<>'' and (strpos(lower(name),term)>0 or strpos(email,term)>0))
    ), page as (
      select * from found order by same_email desc,same_name desc,archived,name,id
      limit 10 offset (least(100000,greatest(1,p_page))-1)*10
    )
    select jsonb_build_object(
      'source',to_jsonb(source_row),
      'hasExact',exists(select 1 from candidates where same_email),
      'taken',p_kind='account' and exists(
        select 1 from public.patients where customer_user_id is not null and lower(trim(email))=source_row.email
      ),
      'total',(select count(*) from found),
      'items',coalesce((select jsonb_agg(to_jsonb(p)-'same_email'-'same_name'
         order by same_email desc,same_name desc,archived,name,id) from page p),'[]'::jsonb)
    )
  );
end $$;

-- Recheck the identities shown in the confirmation window after taking the locks.
-- A stale preview, conflicting booking or failed audit rolls back the entire operation.
create function public.confirm_customer_record(
  p_actor uuid, p_account jsonb, p_record jsonb, p_create boolean, p_assignee uuid,
  p_verified boolean, p_email_check text, p_request uuid
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  account_id uuid := (p_account->>'id')::uuid;
  record_id uuid := (p_record->>'id')::uuid;
  a commerce_private.link_identities%rowtype;
  r commerce_private.link_identities%rowtype;
  extra_check boolean := false;
begin
  if not exists(select 1 from public.user_roles where user_id=p_actor and role='super_admin') then
    raise exception 'not_allowed' using errcode='42501';
  end if;
  if p_verified is not true or p_create is null or (p_create and p_record is not null)
    or (not p_create and (record_id is null or p_assignee is not null)) then
    raise exception 'review_required';
  end if;
  perform 1 from public.profiles where id=account_id for update;
  select * into a from commerce_private.link_identities where kind='account' and id=account_id;
  if not found or a.partner is not null or to_jsonb(a) is distinct from p_account then
    raise exception 'identity_changed';
  end if;
  if nullif(a.email,'') is null then raise exception 'email_required'; end if;
  if p_create then
    if exists(select 1 from public.patients where lower(trim(email))=a.email) then
      raise exception 'potential_patient_match';
    end if;
    if coalesce(length(a.name),0) not between 2 and 120 then raise exception 'invalid_patient'; end if;
    if p_assignee is not null and not exists(select 1 from public.user_roles
      where user_id=p_assignee and role in ('super_admin','employee','practitioner')) then
      raise exception 'invalid_assignee';
    end if;
    insert into public.patients (full_name,email,customer_user_id,created_by)
      values (a.name,a.email,a.id,p_actor) returning id into record_id;
    if p_assignee is not null then
      insert into public.patient_assignments (patient_id,user_id,assigned_by) values (record_id,p_assignee,p_actor);
    end if;
  else
    perform 1 from public.patients where id=record_id for update;
    select * into r from commerce_private.link_identities where kind='record' and id=record_id;
    if not found or r.partner is not null or to_jsonb(r) is distinct from p_record then
      raise exception 'identity_changed';
    end if;
    if r.archived then raise exception 'patient_archived'; end if;
    extra_check := a.email is distinct from r.email or lower(a.name) is distinct from lower(r.name);
    if extra_check and (not a.confirmed or lower(trim(p_email_check)) is distinct from a.email) then
      raise exception 'identity_check_required';
    end if;
    update public.patients set customer_user_id=a.id where id=r.id;
  end if;

  if exists(select 1 from public.bookings where customer_user_id=a.id and patient_id<>record_id) then
    raise exception 'booking_patient_mismatch';
  end if;
  update public.bookings set patient_id=record_id where customer_user_id=a.id and patient_id is null;
  insert into public.patient_assignments (patient_id,user_id,assigned_by)
    select distinct record_id, pr.user_id,p_actor from public.bookings b
    join public.practitioners pr on pr.id=b.practitioner_id
    where b.patient_id=record_id and pr.user_id is not null and b.status in ('confirmed','completed','no_show')
    on conflict (patient_id,user_id) where ended_at is null do nothing;

  insert into public.security_audit_log(actor_user_id,action,object_type,object_id,request_id,request_path,metadata)
  values(p_actor,case when p_create then 'patient.created_from_customer' else 'patient.customer_account_linked' end,
    'patient',record_id::text,p_request,'/api/admin/clienten/koppeling',
    jsonb_build_object('customer_account_linked',true,'customer_user_id',a.id,'extra_check',extra_check,'assignee',p_assignee));
  return record_id;
end $$;

revoke all on function public.dashboard_record_choices(uuid,text,uuid,text,integer) from public,anon,authenticated;
revoke all on function public.confirm_customer_record(uuid,jsonb,jsonb,boolean,uuid,boolean,text,uuid) from public,anon,authenticated;
grant execute on function public.dashboard_record_choices(uuid,text,uuid,text,integer) to service_role;
grant execute on function public.confirm_customer_record(uuid,jsonb,jsonb,boolean,uuid,boolean,text,uuid) to service_role;
