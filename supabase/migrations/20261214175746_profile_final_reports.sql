-- One current final PDF per purchased package, independent of individual assessments.
create table public.profile_final_reports (
  order_item_id uuid primary key references public.order_items(id) on delete cascade,
  report_id uuid not null unique,
  published_at timestamptz not null default now()
);
alter table public.profile_final_reports enable row level security;
revoke all on public.profile_final_reports from public, anon, authenticated;
grant select,insert,update on public.profile_final_reports to service_role;

-- Resolve the owner at read time so linking a guest order also transfers its report.
create view public.active_profile_purchases with (security_invoker = true) as
select i.id as item_id, i.product_title, o.id as order_id, o.customer_user_id,
       coalesce(nullif(o.contact_snapshot->>'email',''),b.email) as delivery_email,
       o.created_at, o.provider_reference, r.report_id, r.published_at,
       coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'title',d.title,'status',d.status)
                                   order by d.created_at,d.id)
                 from public.assessment_deliveries d where d.order_item_id=i.id),'[]'::jsonb) as assessments
from public.order_items i
join public.orders o on o.id=i.order_id
join public.commerce_buyers b on b.id=o.buyer_id
left join public.profile_final_reports r on r.order_item_id=i.id
where i.product_type='profile' and o.status in ('paid','fulfilled')
  and exists (select 1 from public.entitlements e
              where e.order_item_id=i.id and e.status='active' and e.buyer_id=o.buyer_id);
revoke all on public.active_profile_purchases from public, anon, authenticated;
grant select on public.active_profile_purchases to service_role;

create function public.publish_profile_report(
  p_actor uuid, p_item uuid, p_order uuid, p_customer uuid, p_previous uuid, p_report uuid
) returns timestamptz language plpgsql security invoker set search_path='' as $$
declare
  current_report uuid;
  published timestamptz;
begin
  if not exists(select 1 from public.user_roles where user_id=p_actor and role='super_admin') then
    raise exception 'forbidden';
  end if;
  -- Serialize replacements and recheck access after the direct storage upload.
  perform 1 from public.orders o
    join public.order_items i on i.order_id=o.id
    join public.entitlements e on e.order_item_id=i.id and e.buyer_id=o.buyer_id
    where o.id=p_order and i.id=p_item and i.product_type='profile'
      and o.customer_user_id is not distinct from p_customer
      and o.status in ('paid','fulfilled') and e.status='active'
    for update of o,i,e;
  if not found then raise exception 'profile_unavailable'; end if;
  select report_id into current_report from public.profile_final_reports where order_item_id=p_item;
  if current_report=p_report then
    return (select published_at from public.profile_final_reports where order_item_id=p_item);
  end if;
  if current_report is distinct from p_previous then raise exception 'profile_changed'; end if;

  insert into public.profile_final_reports(order_item_id,report_id) values(p_item,p_report)
    on conflict(order_item_id) do update set report_id=excluded.report_id,published_at=now()
    returning published_at into published;
  insert into public.security_audit_log(actor_user_id,action,object_type,object_id,metadata)
    values(p_actor,'profile.report_published','order_item',p_item::text,
           jsonb_build_object('replacement',current_report is not null));
  insert into public.commerce_mail_jobs(order_id,event,target,event_key)
    values(p_order,'delivery','customer','profile:'||p_report::text);
  return published;
end $$;
revoke all on function public.publish_profile_report(uuid,uuid,uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.publish_profile_report(uuid,uuid,uuid,uuid,uuid,uuid) to service_role;
