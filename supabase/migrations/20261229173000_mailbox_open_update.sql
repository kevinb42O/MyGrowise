with changed as (
  update public.platform_updates u
  set summary='Je kunt je mailbox nu openen via het menu of de knop hieronder. Lees je mail, beantwoord een cliënt of plan meteen een afspraak vanuit het bericht.',
      updated_at=now(), revision=u.revision+1, content_revision=u.revision+1,
      published=true, status='released', audience='dashboard'
  where u.slug='praktijkmailbox' and not exists(
    select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Je kunt je mailbox weer openen')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,'Je kunt je mailbox weer openen',
       'Kreeg je te zien dat de pagina niet bestond? Kies opnieuw ‘Mailbox’ in het menu. In ‘Postvak IN’ vind je de binnengekomen mails. Kies een bericht en klik op ‘Beantwoorden’ om te reageren.'
from changed c;
