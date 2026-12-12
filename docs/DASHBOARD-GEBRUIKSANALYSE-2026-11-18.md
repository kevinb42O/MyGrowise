# Dashboard: van technisch correct naar prettig dagelijks gebruik

Datum: 18 november 2026. Bronstaat bij afronding van de analyse: `11e8241`.

## Conclusie

De grootste kloof zit in taakregie en continuïteit. De beheeromgeving heeft veel functionele mogelijkheden en serieuze bescherming, maar de gebruiker moet geregeld zelf bepalen waar werk wacht, welk scherm nodig is en welke context opnieuw moet worden ingesteld. Een hoogwaardige werkplek neemt juist die kleine beslissingen en herhalingen weg.

De analyse betreft `/admin`, met agenda, cliëntendossiers en content-/modulebeheer als aangrenzende werkstromen. Het persoonlijke klantdashboard onder `/account` is niet integraal onderzocht. De prioriteiten hieronder drukken gebruiksimpact uit; dit is geen nieuwe lijst technische releaseblokkades.

## 1. Hoogste impact: de startpagina geeft onvoldoende richting aan de werkdag

De introductie belooft ‘wat nu aandacht vraagt’. De daadwerkelijke opbouw is kerncijfers, een brede omzetgrafiek, recente bestellingen en komende afspraken. Open werkpunten staan als telling met een link naar Instellingen in de footer. Er bestaan navigatiestippen en een notificatiebel, maar die geven verschillende soorten signalen en vormen geen geprioriteerd antwoord op ‘wat moet ik eerst doen?’.

Bron: `src/components/admin/DashboardContent.astro:65`, `:79`, `:107`; `src/layouts/AdminLayout.astro:90`.

Gebruiksgevolg: de beheerder moet de werkvoorraad uit meerdere schermen en signalen reconstrueren. Een omzetoverzicht kan correct zijn terwijl een dringende opvolgactie alsnog zoekwerk vraagt.

Verbetering: geef de dagelijkse hoofdtaak voorrang. Toon een kleine selectie van concrete uitzonderingen met reden, urgentie en rechtstreekse vervolghandeling, gevolgd door de afspraken van vandaag. Laat signalering en notificaties dezelfde bron gebruiken om dubbele opvolglijsten te vermijden. Voor een eigenaar die bewust financieel wil starten kan de financiële weergave beschikbaar blijven als voorkeur.

Succescriterium: de beheerder kan binnen enkele seconden benoemen wat de eerstvolgende relevante handeling is en die rechtstreeks openen.

## 2. Hoge dagelijkse impact: werkcontext is niet consequent herneembaar

Het cliëntzoekveld verwerkt de zoekterm via een POST en vervangt de lijst, maar schrijft de zoekterm niet in de URL en leest hem bij serverrendering niet terug. Alleen de status wordt deels via de URL bijgehouden. De server laadt de directory met een lege zoekterm. Terugkeer vanuit een dossier kan door browsercache goed lijken te gaan, maar verversen of opnieuw openen reconstrueert de zoekopdracht niet betrouwbaar.

Bron: `src/components/records/ClientDirectory.astro:38`, `:221`, `:247`; `src/lib/clientDirectoryPage.ts:28`.

In de agenda worden datum, weergave en professional wel in de URL bijgehouden. Bronfilter, zoekterm en diverse weergavekeuzes hebben die continuïteit niet. Bovendien gebruikt ‘+ Nieuw’ voor een eigen moment de actuele klok, ook wanneer een andere datum wordt bekeken. Klikken in de kalender neemt de gekozen datum wel mee. Dit is een verschil in uitgangspunt tussen twee routes naar dezelfde taak, geen bewezen productiefout.

Bron: `src/components/admin/UnifiedAgenda.tsx:121`, `:195`, `:253`, `:439`, `:451`, `:537`.

De nieuwe-cliëntdialoog heeft bovendien geen vergelijkbare bescherming voor gewijzigde invoer als de agendadialoog. Alleen sluiten wist de bestaande DOM-invoer niet aantoonbaar, maar verversen of verder navigeren kan die invoer verliezen. Zoeken naar een bestaand account gebruikt een volledige GET-navigatie. Bij een echte servervalidatiefout wordt de ingezonden nieuwe-cliëntinvoer wel teruggezet: het probleem betreft dus onderbreking en navigatie, niet alle foutpaden.

Bron: `src/components/records/ClientDirectory.astro:76`, `:87`, `:129`, `:154`; vergelijking `src/components/admin/AgendaDialog.tsx:17`.

Verbetering: maak terugkeer naar lijst en agenda een expliciet onderdeel van iedere taak. Behoud relevante selectie, filters en scrollpositie en bied bij aanmaken een voorspelbare datumkeuze vanuit de bekeken dag. Voor cliëntzoektermen is een privacybewuste keuze nodig: een URL kan namen/e-mailadressen in geschiedenis en logs opnemen. Een servergebonden tijdelijke zoekcontext is een alternatief; sla geen klinische inhoud in browseropslag op.

Succescriterium: zoek → open dossier → terug → open volgend dossier vereist geen herinvoer of opnieuw zoeken naar de vorige positie.

## 3. Hoge impact op vertrouwen: opslaan en publiceren hebben geen uniforme betekenis

De contenteditor combineert de status ‘Gepubliceerd’ met de generieke eindknop ‘Wijzigingen opslaan’ of ‘Content aanmaken’. De hulptekst vertelt dat publicatie onmiddellijk zichtbaar wordt, maar de actieknop maakt de consequentie niet expliciet.

De module-editor heeft afzonderlijke processen voor website-inhoud, verkoopbeschikbaarheid en materiaalpublicatie. Die scheiding is technisch zinvol, maar vraagt van de beheerder dat die zelf drie toestanden samen interpreteert. Gewone opslagacties herladen de pagina. Andere gewijzigde secties worden daarbij beschermd en teruggezet; de bijbehorende herstelmelding gebruikt hetzelfde foutkanaal als fouten.

Bron: `src/components/admin/ContentForm.astro:18`, `:34`, `:41`; `src/components/modules/ModuleEditor.astro:8`, `:11`, `:20`, `:33`, `:42`.

Verbetering: toon bovenaan een begrijpelijke status, zoals ‘Conceptmateriaal · website gepubliceerd · verkoop gepauzeerd’, met alleen de toepasselijke volgende stap. Gebruik duidelijke actie-intenties: ‘Concept bewaren’, ‘Publiceren’, ‘Live wijzigingen publiceren’ en ‘Verkoop activeren’. Bevestig gewone opslag lokaal en behoud de bewerkpositie; reserveer foutpresentatie voor fouten. Revisies, versiebeheer en bestaande invoerbescherming blijven nodig.

Succescriterium: vóór een klik kan de gebruiker uitleggen wat intern wordt bewaard, wat bezoekers zien en wat klanten kunnen kopen.

## 4. Structurele impact: navigatie vraagt veel kennis van de systeemindeling

Een volledig bevoegde beheerder krijgt twintig primaire bestemmingen. Agenda en Boekingen, Klanten en Cliëntendossiers, en Mailopvolging en Berichten hebben legitiem verschillende functies. De gebruiker moet echter vooraf weten welk onderscheid relevant is. De ingeklapte navigatie heeft inmiddels tooltips en de mobiele navigatie heeft focusbeheer; ontbrekende labels of ontbrekende toetsenbordondersteuning zijn dus niet als algemene defecten vastgesteld.

Bron: `src/layouts/AdminLayout.astro:38`; `src/components/admin/adminNavigation.ts:29`; `src/components/admin/navigationTooltips.ts`.

Verbetering: geef dagelijkse taken een vaste plek en plaats incidentele configuratie een niveau lager. Verbind account, dossier, afspraak en communicatie waar bevoegdheden dat toestaan met duidelijke contextlinks. Dat vereist geen samenvoeging van commerciële en klinische gegevens. Houd veelgebruikte zoek- en notificatiebediening herkenbaar bij wisselen tussen dashboard en agenda; de agenda verplaatst die nu naar de zijbalk.

Succescriterium: ‘Ik wil deze persoon helpen’ begint bij herkenbare context en vraagt geen kennis van de interne objectstructuur.

## 5. Concrete afwerkingskloof: laden en eindresultaat vertellen niet hetzelfde verhaal

Het dashboardlaadscherm toont nog een paneel ‘Aandacht nodig’ naast de omzetgrafiek. De geladen component toont dat paneel niet meer en laat de grafiek de breedte gebruiken. Het laadscherm reserveert ook altijd vier statistieken, terwijl de geladen analyticsstatistiek afhankelijk is van rechten. De placeholder komt dus aantoonbaar niet overeen met alle eindtoestanden. Of en hoeveel zichtbare verspringing optreedt, is niet gemeten.

Daarnaast hangt het hele dashboard aan één gecombineerde laadoperatie. Een fout in één gegevensbron kan het hele inhoudsdeel vervangen door een foutmelding. Aandachtsindicatoren behouden oude signalen bij fouten, maar tonen geen zichtbare ouderdom of onbekende status. Behouden gegevens zijn nuttig; de gebruiker moet wel kunnen onderscheiden tussen actueel gecontroleerd en tijdelijk onbekend.

Bron: `src/pages/admin/index.astro:18`; `src/components/admin/DashboardContent.astro:76`, `:79`, `:108`; `src/lib/superAdmin.ts:141`; `src/components/admin/AttentionIndicators.astro:23`.

Verbetering: laat laadstructuur en geladen structuur overeenkomen, ook per bevoegdheid. Isoleer fouten per informatieblok. Maak relevante veroudering of onbekende opvolgstatus begrijpelijk zichtbaar met een gerichte herstelactie.

Succescriterium: een defecte analyticsbron maakt afspraken en operationele informatie niet onbruikbaar; een onbekende toestand lijkt niet op een gecontroleerde nulstand.

## Secundaire observaties

- De standaardperiode ‘Alle tijd’ en de vaste analyticsperiode van dertig dagen zijn eerlijk gelabeld, maar naast elkaar vergelijken vraagt aandacht.
- Het dashboard haalt bij iedere laadoperatie de volledige orderhistoriek op in pagina's van vijfhonderd en berekent perioden daarna in geheugen. Dat is een schaalbaarheidsrisico; er is geen bewijs dat dit nu voelbare vertraging veroorzaakt. Meet echte wachttijden voordat een prestatieprobleem wordt geclaimd.
- Bestaande synthetische agendabeelden tonen hoe lange afspraaknamen en context binnen tijdvakken moeten passen. De actuele component kort informatie afhankelijk van de duur in. Controle met realistisch gevulde dagen, lange namen, overlap, browserzoom en fysieke touchbediening blijft nodig om de ergonomie definitief te beoordelen.
- Een netwerkfout bij cliëntzoeken wordt zichtbaar uitgelegd terwijl vorige resultaten behouden blijven, maar het foutblok heeft geen eigen alert/live region. Kondig aan dat de nieuwe zoekopdracht niet is uitgevoerd en voeg een gerichte herhaalactie toe. Bron: `src/components/records/ClientDirectory.astro:55`, `:236`.
- Cliëntaanmaak vanuit een afspraak vraagt ook e-mail en geboortedatum; losse dossieraanmaak vereist alleen voor- en achternaam. Dat kan functioneel terecht zijn, maar de reden voor de verschillende eisen verdient uitleg bij de afspraakingang. Bron: `src/components/admin/AgendaClientPicker.tsx:48`; `src/components/records/ClientDirectory.astro:75`.
- De cliëntkiezer combineert een combobox met actieve optie via aria-activedescendant en focusbare knoppen binnen opties. Toetsenbordhandlers zijn aanwezig; toets het gemengde focusmodel met een schermlezer voordat dit als probleem of als volledig toegankelijk wordt bestempeld. Bron: `src/components/admin/AgendaClientPicker.tsx:56`.

## Sterke basis die behouden moet blijven

De code bevat serieuze voorzieningen voor focusherstel, Escape, mobiele focusbegrenzing, onopgeslagen wijzigingen, foutmeldingen, opnieuw proberen en behoud van al geladen agenda-informatie. Dossierkoppeling maakt mogelijke dubbele identiteiten expliciet. Externe agenda-onzekerheid en afspraken buiten werkuren krijgen gerichte meldingen. Er is een eigen merkidentiteit en de taal sluit aan bij praktijkwerk. Dit zijn relevante onderdelen van hoogwaardige software.

## Aanbevolen volgorde

1. Leg de belangrijkste dagelijkse werkstroom vast: openen → prioriteit herkennen → persoon/afspraak openen → handelen → terugkeren.
2. Herstel continuïteit in zoeken, agenda en aanmaken.
3. Maak opslag, publicatie en verkoopstatus eenduidig, met lokale feedback.
4. Vereenvoudig de dagelijkse navigatie vanuit die werkstroom.
5. Stem laad-, fout- en verversgedrag af op de daadwerkelijke pagina; verifieer daarna visuele details met realistische gegevens.

## Onderzoek en grenzen

Twee onafhankelijke beoordelingen: een ontwerp-/taakbeoordeling en een technische bewijsanalyse. De ontwerpbeoordeling was afgerond voordat detectorresultaten in de synthese werden betrokken. Broncodeonderzoek is het primaire bewijs. De afzonderlijke lokale browsertab kwam op het aanmeldscherm; de ingelogde werkstromen zijn in deze run niet volledig live doorlopen. Bestaande lokale testbeelden zijn alleen ondersteunend gebruikt, omdat niet alle beelden de laatste bronstaat weergeven. Er zijn geen betrouwbare gemeten klik-, prestatie- of gebruikersscores uit deze run. Daarom is geen cijfer voor totale gebruikskwaliteit toegekend.

De mechanische detector meldde zestig adviespunten over lettergroottes, kleuren en afrondingen ten opzichte van DESIGN.md. Dat document beschrijft uitdrukkelijk alleen `/startpunt`. Deze afwijkingen zijn daarom geen aangetoonde dashboarddefecten en zijn niet gebruikt als bewijs dat het dashboard visueel tekortschiet. De ruwe uitvoer staat tijdelijk in `/tmp/mygrowise-assessment-b.json`. Geen live detectoroverlay: de beschikbare browser-evaluatie is alleen-lezen en de dashboardtab was niet aangemeld. Geen server voor deze analyse gestart.

Er zijn tijdens deze analyse geen applicatiecode, productiegegevens of instellingen gewijzigd. Dit rapport is de deliverable. Vervolgvragen over uitvoering zijn overgeslagen omdat de gebruiker uitsluitend analyse en rapportage heeft gevraagd.
