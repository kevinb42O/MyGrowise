-- Only server-side requests from the mailbox owner can read these records.
create table public.mailbox_followups (
  actor uuid not null references auth.users(id) on delete cascade,
  message_key text not null check (message_key ~ '^[0-9a-f]{64}$'),
  due_on date not null,
  primary key (actor, message_key)
);
alter table public.mailbox_followups enable row level security;
revoke all on public.mailbox_followups from public, anon, authenticated, service_role;
grant select,insert,update,delete on public.mailbox_followups to service_role;

-- A copy cannot outlive its job. Store plain text only, with private links removed.
create table public.mailbox_sent_copies (
  queue text not null check (queue in ('booking_mail_jobs','support_mail_jobs','website_mail_jobs','commerce_mail_jobs')),
  job_id uuid not null,
  subject text not null,
  body text not null,
  hidden_links boolean not null,
  attachment_name text,
  attachment_text text,
  created_at timestamptz not null default now(),
  booking_job uuid generated always as (case when queue='booking_mail_jobs' then job_id end) stored
    references public.booking_mail_jobs(id) on delete cascade,
  support_job uuid generated always as (case when queue='support_mail_jobs' then job_id end) stored
    references public.support_mail_jobs(id) on delete cascade,
  website_job uuid generated always as (case when queue='website_mail_jobs' then job_id end) stored
    references public.website_mail_jobs(id) on delete cascade,
  commerce_job uuid generated always as (case when queue='commerce_mail_jobs' then job_id end) stored
    references public.commerce_mail_jobs(id) on delete cascade,
  primary key(job_id,queue),
  check ((attachment_name is null) = (attachment_text is null))
);
alter table public.mailbox_sent_copies enable row level security;
revoke all on public.mailbox_sent_copies from public, anon, authenticated, service_role;
grant select,insert,delete on public.mailbox_sent_copies to service_role;
create index mailbox_copy_age on public.mailbox_sent_copies(created_at);
create index mailbox_copy_booking on public.mailbox_sent_copies(booking_job) where booking_job is not null;
create index mailbox_copy_support on public.mailbox_sent_copies(support_job) where support_job is not null;
create index mailbox_copy_website on public.mailbox_sent_copies(website_job) where website_job is not null;
create index mailbox_copy_commerce on public.mailbox_sent_copies(commerce_job) where commerce_job is not null;
