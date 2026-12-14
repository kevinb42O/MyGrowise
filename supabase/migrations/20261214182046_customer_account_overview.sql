-- Only this projection needs the view owner's access to auth.users. Keep it
-- outside the Data API and never grant the application direct auth table access.
create view commerce_private.customer_account_summary as
select c.id, c.full_name, c.created_at, u.email::text as email,
       u.email_confirmed_at is not null as confirmed, u.last_sign_in_at
from public.admin_customer_profiles c
join auth.users u on u.id = c.id
where not exists (select 1 from public.user_roles r where r.user_id=c.id and r.role='practitioner');
revoke all on commerce_private.customer_account_summary from public, anon, authenticated;
grant select on commerce_private.customer_account_summary to service_role;

create function public.dashboard_customer_overview(
  p_actor uuid, p_search text, p_period text, p_confirmation text,
  p_purchases text, p_dossier text, p_page integer, p_size integer
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  local_today date := (now() at time zone 'Europe/Brussels')::date;
  monday timestamptz := date_trunc('week',local_today::timestamp) at time zone 'Europe/Brussels';
  month_start timestamptz := date_trunc('month',local_today::timestamp) at time zone 'Europe/Brussels';
  term text := lower(left(trim(coalesce(p_search,'')),254));
  page_size integer := least(100,greatest(1,coalesce(p_size,25)));
begin
  if not exists (select 1 from public.user_roles where user_id=p_actor and role='super_admin') then
    raise exception 'forbidden' using errcode='42501';
  end if;
  return (
    with accounts as materialized (
      select * from commerce_private.customer_account_summary
    ), totals as (
      select count(*) as all_count,
             count(*) filter (where created_at >= monday) as week_count,
             count(*) filter (where created_at >= month_start) as month_count
      from accounts
    ), matching as materialized (
      select a.*, p.id as patient_id, p.status as patient_status
      from accounts a
      left join public.patients p on p.customer_user_id=a.id
      where (term='' or strpos(lower(a.full_name),term)>0 or strpos(lower(a.email),term)>0)
        and (p_period='all' or (p_period='week' and a.created_at>=monday)
                            or (p_period='month' and a.created_at>=month_start))
        and (p_confirmation='all' or a.confirmed=(p_confirmation='confirmed'))
        and (p_dossier='all' or (p.id is not null)=(p_dossier='with'))
        and (p_purchases='all' or (p_purchases='with')=exists(
          select 1 from public.orders o where o.customer_user_id=a.id and o.status in ('paid','fulfilled')
        ))
    ), pagination as (
      select count(*) as total,
        greatest(1,ceil(count(*)::numeric/page_size)::int) as pages from matching
    ), bounds as (
      select *, least(greatest(1,p_page),pages) as page from pagination
    ), current_page as (
      select * from matching order by created_at desc,id
      limit page_size offset (select (page-1)*page_size from bounds)
    ), rows_with_orders as (
      select a.*, orders.* from current_page a
      cross join lateral (
        select count(*) as order_count,
               count(*) filter (where status in ('paid','fulfilled')) as paid_count,
               coalesce(sum(total_cents) filter (where status in ('paid','fulfilled')),0) as spent
        from public.orders where customer_user_id=a.id
      ) orders
    )
    select jsonb_build_object(
      'accounts',all_count,'week',week_count,'month',month_count,
      'total',total,'pages',pages,'page',page,'pageSize',page_size,
      'items',coalesce((select jsonb_agg(jsonb_build_object(
        'id',id,'name',coalesce(nullif(trim(full_name),''),'Naam niet ingevuld'),
        'email',coalesce(email,'E-mail ontbreekt'),'createdAt',created_at,
        'confirmed',confirmed,'lastSignIn',last_sign_in_at,
        'patientId',patient_id,'patientStatus',patient_status,
        'orderCount',order_count,'paidCount',paid_count,'totalCents',spent
      ) order by created_at desc,id) from rows_with_orders),'[]'::jsonb)
    ) from totals cross join bounds
  );
end $$;
revoke all on function public.dashboard_customer_overview(uuid,text,text,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.dashboard_customer_overview(uuid,text,text,text,text,text,integer,integer) to service_role;
