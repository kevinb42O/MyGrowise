-- Only refresh the original wording, preserving later editorial changes.
with refreshed as (
  update public.platform_update_events e set
    body='Maak je eigen locaties aan bij ‘Mijn locaties’ en vink per locatie de afspraaktypes aan. Je kunt ook rechtstreeks in een roosterblok ‘Locatie toevoegen’ kiezen. Voor een roosterblok heb je minstens één boekbaar afspraaktype op die locatie nodig.',
    revision=u.revision+1
  from public.platform_updates u
  where e.update_id=u.id and u.slug='roosterblokken-per-locatie-en-afspraaktype'
    and e.position=2 and e.body like 'De locaties komen uit je boekbare afspraaktypes.%'
  returning e.update_id
)
update public.platform_updates set revision=revision+1,content_revision=content_revision+1,updated_at=now()
where id in (select update_id from refreshed);

with inserted as (
  insert into public.platform_updates (
    slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label
  ) values (
    'zelf-locaties-en-afspraaktypes-koppelen',
    'Voeg zelf locaties toe en koppel je afspraaktypes',
    'Geef je bijvoorbeeld intakes in Brugge én online? Je kunt hetzelfde afspraaktype aan meerdere praktijklocaties koppelen. Per locatie kies je wanneer cliënten er terechtkunnen.',
    $body$Open ‘Beschikbaarheid’ en ga naar ‘Mijn locaties’. Klik op ‘Locatie toevoegen’ en vul een naam in, bijvoorbeeld ‘Brugge’. Je kunt ook het volledige adres toevoegen. Cliënten zien die gegevens bij het boeken en in hun bevestiging.

Vink de afspraaktypes aan die je op deze locatie aanbiedt en klik op ‘Locatie opslaan’. Je gewone werkweek blijft ongewijzigd.

Kies ‘Roosterblok toevoegen’ om uren open te stellen. Kies een herhalend patroon of een eenmalig roosterblok, selecteer ‘Brugge’ en controleer de afspraaktypes en uren. Bekijk het voorbeeld en bevestig.$body$,
    'Kies ‘Bewerken’ bij een locatie om het adres of de gekoppelde afspraaktypes aan te passen.',
    'released','Agenda & cliënten','dashboard',true,'/praktijk/beschikbaarheid','Open beschikbaarheid'
  ) on conflict (slug) do nothing returning id,status,revision
)
insert into public.platform_update_events (update_id,position,title,body,status,revision)
select id,step.position,step.title,step.body,status,revision from inserted cross join (values
 (1,'Kan ik een locatie toevoegen terwijl ik een roosterblok maak?',
  'Ja. Klik bij de locatiekeuze op ‘Locatie toevoegen’ en koppel minstens één boekbaar afspraaktype. Na het opslaan is de nieuwe locatie geselecteerd. Je dagen en uren blijven ingevuld.'),
 (2,'Wat gebeurt er met mijn online afspraken?',
  'Binnen een roosterblok in Brugge kunnen cliënten alleen de gekozen afspraaktypes in Brugge boeken. Buiten dat blok blijft je gewone online aanbod gelden.'),
 (3,'Kan ik een locatie archiveren?',
  'Kies ‘Bewerken’ en daarna ‘Archiveren’. Als er nog toekomstige afspraken of roosterblokken op de locatie staan, krijg je eerst uitleg. Eerdere afspraken blijven bewaard.')
) as step(position,title,body);
