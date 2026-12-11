-- Keep the first and last period boundaries in Brussels calendar time, including DST.
create index if not exists dashboard_orders_recent on public.orders (created_at desc, id desc);
create index if not exists dashboard_bookings_upcoming on public.bookings (starts_at, id)
  where status in ('pending', 'confirmed');
create index if not exists dashboard_orders_paid on public.orders
  ((coalesce(payment_verified_at, created_at))) include (total_cents)
  where status in ('paid', 'fulfilled') and currency = 'EUR';

create or replace function public.dashboard_revenue(p_period text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with bounds as (
    select (now() at time zone 'Europe/Brussels')::date as today,
      (min(coalesce(payment_verified_at, created_at)) at time zone 'Europe/Brussels')::date as first_day
    from public.orders where status in ('paid','fulfilled') and currency = 'EUR'
  ), settings as (
    select today, first_day,
      case when p_period in ('7d','30d') then 'day'
           when p_period = 'jaar' or first_day >= date_trunc('month',today::timestamp) - interval '23 months'
           then 'month' else 'year' end as unit,
      case p_period when '7d' then today - 6 when '30d' then today - 29
           when 'jaar' then date_trunc('year',today::timestamp)::date else first_day end as start_day
    from bounds
  ), totals as (
    select date_trunc(s.unit, coalesce(o.payment_verified_at,o.created_at) at time zone 'Europe/Brussels') as bucket,
           sum(o.total_cents) as total, count(*) as qty
    from public.orders o cross join settings s
    where o.status in ('paid','fulfilled') and o.currency = 'EUR'
      and coalesce(o.payment_verified_at,o.created_at) >= (s.start_day::timestamp at time zone 'Europe/Brussels')
      and coalesce(o.payment_verified_at,o.created_at) < ((s.today+1)::timestamp at time zone 'Europe/Brussels')
    group by 1
  )
  select jsonb_build_object('hasSales', first_day is not null, 'unit', unit,
    'buckets', coalesce((
      select jsonb_agg(jsonb_build_object('date', d::date, 'total', coalesce(total,0), 'count',coalesce(qty,0)) order by d)
      from generate_series(date_trunc(unit,start_day::timestamp),today::timestamp,('1 ' || unit)::interval) d
      left join totals on bucket = d
    ), '[]'::jsonb))
  from settings;
$$;
revoke all on function public.dashboard_revenue(text) from public, anon, authenticated;
grant execute on function public.dashboard_revenue(text) to service_role;
