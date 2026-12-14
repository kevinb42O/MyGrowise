-- Only trusted server code can submit, moderate or read reviews.
create table public.homepage_reviews (
  id uuid primary key default gen_random_uuid(),
  name text,
  body text,
  rating smallint,
  token_hash text unique,
  consent_version text not null,
  created_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','published','offline','rejected')),
  reason text check (reason in ('privacy','spam','duplicate','abuse','misleading','unrelated')),
  constraint review_fields check (
    case when status = 'rejected' then
      reason is not null and name is null and body is null and rating is null and token_hash is null
    else
      reason is null and name is not null and length(trim(name)) between 1 and 30
      and body is not null and length(trim(body)) between 1 and 500
      and rating is not null and rating between 0 and 5
      and token_hash is not null and token_hash ~ '^[0-9a-f]{64}$'
    end
  )
);
create index homepage_reviews_queue on public.homepage_reviews(status, changed_at desc, id desc);
alter table public.homepage_reviews enable row level security;
revoke all on public.homepage_reviews from public, anon, authenticated, service_role;
grant select,insert,update,delete on public.homepage_reviews to service_role;

-- A single snapshot for the list and the average, independent of the PostgREST row limit.
create function public.homepage_review_page(p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'total', count(*), 'average', round(avg(rating), 1),
    'items', coalesce((
      select jsonb_agg(r) from (
        select id, name, rating, body from public.homepage_reviews where status = 'published'
        order by changed_at desc, id desc limit 3 offset greatest(p_offset, 0)
      ) r
    ), '[]'::jsonb)
  ) from public.homepage_reviews where status = 'published'
$$;

-- Keep the hash in the POST body, out of request URLs. Retrying the same
-- submission after a lost response must not create a second review.
create function public.submit_homepage_review(p_hash text, p_name text, p_body text, p_rating integer, p_version text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.homepage_reviews(token_hash, name, body, rating, consent_version)
  values (p_hash, p_name, p_body, p_rating, p_version)
  on conflict (token_hash) do nothing;
  return found or exists (
    select from public.homepage_reviews where token_hash = p_hash and name = p_name
      and body = p_body and rating = p_rating and consent_version = p_version
  );
end
$$;

create function public.withdraw_homepage_review(p_hash text)
returns void language sql security invoker set search_path = '' as $$
  delete from public.homepage_reviews where token_hash = p_hash
$$;

revoke all on function public.homepage_review_page(integer),
  public.submit_homepage_review(text,text,text,integer,text),
  public.withdraw_homepage_review(text) from public, anon, authenticated;
grant execute on function public.homepage_review_page(integer),
  public.submit_homepage_review(text,text,text,integer,text),
  public.withdraw_homepage_review(text) to service_role;
