with changed as (
  update public.platform_updates u
  set summary='Je kunt ook op je gsm een mail schrijven en beantwoorden. Verwijder je per ongeluk een concept? Dan kun je het terugzetten en verder schrijven, met je bijlagen erbij.',
      updated_at=now(), revision=u.revision+1, content_revision=u.revision+1,
      published=true, status='released', audience='dashboard'
  where u.slug='praktijkmailbox' and not exists (
    select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Je kunt een verwijderd concept terugzetten')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,'Je kunt een verwijderd concept terugzetten',
       'Open ‘Mailbox’. Tik op je gsm op ‘Postvak IN’ om van map te wisselen. Kies ‘Prullenbak’, open je verwijderde concept en tik op ‘Terug naar Concepten’. Open de mail daarna in ‘Concepten’ en kies ‘Concept bewerken’. Met ‘Controleren’ kijk je je tekst, de ontvanger en je bijlagen na voor je de mail verstuurt.'
from changed c;
