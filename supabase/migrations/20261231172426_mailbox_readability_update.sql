-- Keep the existing guide, its link and the complete timeline.
with changed as (
  update public.platform_updates u
  set title='Je ziet sneller wie je mailt en welke bijlagen je meestuurt',
      summary='In je postvak herken je afzenders aan hun initialen. Voor je een mail verstuurt, zie je het adres en je bijlagen nu samen bovenaan. Ook je cliënten krijgen een mail met meer ruimte tussen de alinea’s.',
      body=$copy$Open ‘Mailbox’. In ‘Postvak IN’ zie je bij ongelezen mails een groen bolletje. Op een breed scherm staat het e-mailadres onder de naam van de afzender. Kies ‘Ongelezen’ als je alleen de mails wilt zien die je nog moet lezen.

Open een mail en kies ‘Beantwoorden’. Wil je de vraag nog even lezen tijdens het schrijven? Tik op ‘Oorspronkelijk bericht’. Via ‘Sjablonen’ kun je een voorbeeldtekst kiezen. Zie je ‘Volgende afspraak’ naast de naam van je cliënt? Tik erop om de dag en het uur te zien.

Kies ‘Controleren’. Kijk bovenaan bij ‘Aan’ of het adres klopt, zeker als meerdere cliënten een adres delen. Heb je een bestand toegevoegd? Controleer ook de bestandsnaam. Met ‘Aanpassen’ ga je terug naar je tekst. Klopt alles? Kies ‘Mail versturen’.

Wil je zelf een bericht beginnen? Kies ‘Nieuwe mail’ en vul bij ‘Aan’ een naam of één e-mailadres in. Kies bij ‘Sjabloon’ bijvoorbeeld ‘Afspraak bevestigen’ en tik op ‘Invullen’. Kijk de naam en het tijdstip na. Bij een betaling vul je het bedrag zelf in. Via ‘Sjablonen beheren’ bewaar je je eigen teksten.

Met ‘Bijlage toevoegen’ kies je tot drie pdf’s, JPG’s of PNG’s van samen maximaal 3 MB. Gebruik mail voor praktische afspraken. Deel geen verslagen of medische gegevens via mail.

Wil je later verder schrijven? Wacht tot je ‘Concept automatisch bewaard’ ziet of kies ‘Concept bewaren’. Open daarna ‘Concepten’, kies je mail en tik op ‘Concept bewerken’.

Onder een mail kun je met ‘Gesprek bekijken’ de antwoorden terugvinden. Met ‘Terug’ ga je naar de vorige mail. Wil je iemand morgen terugmailen? Kies ‘Opvolgdatum’, ‘Morgen’ en ‘Datum bewaren’. Bij ‘Opvolgen’ zie je je gemarkeerde mails uit ‘Postvak IN’, ‘Verzonden’ en ‘Archief’. Tik op het gekleurde vlaggetje zodra je klaar bent.

Wil je nakijken wat er automatisch verstuurd is? Kies ‘Automatische mails’ naast ‘Verzonden’. Tik op je gsm eerst op de mapnaam. Zoek op naam of e-mailadres. Bij ‘Verzendkopie’ kun je de mail openen en ‘Verzendkopie bekijken’ kiezen. Je kunt de tekst tot een jaar nalezen. Persoonlijke toegangslinks zijn verborgen. Bij oudere of geplande afspraakmails geeft ‘Voorbeeld bekijken’ een voorbeeld met de huidige tekst.

Vanuit een dossier kun je via ‘Mailgeschiedenis’ en ‘Automatische mails’ op het adres van je cliënt zoeken. Via ‘Eigen mails’ keer je terug naar jullie andere berichten. Wil je op je gsm een mail archiveren? Open de mail en kies ‘Verplaats’ en ‘Archiveren’.$copy$,
      next_step='Zie je ‘Mislukt’ bij een automatische mail? Open de regel om te zien wat je kunt nakijken. Bij ‘Verzonden’ weet je dat de maildienst de mail heeft aanvaard. Je ziet niet of de ontvanger hem kreeg of las. Vraag bij twijfel eerst even na of de mail is aangekomen.',
      updated_at=now(), revision=u.revision+1, content_revision=u.revision+1,
      published=true, status='released', audience='dashboard',
      action_path='/admin/mailbox', action_label='Open je mailbox'
  where u.slug='praktijkmailbox' and not exists (
    select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Je kijkt je antwoord en je bijlagen samen na')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,'Je kijkt je antwoord en je bijlagen samen na',
       'Kies ‘Beantwoorden’. Op je gsm heb je meer plaats om te schrijven. Met ‘Sjablonen’ open je je voorbeeldteksten wanneer je die nodig hebt. Kies ‘Controleren’ en kijk bij ‘Aan’ naar het adres. Daaronder zie je welke bestanden je meestuurt. Met ‘Aanpassen’ kun je nog iets wijzigen.'
from changed c;
