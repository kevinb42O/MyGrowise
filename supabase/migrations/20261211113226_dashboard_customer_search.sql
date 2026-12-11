-- Pass private search terms in POST bodies all the way to PostgREST.
create function public.search_dashboard_customers(p_search text)
returns setof public.admin_customer_profiles
language sql stable security invoker set search_path = '' as $$
  select c.* from public.admin_customer_profiles c
  where strpos(lower(c.full_name), lower(left(p_search, 120))) > 0;
$$;

create function public.search_unlinked_customer_accounts(p_search text)
returns setof public.patient_customer_candidates
language sql stable security invoker set search_path = '' as $$
  -- Preserve the separate 100-result budgets for name and email.
  (select c.* from public.patient_customer_candidates c
    where strpos(lower(c.full_name), lower(left(p_search, 80))) > 0
    order by c.full_name, c.id limit 100)
  union
  (select c.* from public.patient_customer_candidates c
    where strpos(lower(c.email), lower(left(p_search, 80))) > 0
    order by c.full_name, c.id limit 100);
$$;

revoke all on function public.search_dashboard_customers(text) from public, anon, authenticated;
revoke all on function public.search_unlinked_customer_accounts(text) from public, anon, authenticated;
grant execute on function public.search_dashboard_customers(text) to service_role;
grant execute on function public.search_unlinked_customer_accounts(text) to service_role;
