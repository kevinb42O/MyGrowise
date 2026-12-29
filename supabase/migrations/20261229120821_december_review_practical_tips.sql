-- Add practical tips to the existing topics, keeping their history and replies.
with tips(slug, title, body) as (values
  ('bestellen-toegang',
   'Hoe zoek je een combinatie van producten terug?',
   'Kopieer bij ‘Bestellingen’ de namen van de producten uit één bestelling, met de komma ertussen. Plak ze in ‘Zoek bestelling’. Weet je nog maar één naam? Dan kun je ook op dat ene product zoeken.'),
  ('rapport-bij-een-afname',
   'Wat doe je als dezelfde afname twee keer openstaat?',
   'Heb je de afname intussen in een ander venster opgeslagen? Dan blijft die laatste versie bewaard. Bij ‘Afname opslaan’ krijg je een waarschuwing als je nog in het oude venster werkt. Kopieer eerst je eigen tekst. Vernieuw daarna de pagina en kijk wat je nog wilt toevoegen voor je opnieuw opslaat.'),
  ('clienten-sneller-terugvinden',
   'Hoe vind je het juiste dossier als cliënten een e-mailadres delen?',
   'Open de afspraak en kies ‘Dossier openen of aanmaken’. Onder ‘Mogelijk bestaand dossier’ zie je welke dossiers bij het e-mailadres passen, ook als je veel cliënten hebt. Controleer de naam en het e-mailadres. Kies alleen bij de juiste persoon ‘Koppel aan dit dossier’.'),
  ('je-eigen-combinatie',
   'Hoe ga je terug zonder je keuze kwijt te raken?',
   'Heb je bij ‘Stel je combinatie samen’ alleen het e-book over Fien gekozen? Via de teruglink in het besteloverzicht kom je weer bij je combinatie. Gebruik je de pijltjes van je browser om terug of vooruit te gaan, dan zie je opnieuw de productsoort die je daar had gekozen. Bij een vast profiel brengt de teruglink je naar dat profiel.')
), revised as (
  update public.platform_updates u
     set revision=u.revision+1, content_revision=u.revision+1, updated_at=now()
    from tips t
   where u.slug=t.slug and u.published and u.status='released'
     and not exists (select 1 from public.platform_update_events e where e.update_id=u.id and e.title=t.title)
  returning u.id,u.revision,u.status,t.title,t.body
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select r.id, coalesce((select max(e.position) from public.platform_update_events e where e.update_id=r.id),0)+1,
       r.revision,r.status,r.title,r.body
from revised r;
