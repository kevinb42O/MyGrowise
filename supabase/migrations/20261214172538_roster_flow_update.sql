-- Keep the existing walkthrough in sync without replacing later editorial changes.
update public.platform_updates set
  body=$body$Kies ‘Tijd blokkeren’ in je praktijkagenda of bij ‘Beschikbaarheid’. Kies daarna ‘Herhalend patroon’ of ‘Eenmalige blokkade’.

Heb je om de twee weken op maandag overleg? Selecteer bij ‘Herhaal op’ alleen MA en kies bij ‘Elke’ de optie ‘2 weken’. Vul de uren en de begindatum in. Kies een einddatum of een aantal keer. Voor een dagelijkse of maandelijkse reeks kies je ‘Uitgebreid herhalen’.

Klik op ‘Voorbeeld bekijken’. Als een dag al bezet is, kun je die overslaan. Controleer het aantal op de knop en bevestig. Bestaande afspraken blijven staan.$body$,
  revision=revision+1,content_revision=content_revision+1,updated_at=now()
where slug='herhalende-blokkades-in-je-agenda' and content_revision=1
  and body like '%Vul bij het aantal weken 2 in%';

with inserted as (
  insert into public.platform_updates (
    slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label
  ) values (
    'roosterblokken-per-locatie-en-afspraaktype',
    'Roosterblokken per locatie en afspraaktype',
    'Stel bijvoorbeeld om de twee weken een voormiddag open voor online intakes. Je kiest zelf de dagen, uren, locatie en afspraaktypes.',
    $body$Open ‘Beschikbaarheid’ en kies ‘Roosterblok toevoegen’. Dat kan ook via ‘+ Nieuw’ in je praktijkagenda. Kies ‘Herhalend patroon’ of ‘Eenmalig roosterblok’.

Kies de locatie. Standaard zijn alle boekbare afspraaktypes van die locatie toegelaten. Wil je alleen intakes? Open ‘Afspraaktypes selecteren’, vink de algemene keuze uit en vink de gewenste intakes aan.

Kies voor een herhaling de weekdagen en het interval. Vul de uren in en controleer de datums via ‘Voorbeeld bekijken’. Bevestig om het roosterblok op te slaan.$body$,
    'In ‘Beschikbaarheid’ kun je een roosterblok wijzigen, verlengen of opheffen. Met ‘Tijd blokkeren’ houd je tijd vrij voor jezelf.',
    'released','Agenda & cliënten','dashboard',true,'/praktijk/beschikbaarheid','Open beschikbaarheid'
  ) on conflict (slug) do nothing returning id,status,revision
)
insert into public.platform_update_events (update_id,position,title,body,status,revision)
select id,step.position,step.title,step.body,status,revision from inserted cross join (values
 (1,'Wat gebeurt er met mijn werkweek?',
  'Binnen het roosterblok kunnen cliënten alleen de gekozen afspraaktypes boeken. Buiten je gewone werkuren opent een blok extra tijd. Na het opheffen geldt je gewone werkweek weer.'),
 (2,'Welke locaties kan ik kiezen?',
  'De locaties komen uit je boekbare afspraaktypes. Voor een fysieke locatie moet er een actief, boekbaar afspraaktype met die locatie aan je praktijk gekoppeld zijn.'),
 (3,'Wat blijft afgeschermd?',
  'Bestaande afspraken en privéblokkades blijven staan. Een afspraak moet volledig binnen het roosterblok passen. Je boekingstermijn en de controles van de externe agenda blijven gelden.')
) as step(position,title,body);
