-- Renew the existing dashboard guide once. Keep its URL, comments and timeline.
with changed as (
  update public.platform_updates u
  set title='Je leest een heel gesprek en geeft je mail zelf vorm',
      summary='Je ziet de vraag van je cliënt en je antwoorden onder elkaar. Je vindt alle bijlagen samen, kunt een afbeelding tussen je tekst zetten en hebt tien seconden om de verzending te stoppen.',
      body=$copy$Open ‘Mailbox’ en kies een mail. Tik onder de tekst op ‘Gesprek bekijken’. Je ziet de mails van oud naar nieuw. De laatste staat open. Tik op een naam om een eerdere mail te lezen of weer dicht te klappen. Je eigen antwoorden herken je aan ‘Jij’.

Zoek je een document? Kies bovenaan ‘Bijlagen’ en tik op de bestandsnaam om het te downloaden. Met ‘Terug naar gesprek’ ga je verder waar je was. Kies onderaan ‘Beantwoorden’ voor de laatste mail. Wil je op een eerdere vraag reageren? Open die mail en kies ‘Hierop antwoorden’.

Begin je zelf een mail? Kies ‘Nieuwe mail’ en vul bij ‘Aan’ een naam of één e-mailadres in. Met ‘Volledig scherm’ rechtsboven krijg je meer schrijfruimte. Kies ‘Verkleinen’ om terug te gaan.

Selecteer een stukje tekst en kies ‘Meer opmaak’. Op je gsm tik je op ‘Aa’. Wil je het uur van een afspraak laten opvallen? Kies bij ‘Tekstgrootte’ voor ‘Groot’ en bij ‘Tekstkleur’ voor ‘Groen’. Met ‘Markeren’ geef je de tekst een gele achtergrond. Met ‘Centreren’ zet je de hele alinea in het midden.

Wil je een afbeelding in de tekst? Zet je cursor op de juiste plek en kies ‘Afbeelding invoegen’. Kies een JPG of PNG. Wil je een los bestand meesturen? Sleep het naar je schrijfvenster of tik op ‘Bijlage toevoegen’. Je kunt in totaal drie bestanden meesturen, samen maximaal 3 MB. Ook afbeeldingen in je tekst tellen mee. Gebruik je mail voor praktische afspraken. Deel geen verslagen of medische gegevens via mail.

Kies ‘Controleren’ en kijk bij ‘Aan’ of het adres klopt. Kijk ook de tekst en je bijlagen na. Met ‘Aanpassen’ ga je terug. Kies ‘Mail versturen’ en laat het venster open tot je ‘Mail verstuurd’ ziet. Zolang de teller loopt, kun je met ‘Ongedaan maken’ terug naar je mail. Je tekst en je bestanden blijven staan. Na de tien seconden kun je de verzending niet meer stoppen.

Wil je later verder schrijven? Wacht op ‘Concept automatisch bewaard’ of kies ‘Concept bewaren’. Open daarna ‘Concepten’, kies je mail en tik op ‘Concept bewerken’.

Tijdens het antwoorden vind je de vraag terug via ‘Oorspronkelijk bericht’. Open ‘Sjablonen’ voor een voorbeeldtekst. Kies bijvoorbeeld ‘Afspraak bevestigen’ en tik op ‘Invullen’. Kijk de naam en het tijdstip na. Via ‘Sjablonen beheren’ bewaar je je eigen teksten. Een afbeelding voeg je toe nadat je het sjabloon hebt ingevuld. Zie je ‘Volgende afspraak’ bij een cliënt? Tik erop om de dag en het uur te zien.

Wil je morgen iemand terugmailen? Open de mail en kies ‘Opvolgdatum’, ‘Morgen’ en ‘Datum bewaren’. Bij ‘Opvolgen’ vind je je gemarkeerde mails terug. Tik op het gekleurde vlaggetje zodra je klaar bent.

Wil je nakijken wat er automatisch is verstuurd? Kies ‘Automatische mails’ naast ‘Verzonden’. Tik op je gsm eerst op de mapnaam. Zoek op naam of e-mailadres. Bij ‘Verzendkopie’ kun je de mail openen en ‘Verzendkopie bekijken’ kiezen. Je kunt de tekst tot een jaar nalezen. Persoonlijke toegangslinks zijn verborgen. Bij oudere of geplande afspraakmails zie je via ‘Voorbeeld bekijken’ een voorbeeld met de huidige tekst.

Vanuit een dossier kun je via ‘Mailgeschiedenis’ en ‘Automatische mails’ op het adres van je cliënt zoeken. Via ‘Eigen mails’ keer je terug naar jullie andere berichten. Wil je op je gsm een mail archiveren? Open de mail en kies ‘Verplaats’ en ‘Archiveren’.$copy$,
      next_step='Wil je bijvoorbeeld het uur van een afspraak aanpassen nadat je op ‘Mail versturen’ hebt getikt? Kies meteen ‘Ongedaan maken’, pas het uur aan en kies opnieuw ‘Controleren’ en ‘Mail versturen’.',
      updated_at=now(), revision=u.revision+1, content_revision=u.revision+1,
      published=true, status='released', audience='dashboard',
      action_path='/admin/mailbox', action_label='Open je mailbox'
  where u.slug='praktijkmailbox' and not exists (
    select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Je vindt de hele mailwisseling en je bijlagen bij elkaar')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,'Je vindt de hele mailwisseling en je bijlagen bij elkaar',
       'Kies ‘Gesprek bekijken’ en tik op een naam om die mail te lezen. Via ‘Bijlagen’ vind je de bestanden uit het gesprek. Bij het schrijven kun je met ‘Meer opmaak’ een datum markeren en met ‘Afbeelding invoegen’ een foto toevoegen. Na ‘Mail versturen’ heb je tien seconden om ‘Ongedaan maken’ te kiezen.'
from changed c;
