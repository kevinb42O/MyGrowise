-- One snapshot for the four unfiltered totals and the selected page.
create or replace function public.dashboard_order_overview(
  p_actor uuid, p_search text, p_status text, p_page integer, p_size integer
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  term text := lower(left(trim(coalesce(p_search,'')),254));
  page_size integer := least(100,greatest(1,coalesce(p_size,25)));
begin
  if not exists (select 1 from public.user_roles where user_id=p_actor and role in ('super_admin','support')) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  return (
    with totals as (
      select count(*) as orders,
        count(*) filter (where provider='wise_manual' and status='pending_payment') as transfers,
        count(*) filter (where provider='wise_manual' and status='pending_payment' and payment_claimed_at is not null) as reported,
        count(*) filter (where status in ('paid','fulfilled')) as paid
      from public.orders
    ), matching as materialized (
      select o.id, o.created_at, coalesce(o.provider='wise_manual' and o.status='pending_payment',false) as transfer,
        case when o.provider='wise_manual' and o.status='pending_payment' then o.payment_claimed_at end as claimed
      from public.orders o
      left join public.profiles p on p.id=o.customer_user_id
      left join public.commerce_buyers b on b.id=o.buyer_id
      where (p_status='all' or (p_status='transfers' and o.provider='wise_manual' and o.status='pending_payment')
        or p_status=case
          when o.provider='wise_manual' and o.status='pending_payment' and o.payment_claimed_at is not null then 'reported'
          when o.status in ('paid','fulfilled') then 'paid'
          when o.status in ('draft','pending_payment') then 'pending'
          else 'other' end)
        and (term='' or strpos(o.id::text,term)>0 or strpos('#'||right(o.id::text,8),term)>0
          or strpos(lower(o.provider_reference),term)>0
          or strpos(lower(coalesce(nullif(p.full_name,''),b.email,'Gast')),term)>0
          -- Only a pasted multi-product label needs the combined titles in display order.
          or case when strpos(term,', ')>0 then
            (select strpos(lower(string_agg(i.product_title,', ' order by i.created_at,i.id)),term)>0
             from public.order_items i where i.order_id=o.id)
          else exists(select 1 from public.order_items i where i.order_id=o.id and strpos(lower(i.product_title),term)>0)
          end)
    ), pagination as (
      select count(*) as total, greatest(1,ceil(count(*)::numeric/page_size)::int) as pages from matching
    ), bounds as (
      select *, least(greatest(1,p_page),pages) as page from pagination
    ), current_page as (
      select * from matching order by transfer desc, claimed asc nulls last, created_at desc, id
      limit page_size offset (select (page-1)*page_size from bounds)
    )
    select jsonb_build_object(
      'counts',to_jsonb(totals), 'total',bounds.total, 'page',bounds.page, 'pages',bounds.pages, 'pageSize',page_size,
      'items',coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',o.id, 'status',o.status, 'totalCents',o.total_cents, 'currency',o.currency,
          'createdAt',o.created_at, 'customerName',coalesce(nullif(p.full_name,''),b.email,'Gast'),
          'provider',coalesce(o.provider,''), 'reference',coalesce(o.provider_reference,''),
          'paymentClaimedAt',o.payment_claimed_at, 'paymentVerifiedAt',o.payment_verified_at,
          'productTitles',array(select i.product_title from public.order_items i where i.order_id=o.id order by i.created_at,i.id)
        ) order by c.transfer desc, c.claimed asc nulls last, c.created_at desc, c.id)
        from current_page c join public.orders o on o.id=c.id
        left join public.profiles p on p.id=o.customer_user_id
        left join public.commerce_buyers b on b.id=o.buyer_id
      ),'[]'::jsonb)
    ) from totals cross join bounds
  );
end;
$$;
revoke all on function public.dashboard_order_overview(uuid,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.dashboard_order_overview(uuid,text,text,integer,integer) to service_role;
