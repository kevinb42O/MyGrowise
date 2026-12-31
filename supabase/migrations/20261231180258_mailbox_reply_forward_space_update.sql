-- Keep the existing guide, its link and comments. Mark this milestone as new once.
with changed as (
  update public.platform_updates u
  set title='Je hebt meer ruimte om te antwoorden en mails door te sturen',
      summary='Ook bij ‘Beantwoorden’ en ‘Doorsturen’ gebruik je nu bijna je hele scherm. Je kunt de vraag van je cliënt erbij nemen terwijl je antwoordt. Stuur je een mail door? Dan zie je waar je zelf iets kunt schrijven en kies je of de bijlagen meegaan.',
      body=$intro$Open ‘Mailbox’, kies een mail en tik op ‘Beantwoorden’. Met ‘Oorspronkelijk bericht’ lees je de vraag boven je antwoord. Tik er nog eens op om de vraag in te klappen. Je antwoord blijft staan. Wil je een voorbeeldtekst gebruiken? Kies ‘Sjablonen’. Op een breed scherm vind je beide knoppen naast het onderwerp. Op je gsm staan ze eronder.

Wil je een mail doorsturen? Kies ‘Doorsturen’, vul bij ‘Aan’ het nieuwe adres in en schrijf je toelichting boven ‘Doorgestuurd bericht’. Kijk ook na welke informatie uit de eerdere mail je wilt delen.

Zaten er bestanden bij de mail? Kies ‘Originele bijlagen toevoegen’ als je ze wilt meesturen. Met ‘Bijlage toevoegen’ kies je een bestand van je eigen toestel. Tik op ‘Controleren’ en kijk het adres, de tekst en de bestandsnamen na. Met ‘Aanpassen’ ga je terug naar je mail.

$intro$ || replace(u.body, 'Bij een antwoord vind je de vraag terug via ‘Oorspronkelijk bericht’. ', ''),
      next_step='Wil je alleen een routebeschrijving doorsturen? Kies ‘Originele bijlagen toevoegen’ en verwijder met het kruisje naast de bestandsnaam wat je niet wilt delen. Controleer ook de tekst van de eerdere mail. Deel geen verslagen of medische gegevens via mail.',
      updated_at=now(), revision=u.revision+1, content_revision=u.revision+1,
      published=true, status='released', audience='dashboard',
      action_path='/admin/mailbox', action_label='Open je mailbox'
  where u.slug='praktijkmailbox' and not exists (
    select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Je krijgt ook bij een antwoord of doorgestuurde mail meer schrijfruimte')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,'Je krijgt ook bij een antwoord of doorgestuurde mail meer schrijfruimte',
       'Kies ‘Beantwoorden’ en open ‘Oorspronkelijk bericht’ om de vraag terug te lezen. Kies je ‘Doorsturen’, dan schrijf je boven de eerdere mail. De bijlagen gaan pas mee als je ze toevoegt.'
from changed c;
