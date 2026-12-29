-- Only personal templates and idempotency receipts. All messages and attachments live in IMAP.
create table public.mailbox_templates (
 id uuid primary key default gen_random_uuid(),
 actor uuid not null references auth.users(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 subject text not null check (char_length(subject)<=150),
 html text not null check (char_length(html) between 1 and 50000)
);
create index mailbox_templates_owner on public.mailbox_templates(actor,name);
create table public.mailbox_actions (
 request_key uuid primary key,
 actor uuid not null references auth.users(id) on delete cascade,
 kind text not null check (kind in ('send','draft')),
 previous_draft text,
 status text not null default 'sending' check (status in ('sending','sent','failed','unknown','draft')),
 stored boolean not null default false,
 removed boolean not null default false,
 created_at timestamptz not null default now()
);
-- Two tabs may hold the same old draft. Only one can replace or send it.
create unique index mailbox_actions_previous on public.mailbox_actions(actor,previous_draft)
 where previous_draft is not null and status <> 'failed';
create index mailbox_actions_actor on public.mailbox_actions(actor,created_at);
alter table public.mailbox_templates enable row level security;
alter table public.mailbox_actions enable row level security;
revoke all on public.mailbox_templates, public.mailbox_actions from public, anon, authenticated;
grant select,insert,update,delete on public.mailbox_templates to service_role;
grant select,insert,update on public.mailbox_actions to service_role;
