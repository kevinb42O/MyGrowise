-- No clinical content in the receipt. The referenced snapshot is immutable.
begin;
create table public.patient_note_receipts (
  submission_id uuid primary key,
  note_id uuid not null,
  version_number integer not null,
  finalized boolean not null,
  foreign key (note_id, version_number) references public.patient_note_versions(note_id, version_number) on delete cascade,
  unique (note_id, version_number)
);
alter table public.patient_note_receipts enable row level security;
revoke all on public.patient_note_receipts from public, anon, authenticated, service_role;
grant select, insert on public.patient_note_receipts to service_role;

-- Preserve existing callers during rollout. All new form writes use this single
-- transaction around the original authorization, version, note and audit routines.
create function public.save_patient_note_once(
  p_submission_id uuid, p_actor_user_id uuid, p_patient_id uuid,
  p_title text, p_body text, p_body_document jsonb, p_finalize boolean, p_request_id uuid,
  p_note_id uuid default null, p_expected_version integer default null,
  p_booking_id uuid default null, p_note_type text default null,
  p_occurred_at timestamptz default null, p_corrects_note_id uuid default null
) returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  receipt public.patient_note_receipts%rowtype;
  saved_id uuid;
  saved_version integer;
begin
  if p_submission_id is null or p_finalize is null or
     (p_note_id is null) <> (p_expected_version is null) or
     (p_note_id is not null and (p_expected_version < 1 or p_booking_id is not null
       or p_note_type is not null or p_occurred_at is not null or p_corrects_note_id is not null)) or
     (p_note_id is null and (p_note_type is null or p_occurred_at is null)) then
    raise exception 'invalid_note_submission' using errcode = '22023';
  end if;

  -- Two connections can race after a lost response. Serialize by operation,
  -- then read the committed receipt in a new statement. The PK is a backstop.
  perform pg_advisory_xact_lock(hashtextextended(p_submission_id::text, 1742));
  if not exists (select 1 from public.user_roles where user_id=p_actor_user_id
      and role in ('super_admin','employee','practitioner'))
    or not public.patient_actor_can_access(p_actor_user_id, p_patient_id) then
    raise exception 'not_allowed' using errcode='42501';
  end if;

  select * into receipt from public.patient_note_receipts where submission_id=p_submission_id;
  if found then
    -- Compare with the exact written version, even if a newer one now exists.
    if receipt.finalized <> p_finalize or not exists (
      select 1 from public.patient_note_versions v
      join public.patient_notes n on n.id=v.note_id
      where v.note_id=receipt.note_id and v.version_number=receipt.version_number
        and v.created_by=p_actor_user_id and n.patient_id=p_patient_id
        and v.title=trim(p_title) and v.body=trim(p_body)
        and v.body_document is not distinct from p_body_document
        and ((p_note_id is null and v.version_number=1 and n.note_type=p_note_type
              and n.occurred_at=p_occurred_at and n.booking_id is not distinct from p_booking_id
              and n.corrects_note_id is not distinct from p_corrects_note_id)
          or (p_note_id=n.id and v.version_number-1=p_expected_version))
    ) then
      raise exception 'note_submission_conflict' using errcode='22023';
    end if;
    saved_id := receipt.note_id;
    saved_version := receipt.version_number;
  else
    if p_note_id is null then
      saved_id := public.create_patient_note(p_actor_user_id,p_patient_id,p_booking_id,p_note_type,
        p_occurred_at,p_title,p_body,case when p_finalize then 'final' else 'draft' end,
        p_corrects_note_id,p_request_id,p_body_document);
      saved_version := 1;
    else
      if not exists (select 1 from public.patient_notes where id=p_note_id and patient_id=p_patient_id) then
        raise exception 'not_found' using errcode='P0002';
      end if;
      saved_id := p_note_id;
      saved_version := public.append_patient_note_version(p_actor_user_id,p_note_id,p_expected_version,
        p_title,p_body,p_finalize,p_request_id,p_body_document);
    end if;
    insert into public.patient_note_receipts(submission_id,note_id,version_number,finalized)
      values(p_submission_id,saved_id,saved_version,p_finalize);
  end if;
  return jsonb_build_object('note_id',saved_id,'version',saved_version);
end;
$$;
revoke all on function public.save_patient_note_once(uuid,uuid,uuid,text,text,jsonb,boolean,uuid,uuid,integer,uuid,text,timestamptz,uuid)
  from public,anon,authenticated;
grant execute on function public.save_patient_note_once(uuid,uuid,uuid,text,text,jsonb,boolean,uuid,uuid,integer,uuid,text,timestamptz,uuid)
  to service_role;
notify pgrst,'reload schema';
commit;
