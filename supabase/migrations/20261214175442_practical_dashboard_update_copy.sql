-- Editorial corrections only. Keep dates, read receipts, feedback and existing links to events.
with copy (slug, content_revision, old_title, title, summary, body, next_step, action_path, action_label) as (
  values
  ('roosterblokken-per-locatie-en-afspraaktype', 2, 'Roosterblokken per locatie en afspraaktype',
   'Reserveer een ochtend voor één afspraaktype',
   'Wil je op woensdagochtend alleen online intakes doen? Met een roosterblok kies je welke afspraken je op dat moment aanbiedt en waar.',
   'Open ‘Beschikbaarheid’ en kies ‘Roosterblok toevoegen’. Kies ‘Eenmalig roosterblok’ voor één ochtend of ‘Herhalend patroon’ voor meerdere woensdagen.

Kies je locatie. Klik op ‘Afspraaktypes selecteren’, vink ‘Alle afspraaktypes op deze locatie’ uit en vink alleen de intakes aan.

Vul de dag en de uren in. Kies bij een herhaling hoe vaak je het blok wilt inplannen. Controleer de datums via ‘Voorbeeld bekijken’ en bevestig.',
   'Wil je die ochtend helemaal vrijhouden? Kies dan ‘Tijd blokkeren’.',
   '/praktijk/beschikbaarheid', 'Open beschikbaarheid'),

  ('zelf-locaties-en-afspraaktypes-koppelen', 1, 'Voeg zelf locaties toe en koppel je afspraaktypes',
   'Voeg een praktijklocatie toe',
   'Geef je intakes in Brugge én online? Je kunt dezelfde intake op beide locaties aanbieden en voor elke locatie andere uren kiezen.',
   'Open ‘Beschikbaarheid’ en ga naar ‘Mijn locaties’. Klik op ‘Locatie toevoegen’ en vul een naam in, bijvoorbeeld ‘Brugge’. Je kunt ook het volledige adres toevoegen. Cliënten zien die gegevens bij het boeken en in hun bevestiging.

Vink de afspraaktypes aan die je op deze locatie aanbiedt en klik op ‘Locatie opslaan’. Je gewone werkweek blijft ongewijzigd.

Kies ‘Roosterblok toevoegen’ om uren open te stellen. Kies een herhalend patroon of een eenmalig roosterblok, selecteer ‘Brugge’ en controleer de afspraaktypes en uren. Bekijk het voorbeeld en bevestig.',
   'Kies ‘Bewerken’ bij een locatie om het adres of de gekoppelde afspraaktypes aan te passen.',
   '/praktijk/beschikbaarheid', 'Open beschikbaarheid'),

  ('herhalende-blokkades-in-je-agenda', 2, 'Herhalende blokkades in je agenda',
   'Houd terugkerende momenten vrij in je agenda',
   'Heb je om de twee weken overleg of houd je elke vrijdagmiddag vrij? Stel de herhaling één keer in. Op die momenten kunnen cliënten geen afspraak boeken.',
   'Kies in je praktijkagenda ‘+ Nieuw’ en dan ‘Tijd blokkeren’. Voor één keer kies je ‘Eenmalige blokkade’. Voor een reeks kies je ‘Herhalend patroon’.

Heb je om de twee weken op maandag overleg? Selecteer bij ‘Herhaal op’ alleen MA en kies bij ‘Elke’ voor ‘2 weken’. Vul de uren en de begindatum in. Kies een einddatum of geef aan hoe vaak het overleg plaatsvindt.

Klik op ‘Voorbeeld bekijken’. Je kunt een bezette dag overslaan. Controleer de datums en bevestig. Bestaande afspraken blijven staan.',
   'Kijk bij ‘Beschikbaarheid’ onder ‘Afwijkingen & blokkades’. Met ‘Bekijk datums’ kun je een moment wijzigen of weer vrijgeven.',
   '/praktijk/agenda', 'Open mijn agenda'),

  ('reviews-op-de-homepage', 1, 'Reviews op de homepage',
   'Lees een review voor die op de homepage komt',
   'Via het belletje zie je wanneer iemand een review heeft geschreven. Jij beslist of die op de homepage mag verschijnen.',
   'Open de melding of ga naar ‘Reviews’ en kies ‘Te bekijken’. Lees de tekst en controleer ook de naam die erbij staat.

Gaat de review over de website, het contact of de organisatie van de begeleiding? Controleer of de schrijver geen persoonlijke of medische gegevens deelt. Kies daarna ‘Publiceren’ en ‘Gecontroleerd en publiceren’ om de review op de homepage te zetten.',
   'Heb je de melding al gelezen? Onder ‘Op te volgen’ vind je de reviews die je nog moet bekijken.',
   '/admin/reviews', 'Bekijk de reviews'),

  ('afspraaktypes-en-uurroosters-opslaan', 1, 'Afspraaktypes en uurroosters opslaan',
   'Pas je werkuren aan en stel een afspraaktype in',
   'Je kunt één werkdag aanpassen zonder de rest van je week opnieuw in te vullen. Per afspraaktype kies je wie de afspraak aanbiedt en hoelang die duurt.',
   'Werk je op maandag van 9 tot 12 uur en van 13 tot 17 uur? Vul bij ‘Beschikbaarheid’ onder ‘Gewone werkweek’ de voormiddag in. Kies ‘+ Tijdsblok’ voor de namiddag en klik op ‘Schema opslaan’.

Ga voor een nieuw afspraaktype naar ‘Afspraaktypes’. Kies bij ‘Behandeling’ een bestaande groep of geef de nieuwe groep een naam. Vink de therapeuten aan die deze afspraak aanbieden.',
   'Overlappen twee tijdsblokken? Je ziet bij welke dag je de uren moet aanpassen. De rest van je invoer blijft staan.',
   '/admin/afspraaktypes', 'Open afspraaktypes'),

  ('van-afspraak-naar-vervolg', 1, 'Je werkdag begint bij je afspraken',
   'Open een verslag of plan de volgende afspraak',
   'Vanuit je dagplanning kun je meteen een verslag schrijven en samen met je cliënt een volgend moment zoeken.',
   'Ga op je dashboard naar ‘Vandaag’ en kies ‘Verslag’ bij de afspraak. Je kunt een nieuw verslag beginnen, verder schrijven aan een concept of het definitieve verslag nalezen.

Kies na het opslaan ‘Vervolgafspraak plannen’. Dat kan ook rechtstreeks bij de afspraak. De cliënt is al ingevuld. Controleer het afspraaktype.

Wil je over twee weken op woensdagnamiddag afspreken? Kies bij ‘Zoekvoorkeuren’ voor ‘+2 weken’, ‘Woensdag’ en ‘Middag’. Tik op een voorstel om het in je agenda te bekijken. Pas met ‘Inplannen’ leg je de afspraak vast.',
   'Voor online boekbare afspraken zie je tot drie voorstellen tegelijk, tot 90 dagen vooruit. Vind je geen geschikt moment? Kies ‘Voorkeuren wissen’ om meer mogelijkheden te zien.',
   '/admin', 'Bekijk je dagplanning'),

  ('dashboard-sneller-in-beeld', 1, 'Het dashboard laadt sneller',
   'Je dashboard laadt sneller',
   'Je kunt je afspraken al bekijken terwijl de andere cijfers op je dashboard nog verschijnen.',
   'Wil je weten hoeveel omzet je de afgelopen week had? Kies ‘Laatste 7 dagen’ op je dashboard. Je ziet de omzet, het aantal betaalde bestellingen en de grafiek voor die periode.

Kies daarna ‘Laatste 30 dagen’ om te vergelijken. Je afspraken en recente bestellingen blijven in beeld.',
   'Met de terugknop van je browser ga je terug naar de vorige periode.',
   '/admin', 'Open het dashboard'),

  ('betrouwbaarder-opslaan-en-discreter-zoeken', 1, 'Betrouwbaarder opslaan en discreter zoeken',
   'Discreet zoeken en dubbele invoer voorkomen',
   'De naam van je cliënt blijft uit de link naar het overzicht. Een dubbele klik verstuurt hetzelfde bericht maar één keer.',
   'Zoek een cliënt op naam of e-mailadres en kies ‘Bekijk alle resultaten’. Kopieer je de link naar het overzicht, dan staat de naam of het e-mailadres daar niet in.

Bij terugkerende kosten kun je dezelfde termijn niet per ongeluk twee keer afvinken. Heb je de betaling in één tabblad al genoteerd? Dan blijft de volgende termijn open als je in een ander tabblad nog eens klikt.',
   'Twijfel je of een bericht is verstuurd? Kijk eerst in het gesprek. Bij een betaling kun je de betaalgeschiedenis nakijken.',
   '/admin/clienten', 'Open cliëntendossiers'),

  ('updates-samen-verder', 1, 'Een vaste plek om MyGrowise te zien groeien',
   'Vind een update en stel je vraag',
   'In ‘Updates’ lees je wat er veranderd is op de website en in je dashboard. Je kunt je vraag meteen bij het juiste onderwerp stellen.',
   'Kies ‘Website’ of ‘Dashboard’. Zoek je iets over je agenda? Typ dan ‘afspraak’ in het zoekveld en open het bericht dat je nodig hebt.

Schrijf onderaan bij ‘Jouw vraag of opmerking’ wat je wilt weten. Klik op ‘Feedback versturen’. Het antwoord vind je later onder dezelfde update.',
   'Vink ‘Alleen nieuw’ aan als je alleen de updates wilt zien die je nog niet hebt gelezen.',
   '/admin/updates', 'Bekijk alle updates'),

  ('mail-verzonden-terugvinden', 1, 'Terugvinden welke mails zijn verstuurd',
   'Kijk na of een e-mail is verstuurd',
   'In ‘Mailopvolging’ zie je wanneer een bericht is verstuurd, welke mails nog gepland zijn en welke verzendingen zijn mislukt.',
   'Zoek je een afspraakbevestiging? Open ‘Mailopvolging’, kies ‘Verzonden’ en selecteer bij ‘Categorie’ de optie ‘Afspraken’. Kijk bij de ontvanger op welke datum en om hoe laat de mail is verstuurd.

Staat de mail er niet bij? Kijk bij ‘Gepland’ of hij nog moet vertrekken. Bij ‘Mislukt’ zie je welke mails je moet nakijken.',
   '‘Verzonden’ vertelt je dat de mail is verstuurd. Je kunt hier niet zien of de ontvanger hem heeft ontvangen of gelezen.',
   '/admin/mail', 'Open mailopvolging'),

  ('clientgegevens-afspraakkeuze', 1, 'Cliëntgegevens en afspraken krijgen meer ruimte',
   'Wijzig cliëntgegevens en plan een afspraak',
   'In het dossier vind je de contactgegevens en afspraken van je cliënt op aparte tabbladen.',
   'Heeft een cliënt een nieuw telefoonnummer? Open het dossier via ‘Cliëntendossiers’. Kies ‘Cliëntgegevens’ en daarna ‘Gegevens bewerken’. Pas het nummer aan en klik op ‘Gegevens opslaan’.

Wil je ook een afspraak maken? Ga in hetzelfde dossier naar ‘Afspraken’ en kies ‘Afspraak plannen’.',
   'Bij ‘Afspraken’ kun je via ‘Afspraakdetails’ nakijken bij wie de cliënt verwacht wordt.',
   '/admin/clienten', 'Open cliëntendossiers'),

  ('fien-interactief-lezen', 1, 'Fien krijgt een interactieve leeswereld',
   'Samen lezen en tekenen met Fien',
   'Kinderen kunnen in het digitale boek zelf bladeren, kleuren en de sleutel uit Fiens hand nemen.',
   'Wil je het boek aan een gezin laten zien? Ga op de homepage naar het boek van Fien en kies ‘Probeer de interactieve inkijk’. Veeg over het scherm of gebruik de pijltjes om te bladeren.

In het volledige boek kan een kind op de kleurbladen een kleur kiezen en tekenen met een vinger, pen of muis.',
   'Wil je de illustraties rustiger bekijken? Open het menu in het boek en kies ‘Rustig bladeren’.',
   null, null),

  ('praktijk-afspraken-dossiers', 1, 'Afspraken en dossiers dichter bij elkaar',
   'Afspraken en verslagen in hetzelfde dossier',
   'Je kunt in het dossier van een cliënt nakijken wanneer jullie elkaar zagen en meteen het verslag erbij nemen.',
   'Open ‘Cliëntendossiers’ en kies de cliënt. Onder ‘Afspraken’ zie je de afspraken die bij dit dossier horen. Kies ‘Afspraakdetails’ om een afspraak te bekijken.

Ga naar ‘Verslagen’ om het vorige verslag te lezen. Kies ‘Nieuw verslag’ om het gesprek van vandaag te noteren.',
   'Wil je later verder schrijven? Kies ‘Opslaan als concept’.',
   '/admin/clienten', 'Open cliëntendossiers'),

  ('startpunt-een-passende-route', 1, 'Een persoonlijker startpunt voor bezoekers',
   'Help bezoekers een eerste stap te kiezen',
   'Met drie korte vragen ontdekken bezoekers of ze liever zelf aan de slag gaan of met iemand praten.',
   'Weet iemand niet waar te beginnen? Verwijs die persoon naar ‘Vind je startpunt’. Met ‘Vind mijn startpunt’ begint de eerste vraag.

Na drie antwoorden krijgt de bezoeker een suggestie en kan die meteen verder naar een profiel of persoonlijke begeleiding. De keuzehulp geeft geen diagnose.',
   'Bezoekers hebben geen account nodig. Hun antwoorden worden niet bewaard.',
   '/startpunt', 'Probeer de keuzehulp'),

  ('website-rustiger-op-telefoon', 1, 'Een website die ook op je telefoon prettig leest',
   'Op je telefoon sneller naar je aankopen',
   'Op een klein scherm vind je de aankopen, online modules en begeleiding in hetzelfde menu.',
   'Open de website op je telefoon en tik bovenaan op de menuknop. Onderaan het menu vind je ‘Mijn aankopen’ en ‘Online modules’.

Zoekt iemand uitleg over een gesprek? Kies dan ‘Begeleiding’. Via ‘Contact’ kan de bezoeker een vraag stellen.',
   'Weet iemand nog niet wat het beste past? Onder in het menu staat ook ‘Vind je startpunt’.',
   '/aankopen', 'Open Mijn aankopen'),

  ('bestellen-toegang', 1, 'Van bestellen naar toegang',
   'Van overschrijving naar toegang tot een aankoop',
   'Bij ‘Bestellingen’ zie je welke overschrijvingen je nog moet controleren voordat de klant toegang krijgt.',
   'Open ‘Bestellingen’ en kies ‘Open overschrijvingen’. Klik bij de juiste bestelling op ‘Controleer betaling’.

Vergelijk het bedrag en de mededeling met de overschrijving op je bankrekening. Staat de juiste betaling op je rekening? Vink de bevestiging aan en klik op ‘Bevestig ontvangen betaling’. Daarmee geef je de betaalde inhoud vrij.',
   'Een klant kan zelf melden dat er betaald is. Wacht met bevestigen tot je de betaling op je rekening ziet.',
   '/admin/bestellingen', 'Open bestellingen'),

  ('agenda-eerste-werkruimte', 1, 'De agenda krijgt een centrale plek',
   'Bekijk je week en plan een afspraak',
   'In ‘Agenda’ kun je je afspraken per dag, week of maand bekijken. Met ‘Lijst’ zie je ze onder elkaar.',
   'Kies ‘Week’ voor een overzicht van je planning. Gebruik de pijltjes om naar de vorige of volgende week te gaan. Met ‘Vandaag’ kom je weer bij de huidige datum.

Kies ‘+ Nieuw’ en dan ‘Cliëntafspraak’. Kies de cliënt, het afspraaktype en een vrij moment. Controleer de gegevens en klik op ‘Inplannen’.',
   'Zoek je een specifieke datum? Klik op de datum bovenaan de agenda en kies de dag die je wilt bekijken.',
   '/admin/agenda', 'Open de agenda'),

  ('eerste-basis-mygrowise', 1, 'Hier begon MyGrowise',
   'De eerste versie van MyGrowise',
   'De eerste versie van MyGrowise dateert van 18 september 2026. Via ‘Terugblik’ kun je eerdere veranderingen aan de website en het dashboard terugvinden.',
   'Wil je terugzoeken wanneer de agenda of de cliëntendossiers erbij kwamen? Open ‘Updates’, kies ‘Terugblik’ en typ ‘agenda’ of ‘dossier’ in het zoekveld.

Kies ‘Website’ om terug te lezen wat er voor bezoekers veranderde, bijvoorbeeld hoe ze een aankoop terugvinden.',
   'Wis je zoekterm en kies ‘Alles’ bij de omgeving. Met ‘Beschikbaar’ vind je de uitleg bij de functies die je al kunt gebruiken.',
   '/admin/updates', 'Bekijk alle updates')
), corrected as (
  update public.platform_updates as u
  set title = c.title, summary = c.summary, body = c.body, next_step = c.next_step,
      action_path = c.action_path, action_label = c.action_label
  from copy as c
  where u.slug = c.slug and u.published
    and u.content_revision = c.content_revision and u.title = c.old_title
  returning u.id, u.slug
), tips (slug, position, old_title, title, body) as (
  values
  ('roosterblokken-per-locatie-en-afspraaktype', 1, 'Wat gebeurt er met mijn werkweek?',
   'Ook buiten je gewone werkuren',
   'Je kunt ook een extra ochtend openstellen op een dag waarop je normaal vrij bent. Hef je het roosterblok op, dan geldt je gewone werkweek weer.'),
  ('roosterblokken-per-locatie-en-afspraaktype', 2, 'Welke locaties kan ik kiezen?',
   'Staat je locatie er nog niet bij?',
   'Kies ‘Locatie toevoegen’ en vink minstens één afspraaktype aan dat cliënten daar kunnen boeken. Je kunt je locaties later aanpassen bij ‘Mijn locaties’.'),
  ('roosterblokken-per-locatie-en-afspraaktype', 3, 'Wat blijft afgeschermd?',
   'Past de afspraak in het roosterblok?',
   'Een afspraak van een uur kan in een blok van 9 tot 12 uur ten laatste om 11 uur starten. Bestaande afspraken en geblokkeerde tijd blijven staan. Ook je boekingstermijn en je gekoppelde agenda blijven meetellen.'),
  ('herhalende-blokkades-in-je-agenda', 1, 'Eén keer een ander uur',
   'Eén overleg verplaatsen of schrappen',
   'Kies ‘Wijzigen’ om alleen dat overleg te verplaatsen. Je kunt de wijziging ook laten ingaan vanaf die datum of alle toekomstige momenten aanpassen. Valt het overleg weg? Kies ‘Opheffen’.'),
  ('herhalende-blokkades-in-je-agenda', 2, 'Ook de laatste maandag van de maand',
   'Elke laatste maandag van de maand',
   'Kies een maandag als begindatum. Open ‘Uitgebreid herhalen’ en kies bij ‘Maandelijks’ de laatste maandag. Kies je een vaste datum zoals de 31e, dan slaat de agenda maanden zonder die dag over.'),
  ('herhalende-blokkades-in-je-agenda', 3, 'Een reeks verlengen',
   'Een reeks verlengen',
   'Je kunt tot twaalf maanden vooruit plannen. Kies ‘Verlengen’ om de volgende datums te bekijken en te bevestigen. Sla je een datum over, dan blijft de einddatum dezelfde.'),
  ('reviews-op-de-homepage', 1, 'Wat mag er online?',
   'Wanneer wijs je een review af?',
   'Ook een kritische review mag online. Bevat de tekst details over een behandeling of herkenbare informatie over iemand anders? Kies ‘Afwijzen’ en selecteer de reden. Met ‘Afwijzen en inhoud wissen’ verwijder je de inhoud.'),
  ('reviews-op-de-homepage', 2, 'En als iemand zich bedenkt?',
   'Een review van de homepage halen',
   'Kies bij een gepubliceerde review ‘Offline halen’. De schrijver krijgt na het versturen ook een persoonlijke link om de eigen review te verwijderen. Een verwijderde review telt niet meer mee voor de gemiddelde score.'),
  ('afspraaktypes-en-uurroosters-opslaan', 1, 'De juiste duur per therapeut',
   'Een langere afspraak bij één therapeut',
   'Een nieuw afspraaktype begint met 50 minuten. Wil je voor één therapeut een uur voorzien? Vul daar bij ‘Afwijkende duur’ 60 minuten in. Laat het veld leeg voor wie de standaardduur gebruikt.'),
  ('afspraaktypes-en-uurroosters-opslaan', 2, 'Hetzelfde weekschema op beide plaatsen',
   'Heeft iemand het rooster al aangepast?',
   'Krijg je een waarschuwing bij het opslaan? Laat je formulier open. Open het rooster in een tweede tabblad en vergelijk de uren voor je verdergaat.'),
  ('afspraaktypes-en-uurroosters-opslaan', 3, 'Als de bevestiging uitblijft',
   'Geen bevestiging na het opslaan?',
   'Kijk in een tweede tabblad bij ‘Afspraaktypes’ of het nieuwe type al in de lijst staat. Meld je daar opnieuw aan als dat nodig is. Ontbreekt het nog? Probeer het opnieuw vanuit het eerste formulier.'),
  ('van-afspraak-naar-vervolg', 1, 'Je werkdag in één oogopslag',
   'Als iemand meekijkt',
   'Kies ‘Namen verbergen’ om de namen in je dagplanning door nummers te vervangen. Met ‘Namen tonen’ zet je ze terug.'),
  ('van-afspraak-naar-vervolg', 2, 'Het juiste dossier bij de hand',
   'Je zoekresultaten bij de hand houden',
   'Vink bij ‘Cliëntendossiers’ de optie ‘Open in nieuw tabblad’ aan. Zo kun je na het lezen van een verslag meteen verder in de lijst.'),
  ('van-afspraak-naar-vervolg', 3, 'Een concept bewaren met ⌘S of Ctrl+S',
   'Een verslag later afwerken',
   'Kies ‘Opslaan als concept’ of druk op ⌘S op een Mac of Ctrl+S op Windows. Zie je geen bevestiging? Laat je tekst open en kijk in een tweede tabblad bij ‘Verslagen’ of het concept er staat.'),
  ('van-afspraak-naar-vervolg', 4, 'Een ander moment kiezen',
   'Als het gekozen uur intussen bezet is',
   'Kies een ander voorstel. De cliënt en het afspraaktype blijven ingevuld. Verplaats je een bestaande afspraak, dan blijft het oorspronkelijke tijdstip zichtbaar.'),
  ('van-afspraak-naar-vervolg', 5, 'Een klein detail in het boek van Fien',
   'Ook nieuw in het boek van Fien',
   'Lees je samen op een telefoon? Tik op de sleutel in Fiens hand. Ook als je net naast de sleutel tikt, kun je hem oppakken.'),
  ('dashboard-sneller-in-beeld', 1, 'Snelheid gemeten op het live dashboard',
   'Welke periode zie je?',
   'De gekozen periode staat bij de omzet en boven de grafiek. Lukt het niet om nieuwe cijfers te tonen? Dan blijven de vorige periode en de bijbehorende cijfers staan. Probeer het even later opnieuw.'),
  ('betrouwbaarder-opslaan-en-discreter-zoeken', 1, 'Beschikbaar in je dashboard',
   'Hetzelfde uur in beide agenda’s',
   'Je ziet in het dashboard en in je praktijkagenda hetzelfde Belgische uur voor een afspraak. Ook bij de overgang naar zomer- of wintertijd hoef je niets om te rekenen.'),
  ('updates-samen-verder', 1, 'Het idee krijgt vorm',
   'Wat kun je al gebruiken?',
   'Kies ‘Beschikbaar’ voor functies die je al kunt gebruiken. Bij ‘In ontwikkeling’ zie je waar nog aan gewerkt wordt.'),
  ('updates-samen-verder', 2, 'Je Updates-sectie is beschikbaar',
   'Een idee doorgeven',
   'Beschrijf wat je probeerde te doen en waar je vastliep. Laat namen en andere gegevens van cliënten weg.'),
  ('mail-verzonden-terugvinden', 1, 'De verzendgeschiedenis is gecontroleerd',
   'Een oudere mail terugvinden',
   'Onder ‘Overgeslagen of onbevestigd’ staan ook oudere mails waarvan we niet zeker weten of ze verstuurd zijn. Controleer dit voor je dezelfde mail opnieuw stuurt.'),
  ('clientgegevens-afspraakkeuze', 1, 'Cliëntgegevens en afspraakkeuze uitgewerkt',
   'De juiste therapeut kiezen',
   'Controleer bij het plannen de therapeut en het afspraaktype voor je een tijdstip kiest. De cliënt is al ingevuld als je vanuit het dossier vertrekt.'),
  ('fien-interactief-lezen', 1, 'De leeswereld is opgebouwd',
   'Samen de sleutel zoeken',
   'Vraag het kind om de sleutel in Fiens hand te zoeken. Tik op de sleutel om hem op te pakken.'),
  ('praktijk-afspraken-dossiers', 1, 'De praktijkflow is doorlopen',
   'Een afspraak uit een vorige maand zoeken',
   'Vul bij ‘Afspraken’ de datums ‘Van’ en ‘Tot’ in en kies ‘Filteren’. Zo zie je alleen de afspraken uit die periode.'),
  ('startpunt-een-passende-route', 1, 'De keuzehulp kreeg haar vorm',
   'Een antwoord aanpassen',
   'Kies tijdens het invullen ‘Vorige vraag’. Bij het resultaat kun je ‘Laatste antwoord wijzigen’ of ‘Opnieuw beginnen’ kiezen.'),
  ('website-rustiger-op-telefoon', 1, 'De mobiele pagina’s zijn verfijnd',
   'Terug naar de homepage',
   'Tik bovenaan op het MyGrowise-logo om terug te gaan naar de startpagina.'),
  ('bestellen-toegang', 1, 'De aankoopflow is uitgewerkt',
   'Heeft de klant geen bevestigingsmail gekregen?',
   'Open de bestelling en kijk bij ‘Betaling en toegang’ of de mail is verstuurd. Je kunt dit ook nakijken in ‘Mailopvolging’ bij de categorie ‘Bestellingen’.'),
  ('agenda-eerste-werkruimte', 1, 'De centrale agenda is opgebouwd',
   'Tijd voor jezelf inplannen',
   'Kies bij ‘+ Nieuw’ voor ‘Eigen moment’ om bijvoorbeeld een overleg in je agenda te zetten.'),
  ('eerste-basis-mygrowise', 1, 'Het vertrekpunt is vastgelegd',
   'Een onderwerp terugvinden',
   'Zoek op een woord dat je in je werk gebruikt, zoals ‘verslag’. Ook als dat woord alleen in de uitleg staat, vind je de update terug.')
)
update public.platform_update_events as e
set title = t.title, body = t.body
from corrected as u join tips as t on t.slug = u.slug
where e.update_id = u.id and e.position = t.position and e.title = t.old_title;
