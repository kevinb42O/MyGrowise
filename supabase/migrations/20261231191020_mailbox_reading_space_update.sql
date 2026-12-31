-- Add one milestone to the existing mailbox guide. Keep the previous tips and discussion.
with changed as (
  update public.platform_updates u
  set title='Je hebt meer ruimte om je mails en gesprekken te lezen',
      summary='Je ziet meteen meer van de tekst van je mail of gesprek. Met ‘Volledig scherm’ verberg je de lijst met mails en de rest van het dashboard. Zo lees je ook op je gsm makkelijker een lang bericht.',
      body=$intro$Open ‘Mailbox’ en kies een mail. Tik bovenaan naast ‘Terug’ op ‘Volledig scherm’. Op je gsm herken je die knop aan de vier hoekjes.

Wil je teruglezen wat je cliënt eerder schreef? Boven de tekst vind je ‘Gesprek bekijken’ naast ‘Opvolgdatum’. Ook in het gesprek kun je bovenaan ‘Volledig scherm’ kiezen. Tik op een naam om die mail open te klappen.

Met ‘Verkleinen’ of de Escape-toets ga je terug naar de gewone weergave. Je blijft in dezelfde mail of hetzelfde gesprek.

$intro$ || u.body || E'\n\n' || u.next_step,
      next_step='Wil je op een eerdere vraag reageren? Tik in het gesprek op de naam bij die mail en kies ‘Hierop antwoorden’. Met ‘Beantwoorden’ onderaan antwoord je op de laatste mail. Controleer het adres bij ‘Aan’ voor je verstuurt.',
      updated_at=now(), revision=u.revision+1, content_revision=u.revision+1,
      published=true, status='released', audience='dashboard',
      action_path='/admin/mailbox', action_label='Open je mailbox'
  where u.slug='praktijkmailbox' and not exists (
    select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Je leest een mail of gesprek op je hele scherm')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,'Je leest een mail of gesprek op je hele scherm',
       'Open een mail of kies ‘Gesprek bekijken’ boven de tekst. Tik op ‘Volledig scherm’ voor meer leesruimte. Zoek je een bestand? Kies in het gesprek ‘Bijlagen’. Met ‘Terug naar gesprek’ lees je verder waar je was.'
from changed c;
