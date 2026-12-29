-- Keep search terms in the POST body. Rank all permitted matches before taking a page.
create function public.patient_directory_page(p_actor uuid, p_search text, p_status text, p_sort text, p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 with search as (
   select public.patient_search_text(left(trim(coalesce(p_search,'')),80)) term
 ), candidates as (
   select p.id,p.full_name,p.email,p.customer_user_id,p.status,p.created_at,p.updated_at,
          public.patient_search_text(p.full_name) normalized_name,public.patient_search_text(p.email) normalized_email,s.term
   from public.patients p cross join search s
   where public.patient_actor_can_access(p_actor,p.id)
     and (p_status='all' or p.status::text=p_status)
 ), matches as materialized (
   select c.*,ns.note_count,ns.latest_note_at,b.next_at
   from candidates c
   left join public.patient_note_statistics ns on ns.patient_id=c.id
   left join (select patient_id,min(starts_at) next_at from public.bookings
              where status in ('confirmed','pending') and starts_at>=now() group by patient_id) b on b.patient_id=c.id
   where c.term='' or not exists (
     select 1 from regexp_split_to_table(c.term,'\s+') t
     where strpos(c.normalized_name,t)=0 and strpos(c.normalized_email,t)=0
   )
 ), bounds as (
   select count(*) total,greatest(1,(count(*)+24)/25) pages from matches
 ), limits as (
   select *,least(pages,greatest(1,p_page)) page from bounds
 ), sliced as (
   select m.* from matches m
   order by
     case when p_sort='next' then m.next_at end asc nulls last,
     case when p_sort='latest' then m.latest_note_at end desc nulls last,
     case when p_sort='name' then m.normalized_name end,
     case when m.term='' then m.updated_at end desc,
     case when m.term='' then 0 when m.normalized_name=m.term or m.normalized_email=m.term then 0
       when not exists (select 1 from regexp_split_to_table(m.term,'\s+') token
         where not exists (select 1 from regexp_split_to_table(m.normalized_name,'\s+') word where starts_with(word,token))
         and not starts_with(m.normalized_email,token)) then 1 else 2 end,
     m.normalized_name,m.id
   limit 25 offset (select (page-1)*25 from limits)
 )
 select jsonb_build_object('total',total,'pages',pages,'page',page,'items',coalesce((
   select jsonb_agg(jsonb_build_object(
     'id',s.id,'fullName',s.full_name,'email',s.email,'customerUserId',s.customer_user_id,'status',s.status,
     'createdAt',s.created_at,'updatedAt',s.updated_at,'noteCount',coalesce(s.note_count,0),
     'latestNoteAt',s.latest_note_at,'nextAppointmentAt',s.next_at,
     'activeAssignments',array(select coalesce(nullif(pr.full_name,''),'Medewerker')
       from public.patient_assignments a left join public.profiles pr on pr.id=a.user_id
       where a.patient_id=s.id and a.ended_at is null order by pr.full_name,a.user_id)
   )) from sliced s
 ),'[]'::jsonb)) from limits;
$$;
revoke all on function public.patient_directory_page(uuid,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.patient_directory_page(uuid,text,text,text,integer) to service_role;
