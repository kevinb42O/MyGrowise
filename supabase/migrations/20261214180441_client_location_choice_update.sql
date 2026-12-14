with inserted as (
  insert into public.platform_updates (
    slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label
  ) values (
    'je-client-kiest-de-locatie',
    'Je cliënt kiest waar jullie afspreken',
    'Bied je gesprekken online en in Brugge aan? Je cliënt kiest eerst de locatie en ziet daarna de gesprekken die je daar aanbiedt. Bij elk gesprek staan de vrije uren in je agenda.',
    $body$Open je publieke profiel en kies ‘Plan een gesprek’. Bij ‘Waar wil je afspreken?’ kan je cliënt bijvoorbeeld ‘Online’ of ‘Brugge’ kiezen. Bied je maar één locatie aan? Dan staan de gesprekken meteen in beeld.

Kies bij een gesprek ‘Vrije momenten’. Je cliënt kan al vóór het inloggen een dag en uur kiezen. Na het aanmelden controleren we of dat uur nog vrij is. Pas wanneer je cliënt op ‘Afspraak definitief boeken’ klikt, staat de afspraak vast.

In ‘Mijn begeleiding’ ziet je cliënt waar jullie afspreken. Heb je een adres ingevuld? Dan staat het bij de afspraak en in de bevestigingsmail.$body$,
    'Kijk op je publieke profiel welke gesprekken je cliënten per locatie kunnen kiezen.',
    'released','Agenda & cliënten','dashboard',true,'/begeleiding','Bekijk de therapeuten'
  ) on conflict (slug) do nothing returning id,status,revision
)
insert into public.platform_update_events (update_id,position,title,body,status,revision)
select id,step.position,step.title,step.body,status,revision from inserted cross join (values
 (1,'Zie je alleen Online?',
  'Ga naar ‘Beschikbaarheid’ en voeg bij ‘Mijn locaties’ je praktijk toe. Vink de afspraaktypes aan en kies ‘Locatie opslaan’. Kies daarna ‘Roosterblok toevoegen’ en stel uren open voor die locatie.'),
 (2,'Ontbreekt een gesprek op je locatie?',
  'Kijk of je het gesprek aan die locatie hebt gekoppeld en in je roosterblok hebt toegelaten. Een gesprek van 75 minuten past alleen in een blok van minstens 75 minuten.'),
 (3,'Wat als je agenda vol zit?',
  'Je cliënt ziet dat er geen vrije uren zijn en kan een ander gesprek of een andere locatie kiezen.')
) as step(position,title,body);
