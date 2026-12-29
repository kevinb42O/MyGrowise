-- The PDF may take time to transfer and validate. Check the original version
-- under the same row lock as the existing update, audit and mail triggers.
create function public.update_assessment_delivery_if_current(
  p_actor uuid, p_id uuid, p_status text, p_instructions text, p_url text, p_report text, p_version timestamptz
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.assessment_deliveries
    where id = p_id and updated_at = p_version for update;
  if not found then
    raise exception 'delivery_changed';
  end if;
  perform public.update_assessment_delivery(p_actor, p_id, p_status, p_instructions, p_url, p_report);
end;
$$;
revoke all on function public.update_assessment_delivery_if_current(uuid,uuid,text,text,text,text,timestamptz)
  from public, anon, authenticated;
grant execute on function public.update_assessment_delivery_if_current(uuid,uuid,text,text,text,text,timestamptz)
  to service_role;
