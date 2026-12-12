with inserted as (
  insert into public.platform_updates (
    slug, title, summary, body, next_step, status, category, audience, published, action_path, action_label
  ) values (
    'van-afspraak-naar-vervolg',
    'Je werkdag begint bij je afspraken',
    'Op je dashboard zie je wie er vandaag komt en wat nog aandacht vraagt. Open het verslag bij een afspraak of zoek samen met je cliënt een volgend moment.',
    $body$“Kan ik over twee weken weer op woensdagnamiddag?” Je kunt die vraag nu beantwoorden terwijl de cliënt nog bij je zit.

Kies bij de afspraak ‘Vervolgafspraak plannen’. De cliënt is al ingevuld. Controleer het afspraaktype en kies bij ‘Zoekvoorkeuren’ voor ‘+2 weken’, ‘Woensdag’ en ‘Middag’.

Voor online boekbare afspraken zoekt de agenda tot 90 dagen vooruit. Je ziet telkens tot drie voorstellen, waar mogelijk op verschillende dagen. Tik op een voorstel om het in je agenda te bekijken. Pas als je ‘Inplannen’ kiest, leg je de afspraak vast.

Wil je eerst je verslag afwerken? Kies op het dashboard ‘Vandaag’ en open ‘Verslag’ bij de afspraak. Je schrijft verder aan je concept of leest het definitieve verslag na. Is er nog geen verslag? Dan kun je meteen beginnen. Na het opslaan kun je meteen de vervolgafspraak plannen.$body$,
    'Probeer het bij je volgende afspraak. Welke stap kost je nog tijd? Laat het hieronder weten, zonder namen of andere cliëntgegevens.',
    'released', 'Agenda & cliënten', 'dashboard', true, '/admin', 'Bekijk je dagplanning'
  )
  on conflict (slug) do nothing
  returning id, status, revision
)
insert into public.platform_update_events (update_id, position, title, body, status, revision)
select id, step.position, step.title, step.body, status, revision
from inserted
cross join (values
  (1, 'Je werkdag in één oogopslag',
   'Wissel bij ‘Afspraken’ tussen ‘Vanaf nu’, ‘Vandaag’ en ‘Morgen’. Met ‘Namen verbergen’ vervang je cliëntnamen in de planning door nummers. Onder ‘Op te volgen’ zie je welke aanvragen, berichten en taken nog openstaan.'),
  (2, 'Het juiste dossier bij de hand',
   'Sorteer de gevonden dossiers op naam, eerstvolgende afspraak of recentste verslag. Met de pijltjestoetsen kies je een dossier en met Enter open je het. Vink ‘Open in nieuw tabblad’ aan om je zoekresultaten open te houden.'),
  (3, 'Een concept bewaren met ⌘S of Ctrl+S',
   'Bij het plakken blijven ook tijdsaanduidingen zoals ‘start=09:30’ staan. Weigert de editor een wijziging, dan controleer je eerst de zichtbare tekst. Blijft de bevestiging na het opslaan uit? Laat het formulier open en kijk in een tweede tabblad of het verslag er al staat. Probeer je het opnieuw met dezelfde inhoud in hetzelfde formulier, dan komt het verslag maar één keer in het dossier.'),
  (4, 'Een ander moment kiezen',
   'Is iemand je net voor? De cliënt en het afspraaktype blijven geselecteerd terwijl je een ander moment kiest. Je kunt ook een bestaande afspraak verplaatsen en daarbij het oorspronkelijke tijdstip blijven zien.'),
  (5, 'Een klein detail in het boek van Fien',
   'Kijk eens goed naar de hand van Fien. De sleutel ligt nu dwars op haar handpalm en behoudt zijn vorm als je hem oppakt. Op je telefoon is het tikvlak groter dan de sleutel zelf.')
) as step(position, title, body);
