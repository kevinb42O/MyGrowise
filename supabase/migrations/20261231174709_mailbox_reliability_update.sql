-- Publish one milestone on the existing guide and keep its discussion and URL.
with changed as (
  update public.platform_updates u
  set title='Je controleert de ontvanger van je concept en ziet nieuwe antwoorden',
      summary='Wijzig je de ontvanger van een bewaarde mail? Je krijgt een extra vraag voor je bewaart of verstuurt. Ook een gesprek dat je al aan het lezen bent, krijgt nu de nieuwe antwoorden erbij.',
      body=$copy$Open ‘Mailbox’ en kies ‘Concepten’. Open je mail en tik op ‘Concept bewerken’. Verander je de ontvanger bij ‘Aan’? Dan pauzeert het automatisch bewaren. De tekst en de bijlagen blijven staan. Kijk dus goed na of de naam, de afspraak en de bestanden bij de nieuwe ontvanger horen.

Kies ‘Concept bewaren’ of ‘Controleren’. Lees het adres in de vraag die verschijnt. Klopt er iets niet? Kies ‘Annuleren’ en pas je mail aan. Kijk ook goed naar de naam als twee cliënten een e-mailadres delen.

Wil je een antwoord nalezen? Open een mail en kies ‘Gesprek bekijken’. Je ziet de vraag vóór het antwoord, ook als de klok van je cliënt anders staat. Je vindt eerdere mails vaker terug als er tussendoor een bericht verwijderd is. Tik op een naam om die mail open of dicht te klappen.

Terwijl je leest, komen nieuwe antwoorden erbij zodra je mailbox nieuwe mail ophaalt. Je kunt op je plaats blijven lezen. Zie je ‘Nieuw bericht’? Tik erop om naar het laatste antwoord te gaan. Met ‘Mail ophalen’ bovenaan kun je zelf meteen kijken of er nieuws is. ‘Beantwoorden’ onderaan hoort bij de laatste mail. Open een eerdere mail en kies ‘Hierop antwoorden’ als je op die vraag wilt reageren.

Zoek je een document? Kies in het gesprek ‘Bijlagen’ en tik op de bestandsnaam. Via ‘Terug naar gesprek’ ga je verder waar je was. Bij ‘Doorsturen’ kun je met ‘Originele bijlagen toevoegen’ ook een pdf of foto meesturen die zonder naam binnenkwam. Je ziet dan bijvoorbeeld ‘bijlage-1.pdf’.

Begin je zelf een bericht? Kies ‘Nieuwe mail’ en vul bij ‘Aan’ een naam of één e-mailadres in. Met ‘Volledig scherm’ krijg je meer schrijfruimte. Bij een antwoord vind je de vraag terug via ‘Oorspronkelijk bericht’. Tik op ‘Volgende afspraak’ als je de dag en het uur wilt nakijken.

Via ‘Sjablonen’ kun je een voorbeeldtekst kiezen. Kies bijvoorbeeld ‘Afspraak bevestigen’ en tik op ‘Invullen’. Je kunt de voornaam of het bedrag in je eigen sjabloon vet maken. De gegevens worden ook dan ingevuld. Bij een betaling vul je het bedrag zelf in. Via ‘Sjablonen beheren’ bewaar je je eigen teksten.

Selecteer tekst en kies ‘Meer opmaak’ of tik op je gsm op ‘Aa’. Je kunt bijvoorbeeld de ‘Tekstgrootte’ en de ‘Tekstkleur’ kiezen of met ‘Markeren’ het uur van een afspraak laten opvallen. Je ziet beter welke knoppen aanstaan. Met Escape sluit je de extra opmaak en kun je verder schrijven.

Zet je cursor in de tekst en kies ‘Afbeelding invoegen’ voor een JPG of PNG. Als de foto niet opent, krijg je een melding. Kies dan een andere foto of ga verder zonder de bijlage. Voor een los bestand kies je ‘Bijlage toevoegen’ of sleep je het naar je schrijfvenster. Je kunt drie bestanden meesturen, samen maximaal 3 MB. Afbeeldingen in de tekst tellen mee. Kies foto’s van maximaal 20 megapixels.

Wil je later verder schrijven? Wacht op ‘Concept automatisch bewaard’ of kies ‘Concept bewaren’. Klaar om te versturen? Kies ‘Controleren’, kijk het adres en de inhoud na en kies ‘Mail versturen’. Laat je venster open tot je bevestiging krijgt. Je hebt tien seconden om met ‘Ongedaan maken’ terug te gaan naar je mail.

Wil je morgen iemand terugmailen? Kies ‘Opvolgdatum’, ‘Morgen’ en ‘Datum bewaren’. Bij ‘Opvolgen’ vind je de mail terug. Tik op het gekleurde vlaggetje zodra je klaar bent.

Wil je nakijken wat er automatisch is verstuurd? Kies ‘Automatische mails’ naast ‘Verzonden’. Tik op je gsm eerst op de mapnaam. Zoek op naam of e-mailadres. Bij ‘Verzendkopie’ kies je ‘Verzendkopie bekijken’. Je kunt de tekst tot een jaar nalezen. Persoonlijke toegangslinks zijn verborgen. Bij oudere of geplande afspraakmails zie je via ‘Voorbeeld bekijken’ een voorbeeld met de huidige tekst. Vanuit een dossier vind je de mails van die cliënt via ‘Mailgeschiedenis’.$copy$,
      next_step='Wil je dezelfde afspraaktekst voor een andere cliënt gebruiken? Begin met ‘Nieuwe mail’, kies eerst de cliënt bij ‘Aan’ en vul dan het sjabloon in. Zo neem je geen oude afspraak of bijlage mee. Gebruik je mail voor praktische afspraken en deel geen verslagen of medische gegevens via mail.',
      updated_at=now(), revision=u.revision+1, content_revision=u.revision+1,
      published=true, status='released', audience='dashboard',
      action_path='/admin/mailbox', action_label='Open je mailbox'
  where u.slug='praktijkmailbox' and not exists (
    select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Je krijgt een extra vraag als je de ontvanger wijzigt')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,'Je krijgt een extra vraag als je de ontvanger wijzigt',
       'Verander je bij ‘Concept bewerken’ het adres? Kijk de tekst en de bijlagen na voor je bevestigt. In ‘Gesprek bekijken’ zie je voortaan nieuwe antwoorden terwijl je leest. Je kunt ook bestanden zonder naam doorsturen en je krijgt een melding als een foto niet opent.'
from changed c;
