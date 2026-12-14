# Herhalende blokkades in de praktijkagenda

Bouwplan en acceptatiecriteria van 14 december 2026

## Wat Virginie ermee kan doen

Virginie houdt om de twee weken op maandag van 12.30 tot 14.00 uur tijd vrij voor overleg. Ze stelt dat één keer in. Valt het overleg een keer weg, dan kan ze alleen die maandag vrijgeven. De volgende blokkade blijft op de oorspronkelijk geplande datum staan.

## Aanmaken

1. Kies in de praktijkagenda **Tijd blokkeren** of selecteer een tijdvak. Dezelfde opties komen onder **Beschikbaarheid → Afwijkingen & blokkades**. De gewone werkweek blijft intact.
2. Stel de eerste datum en de uren in of kies **Hele dag**. De optionele privénotitie geldt voor de reeks.
3. **Herhalen** staat standaard op **Eenmalig**. Kies anders dagelijks, wekelijks of maandelijks. Stel het interval in, bijvoorbeeld elke twee weken. Bij weken kun je meerdere weekdagen aanvinken. Bij maanden kies je een vaste datum of een patroon zoals de eerste of laatste maandag.
4. Kies **Tot en met** of **Na … keer**. Toon de eerstvolgende drie datums, de laatste datum, het aantal en een uitklapbare lijst met alle momenten. Markeer afwijkingen en laat de gebruiker individuele datums overslaan.
5. Bevestig met een knop die het werkelijke aantal noemt, bijvoorbeeld **5 momenten blokkeren**. Vernieuw de agenda, de lijst bij Beschikbaarheid en de vrije momenten meteen na de bevestiging.

**Voorbeeld voor de acceptatietest**
Elke twee weken op maandag vanaf 4 januari 2027, tot en met 1 maart 2027, van 12.30 tot 14.00 uur. De voorvertoning toont 4 en 18 januari, 1 en 15 februari en 1 maart. Als 1 februari al bezet is, kan Virginie die datum overslaan en de vier andere momenten vastleggen. De reeks schuift daardoor niet op.

## Beheren

- Geef elk moment in de agenda een herhaalsymbool en een leesbare beschrijving. Toon in Beschikbaarheid één regel per reeks met de eerstvolgende datum en een knop **Bekijk datums**. Losse blokkades blijven apart staan.
- Bij **Wijzigen** en **Opheffen** is **Alleen dit moment** de veilige standaard. Bied ook **Dit en alle volgende momenten** en **Alle toekomstige momenten van deze reeks** aan. Toon vóór bevestiging wat er verandert en hoeveel momenten het betreft. Laat reeds begonnen en verstreken momenten ongemoeid bij reekswijzigingen.
- Bij een wijziging vanaf een datum eindigt het oude patroon vlak vóór die datum. De nieuwe regel begint daar. Bewaar expliciet overgeslagen en individueel verplaatste momenten. Vraag een keuze als die uitzonderingen niet meer bij het nieuwe patroon passen. Laat verwijderde momenten nooit ongemerkt terugkomen.
- Een opgeheven blokkade maakt alleen tijd vrij waar de gewone werkuren, andere blokkades, externe agenda en boekingsregels dat toelaten. Er worden geen afspraken gemaakt, verplaatst of geannuleerd en er vertrekken geen cliëntmails.

## Voorgestelde grenzen voor de eerste versie

- Werk in Belgische kalenderdagen en lokale uren. Een blok van 12.30 uur blijft 12.30 uur bij de overgang tussen zomer- en wintertijd. Een hele dag loopt van lokale middernacht tot de volgende lokale middernacht. Vraag bij een dubbelzinnig of onbestaand uur om correctie van die datum.
- Een einddatum telt mee. **Na … keer** telt geplande datums vóór handmatige uitzonderingen. Een overgeslagen datum voegt achteraan geen extra datum toe. Een ontbrekende maanddag, bijvoorbeeld 31 februari, telt niet mee en verschuift niet naar een andere dag. Toon dit in de voorvertoning.
- Begin met maximaal 12 maanden en 366 geplande momenten per reeks. Toon bij de reeks de einddatum en **Verlengen** met een voorvertoning van alleen de extra datums. Dit is een productvoorstel. Voor automatisch doorlopende reeksen is later een afzonderlijke garantie nodig dat ieder nieuw boekbaar tijdvak al is afgeschermd.
- De functie geldt voor eigen praktijkblokkades. Een herhalende cliëntafspraak, een geïmporteerd MijnDiAd-item en een agendanotitie van het type ‘Blokkade’ zijn afzonderlijke functies.

## Conflicten en privacy

Controleer de volledige reeks, ook buiten de zichtbare kalendermaand. Toon bij conflicten de datum, uren en algemene reden. Laat de gebruiker de reeks aanpassen of de gemarkeerde datums uitdrukkelijk overslaan. Sla niets gedeeltelijk op zonder bevestiging. Aansluitende tijdvakken zijn toegestaan. Dubbele en gedeeltelijk overlappende blokkades krijgen een waarschuwing. Bij een onvolledige externe controle mag de voorvertoning geen zekerheid suggereren.

Controleer opnieuw tijdens het opslaan. Als er net een afspraak bijkwam, blijft de invoer staan en krijgt de gebruiker de bijgewerkte conflicten te zien. Alleen de eigenaar beheert de reeks. Cliënten zien uitsluitend welke tijden boekbaar zijn. Privénotities blijven buiten gedeelde weergaven, meldingen en logboekgegevens.

## Bouwvolgorde

1. **Kalenderregels en tests.** Maak één gedeelde berekening voor voorvertoning en opslag. Gebruik de bestaande tijdconversie uit `src/lib/brusselsTime.ts`. Reken met lokale kalenderdatums en zet elk moment afzonderlijk om. Test de vijf voorbeelddatums, meerdere weekdagen, maandultimo, schrikkeldag, hele dagen en beide klokwissels.
2. **Opslag en boekbaarheid.** Leg patroon, eigenaar, eindvoorwaarde en versie vast in een nieuwe reekstabel. Koppel elk concreet moment aan `availability_exceptions` met een optioneel reeksnummer en een unieke oorspronkelijke datum per reeks. Bewaar uitzonderingen onafhankelijk van het actuele tijdstip. Bestaande losse blokkades houden hun huidige werking. Door alle datums direct te bewaren, werken ook toekomstige boekingscontroles zonder extra cronjob of betaald abonnement.
3. **Veilige wijzigingen.** Breid de bestaande praktijkroutes en databasefuncties uit met voorvertonen, aanmaken, wijzigen, opheffen en verlengen. Gebruik per bewerking één transactie, de bestaande vergrendeling per therapeut, een versiecontrole en een unieke aanvraagcode voor herhaalde verzending. Houd de bestaande controles op boekingen en agenda-items in stand en controleer ook overlap tussen blokkades onderling. Laat de oude verwijderroute geen reeksuitzonderingen omzeilen.
4. **Beide schermen.** Hergebruik de invoer en voorvertoning in `UnifiedAgenda.tsx` en `praktijk/beschikbaarheid.astro`. Geef reeksinformatie mee via `practiceAgenda.ts`. Vervang de limiet van 50 losse toekomstige uitzonderingen in `practiceStore.ts` door paginering per reeks en per losse blokkade. Eén dagelijkse reeks mag andere blokkades niet uit beeld duwen.
5. **Aanvaarding en uitrol.** Controleer lokaal in Chromium en WebKit op mobiel en desktop. Test ook een gelijktijdige boeking, een dubbele klik, een gemiste bevestiging, twee tabbladen, uitzonderingen na een reekswijziging en meer dan 50 momenten. Controleer vrije momenten voor alle gekoppelde afspraaktypes, inclusief een afspraak die gedeeltelijk overlapt. Na toestemming voor bouw en uitrol volgt een proef met een afgeschermd testprofiel via de bestaande Vercel-integratie. Publiceer de uitleg in Updates zodra de functie live is bevestigd.
