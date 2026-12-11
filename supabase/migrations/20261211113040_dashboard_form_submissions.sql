-- A receipt is claimed before starting work, never released on an ambiguous outcome.
-- Only random identifiers are retained. No user, message, URL or form content.
create table public.dashboard_form_submissions (
  id uuid primary key
);
alter table public.dashboard_form_submissions enable row level security;
revoke all on public.dashboard_form_submissions from public, anon, authenticated, service_role;
grant insert (id) on public.dashboard_form_submissions to service_role;
