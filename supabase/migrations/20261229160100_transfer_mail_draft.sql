-- A single owner-reviewed draft. Never read by a mail worker. No contact list or addresses in migrations.
create table public.transfer_mail_draft (
 singleton boolean primary key default true check(singleton),
 revision int not null default 1 check(revision>0),
 subject text not null check(length(btrim(subject)) between 1 and 150 and subject !~ '[[:cntrl:]]'),
 body text not null check(length(btrim(body)) between 1 and 4000),
 selection jsonb not null default '[]'::jsonb check(jsonb_typeof(selection)='array'),
 reviewed_by uuid,
 reviewed_at timestamptz,
 updated_at timestamptz not null default now(),
 check((reviewed_at is null)=(reviewed_by is null)),
 check(reviewed_at is null or jsonb_array_length(selection)>0)
);
alter table public.transfer_mail_draft enable row level security;
revoke all on public.transfer_mail_draft from public,anon,authenticated,service_role;
grant select on public.transfer_mail_draft to service_role;
insert into public.transfer_mail_draft(subject,body) values (
 'Je afspraken bij MyGrowise',
 $copy$Je kent me via I-Transform. Voortaan gebruik ik MyGrowise om onze afspraken te beheren. Hebben we al een afspraak gemaakt? Dan hoef je die niet opnieuw te boeken.

Via ‘Bekijk mijn afspraken’ kom je bij ‘Mijn begeleiding’. Log in met het e-mailadres waarop je deze mail krijgt. Heb je nog geen account? Kies ‘Maak er één aan’ en bevestig je e-mailadres via de mail die je krijgt.

Zie je je afspraak nog niet of heb je een praktische vraag? Antwoord gerust op deze mail. Dan kijk ik het voor je na.$copy$
);

-- Lock and check the exact dossier versions seen in the review. Persist no names or copies of addresses.
create function public.save_transfer_mail_draft(
 p_actor uuid,p_revision integer,p_subject text,p_body text,p_selection jsonb,p_review boolean
) returns integer language plpgsql security definer set search_path='' as $$
declare
 current_draft public.transfer_mail_draft%rowtype;
 matched int;
 unique_addresses int;
 valid boolean;
 next_revision int;
begin
 perform 1 from public.user_roles where user_id=p_actor and role='super_admin' for share;
 if not found then raise exception 'forbidden'; end if;
 select * into strict current_draft from public.transfer_mail_draft where singleton for update;
 if current_draft.revision is distinct from p_revision then raise exception 'stale_draft'; end if;
 if p_selection is null or jsonb_typeof(p_selection)<>'array' or p_review is null
   or p_subject is null or p_body is null or btrim(p_subject)='' or p_body !~ '[^[:space:]]'
   or (p_review and jsonb_array_length(p_selection)=0) then raise exception 'invalid_draft'; end if;
 -- Every selected id must belong to a current active record with the reviewed update time.
 with chosen as materialized (
    select lower(btrim(p.email)) as address
    from jsonb_to_recordset(p_selection) as pick(id uuid,version timestamptz)
    join public.patients p on p.id=pick.id and p.updated_at=pick.version and p.status='active'
    for share of p
 )
 select count(*),count(distinct address),bool_and(length(address)<=254 and address ~ '^[^[:space:]<>,;@]+@[^[:space:]<>,;@]+[.][a-z]{2,63}$')
 into matched,unique_addresses,valid from chosen;
 if matched<>jsonb_array_length(p_selection) or unique_addresses<>matched or (matched>0 and valid is not true)
    then raise exception 'stale_selection'; end if;
 update public.transfer_mail_draft set
   subject=btrim(p_subject),body=btrim(p_body),
   selection=coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'version',x.version) order by x.id)
     from jsonb_to_recordset(p_selection) x(id uuid,version text)), '[]'::jsonb),
   revision=revision+1,updated_at=now(),
   reviewed_at=case when p_review then now() end,reviewed_by=case when p_review then p_actor end
 where singleton returning revision into next_revision;
 insert into public.security_audit_log(actor_user_id,action,object_type,object_id,metadata)
 values(p_actor,case when p_review then 'transfer_mail.reviewed' else 'transfer_mail.saved' end,
   'transfer_mail','draft',jsonb_build_object('revision',next_revision,'selected',matched));
 return next_revision;
end;
$$;
revoke all on function public.save_transfer_mail_draft(uuid,integer,text,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.save_transfer_mail_draft(uuid,integer,text,text,jsonb,boolean) to service_role;
