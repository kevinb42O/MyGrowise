-- Publish only after the new screens are available. Keep feedback and earlier milestones.
with notes(slug,title,summary,tip,explanation) as (values
 ('startpunt-een-passende-route',
 'Zo help je iemand de eerste stap te kiezen',
 'Je cliënt kan op de homepage meteen starten of rustig verder scrollen. Op een telefoon blijven de antwoorden leesbaar, ook als je cliënt nog geen privacykeuze heeft gemaakt.',
 'Wat ziet je cliënt na de drie vragen?',
 'Kies ‘Vind je startpunt’ en daarna ‘Vind mijn startpunt’. Bij het voorgestelde profiel zie je meteen de leeftijd en de prijs. Wie liever zelf begint maar ook wil overleggen, krijgt uitleg bij het advies en kan zelf verder kijken. Via ‘Prijzen’ vind je de tarieven. Bij het plannen van een afspraak ziet je cliënt vóór de kalender dat je een account nodig hebt om te boeken.'),
 ('agenda-eerste-werkruimte',
 'Zo plan en wijzig je een afspraak',
 'In je weekagenda blijven de begintijden bij overlappende afspraken leesbaar. Zoek je met de pijltjestoetsen een cliënt, dan blijft de gekozen naam in beeld.',
 'Hoe laat je je cliënt weten dat een afspraak vervalt?',
 'Ga naar ‘Boekingen’ en kies ‘Status beheren’. Bij een bevestigde afspraak kun je ‘Annuleren en cliënt mailen’ kiezen. Wil je alleen vastleggen wat er gebeurd is? Onder ‘Alleen registreren’ staat ‘Registratie opslaan zonder e-mail’. Lukt verplaatsen niet, dan zie je welk uur je probeerde. De oorspronkelijke afspraak blijft staan.'),
 ('praktijk-afspraken-dossiers',
 'Zo download je de sessiedata voor een gekozen periode',
 'Je kunt de uitgevoerde sessies van één cliënt downloaden voor de periode die je invult. Je hoeft niet eerst op ‘Filteren’ te klikken.',
 'Hoe maak je een overzicht voor één maand?',
 'Open ‘Cliëntendossiers’, kies je cliënt en ga naar ‘Afspraken’. Vul bij ‘Van’ en ‘Tot’ bijvoorbeeld 1 en 30 november in. Kies ‘Uitgevoerde sessiedata downloaden’. Beide dagen tellen mee. Laat je beide datums leeg, dan krijg je alle uitgevoerde sessies. Bij een nieuw verslag staat op je telefoon ‘Opslaan als concept’ vóór ‘Definitief opslaan’.'),
 ('clienten-sneller-terugvinden',
 'Zo vind je een cliënt in een lange lijst',
 'Bij ‘Cliëntendossiers’ zie je hoeveel dossiers aan je zoekopdracht voldoen. Je kunt alle resultaten op naam, volgende afspraak of recentste verslag zetten.',
 'Hoe vind je wie het eerst aan de beurt is?',
 'Ga naar ‘Cliëntendossiers’ en kies bij ‘Sorteer’ voor ‘Eerstvolgende afspraak’. De eerstvolgende afspraak staat bovenaan, ook als die cliënt eerst op een andere pagina stond. Gebruik ‘Volgende’ en ‘Vorige’ om door de resultaten te bladeren.'),
 ('bestellen-toegang',
 'Zo zoek je een bestelling op nummer',
 'Je kunt het bestelnummer rechtstreeks uit de lijst kopiëren en in het zoekveld plakken. Het maakt niet uit of je het hekje mee kopieert.',
 'Hoe zoek je een betaling terug?',
 'Ga naar ‘Bestellingen’ en vul bij ‘Zoek bestelling’ het nummer met of zonder # in. Je kunt ook zoeken op de betalingsmededeling. Bij veel resultaten ga je met ‘Volgende’ verder. Je zoekopdracht blijft staan.'),
 ('klantaccounts-en-dossiers',
 'Zo bekijk je een klantaccount en registreer je een privacyverzoek',
 'Je ziet op de klantenfiche of een privacyverzoek is geregistreerd. Lukt het niet om dat te bevestigen, dan kun je eerst de lijst nakijken.',
 'Hoe voorkom je dat je een verzoek twee keer registreert?',
 'Ga naar ‘Klanten’ en kies ‘Bekijken’ bij de juiste persoon. Onder ‘AVG-verzoeken’ kies je het soort verzoek en klik je op ‘Verzoek registreren’. Je ziet daar meteen de bevestiging. Krijg je een waarschuwing? Kies ‘Controleer de lijst’ en kijk of je verzoek er al staat.'),
 ('updates-samen-verder',
 'Zo lees je verder terwijl je een reactie schrijft',
 'In een geopende update blijft je tekst staan als je naar de volgende pagina met reacties of eerdere berichten gaat.',
 'Wil je iets nakijken voor je je reactie verstuurt?',
 'Blader binnen dezelfde update met ‘Volgende’ of ‘Vorige’. Je kunt daarna verder typen. Verstuur je reactie voor je de update verlaat. Zie je bij het belletje alleen reviews, dan zie je meteen hoeveel je er nog kunt bekijken.')
), changed as (
 update public.platform_updates u
 set title=n.title, summary=n.summary, status='released', published=true,
     audience=case when u.slug='bestellen-toegang' then 'dashboard' else u.audience end,
     revision=u.revision+1,content_revision=u.revision+1,updated_at=now()
 from notes n
 where u.slug=n.slug and not exists (
   select 1 from public.platform_update_events e where e.update_id=u.id and e.title=n.tip
 )
 returning u.id,u.revision,u.status,n.tip,n.explanation
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(e.position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,c.tip,c.explanation
from changed c;

with inserted as (
 insert into public.platform_updates(slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label)
 values
 ('je-eigen-combinatie',
 'Zo stelt je cliënt zelf een combinatie samen',
 'Je cliënt ziet welke producten nu te koop zijn en hoeveel de combinatie kost. Ook het e-book over Fien telt mee voor de korting.',
 $body$Ga naar ‘Zelf aan de slag’ en kies ‘Stel je combinatie samen’. Kies bijvoorbeeld ‘Vragenlijsten’ en voeg HiPIC toe. Kies daarna ‘E-book’ en voeg het boek over Fien toe. Onder ‘Jouw combinatie’ zie je het voordeel en wat je samen betaalt.

Ga je vanuit het besteloverzicht terug naar het aanbod? Dan zie je opnieuw het gekozen soort product. Verwijder je iets, dan blijft het ook na vernieuwen uit je combinatie. Op de pagina ‘Online modules’ zie je welke modules nog in ontwikkeling zijn.$body$,
 'Heeft je cliënt een vraag? Bij ‘Contact’ blijven de gekozen reden en het bericht samen staan als je de pagina vernieuwt.',
 'released','Aanbod & aankopen','website',true,'/zelf-aan-de-slag','Bekijk het aanbod'),
 ('rapport-bij-een-afname',
 'Zo deel je een rapport bij één afname',
 'Je kunt bij een afzonderlijke vragenlijst een pdf tot 15 MB toevoegen. Wordt het uploaden onderbroken, dan kun je op dezelfde pagina opnieuw proberen met je uitleg erbij.',
 $body$Kies ‘Afnames & rapporten’ en klik bij de juiste vragenlijst op ‘Open afname’. Controleer de bestelling, kies de status en schrijf je uitleg bij ‘Instructies voor de klant’.

Kies onder ‘Rapport veilig leveren’ de pdf die bij deze afname hoort. Klik op ‘Afname opslaan’ en wacht op de bevestiging. Je klant vindt het rapport bij ‘Mijn aankopen’. Het vorige rapport blijft beschikbaar zolang het nieuwe nog niet is opgeslagen.$body$,
 'Wil je het volledige eindrapport van een profiel delen? Open dan de klantenfiche en ga naar ‘Gekochte profielen’.',
 'released','Aanbod & aankopen','dashboard',true,'/admin/afnames','Ga naar je afnames')
 on conflict(slug) do nothing returning id,slug,revision,status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select id,1,revision,status,
 case when slug='je-eigen-combinatie' then 'Welke producten kun je combineren?' else 'Wat als je geen bevestiging krijgt?' end,
 case when slug='je-eigen-combinatie' then 'Je kunt verschillende losse vragenlijsten, beschikbare modules en het e-book combineren. Bij ‘Prijzen’ zie je vanaf hoeveel producten de korting geldt. Een vast profiel heeft zijn eigen prijs.'
 else 'Houd de pagina open. Kijk bij ‘Afnames & rapporten’ in een ander tabblad of het rapport al beschikbaar is. Is de upload onderbroken, controleer dan het bestand en probeer opnieuw.' end
from inserted;
