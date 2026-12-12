# Bouwplan voor de zes praktijkextra’s

Dit plan is opgesteld op 7 december 2026 op basis van commit `20cc3eb`, die bij de controle ook op `origin/main` stond. De vergelijking steunt op de code en de [eerdere praktijkacceptatie](PRAKTIJK-ACCEPTATIE-2026-11-18.md). De werking in productie, de ontvangerslijst en de Google–MijnDiAd-keten zijn voor dit plan niet opnieuw beproefd.

De bestaande mailverzending en agenda vormen de basis. Eén betaalmail bedient beide afspraakstatussen. Voor Google Agenda is een nieuwe koppeling nodig. De werking van de online planner van MijnDiAd wordt eerst met één testafspraak gecontroleerd.

## Vergelijking met de bestaande praktijkwerking

| Extra | Geschatte tijd | Prijs | Al aanwezig | Toe te voegen |
|---|---:|---:|---|---|
| Informatiemail naar overgezette cliënten | 0,5–1 uur | €15 | Bestaande SMTP-verzending en mailsjablonen. Er is geen specifieke verzendronde of goedgekeurde ontvangerslijst aangetoond. [Mailverzending](../src/lib/commerce/websiteMail.ts) | Eén tekst en één gecontroleerde ontvangerslijst. Na akkoord één afzonderlijke mail per uniek, geldig adres. Houd de uitkomst per ontvanger bij, zodat een onderbreking gericht kan worden opgevolgd. |
| Mailen vanuit het dossier met bijlagen | 3–5 uur | €90 | Het dossier toont het e-mailadres. Het mailtransport ondersteunt bijlagen en een instelbaar antwoordadres. [Dossier](../src/components/records/ClientRecord.astro), [mailtransport](../src/lib/commerce/websiteMail.ts) | Open via het adres een mailvenster met onderwerp, bericht en vaste handtekening. Controleer op de server de bestaande dossierrechten, het bestandstype en de limiet van drie pdf’s of afbeeldingen en in totaal 3 MB. Toon de verzendstatus in het dossier en laat antwoorden bij Virginies bevestigde mailbox aankomen. |
| Betaalmail na een sessie | 1,5–2,5 uur | €45 | De status **Uitgevoerd** en een mailhistoriek bestaan al op de afspraak. [Afspraakdetail](../src/components/practice/AppointmentDetail.astro) | Voeg **Betalingsverzoek versturen** toe. Virginie controleert ontvanger, bedrag, IBAN, begunstigde en mededeling vóór verzending. Bewaar de verzendstatus per afspraak en bescherm tegen dubbele verzending. Facturatie en automatische betalingscontrole vallen buiten dit onderdeel. |
| Betaalmail bij een no-show | 0,5–1 uur | €15 | **Niet verschenen** en de interne facturatieaanduiding bestaan al. De registratie zelf verstuurt geen mail. [Afspraakdetail](../src/components/practice/AppointmentDetail.astro) | Gebruik dezelfde betaalactie bij **Niet verschenen**. Virginie kiest zelf of en hoeveel ze aanrekent. Een eerder verstuurd betalingsverzoek blijft ook na een statuscorrectie zichtbaar. |
| Vervolg plannen met de agenda in beeld | 1,5–2,5 uur | €45 | De vervolgknop geeft de cliënt mee aan het afsprakenformulier. De agenda toont bezetting en vrije momenten en kan al afspraken aanmaken. [Afspraakdetail](../src/components/practice/AppointmentDetail.astro), [agenda](../src/components/admin/UnifiedAgenda.tsx) | Open vanuit dossier of afspraak de bestaande agenda met de cliënt voorgeselecteerd. Neem vanuit een afspraak de therapeut over. Gebruik vanuit een dossier een eenduidige toewijzing of laat kiezen als er meerdere mogelijkheden zijn. Hergebruik de boekingscontrole bij opslaan. |
| Afspraken doorsturen naar Google Agenda | 2–4 uur | €90 | MyGrowise leest al bezette momenten uit MijnDiAd. In de code staat nog geen uitgaande koppeling naar Google Agenda. [MijnDiAd-import](MIJNDIAD-AGENDA-IMPORT.md) | Stuur nieuwe bevestigde afspraken van Virginie als generieke **Bezet**-blokken zonder cliëntgegevens naar één Google-agenda. Gebruik een vaste Google-ID per afspraak. Werk bij verplaatsing hetzelfde blok bij en verwijder het bij annulering. Vernieuw de toegang server-side en maak fouten zichtbaar en opnieuw uitvoerbaar. [Google Calendar API](https://developers.google.com/workspace/calendar/api/guides/create-events) |
| **Totaal** | **9–16 uur** | **€300** | | **Vaste pakketprijs volgens het voorstel**, inclusief bouwen, testen en samen nalopen. De uren zijn een richtlijn. |

## Uitvoeringsvolgorde

1. **Google–MijnDiAd eerst beproeven.** Zet na groen licht één synthetisch bezet blok in de beoogde Google-agenda. Controleer of MijnDiAd het toont en of het moment uit de online planner verdwijnt. Verplaats en verwijder het blok, controleer wanneer de oude tijd vrijkomt en kijk of het via de bestaande import terugkomt in MyGrowise. Blokkeren is een aparte MijnDiAd-instelling en de externe agenda wordt op bepaalde momenten vernieuwd. De proef bepaalt welk gedrag we kunnen afspreken. [MijnDiAd-kennisbank](https://mijndiad.nl/kennisbank/uw-prive-agenda-google-outlook-icloud-in-uw-mijndiad-agenda-tonen/)
2. **De drie mailfuncties samen bouwen.** Hergebruik het mailtransport en de statusregistratie voor dossiermail en de twee betaalacties. Test met een testmailbox op het antwoordadres, geldige en ongeldige bijlagen, twee gelijktijdige verzendpogingen en een mailstoring. Toon bij betaalmail de controle vóór de definitieve verzending. Bereid de informatiemail intussen voor en voer de eenmalige verzendronde pas uit na akkoord op tekst en lijst.
3. **Vervolgplannen aansluiten op de huidige agenda.** Loop de ingangen vanuit dossier en afspraak door op desktop en mobiel. Controleer een dossier met meerdere therapeuten, een MijnDiAd-blokkade en een tijdstip dat intussen door iemand anders is geboekt.
4. **De Google-koppeling bouwen na de proef.** Gebruik één koppeling voor Virginie en één doelagenda. Test aanmaken, verplaatsen en annuleren via de verschillende boekingsroutes en opnieuw proberen na een storing. Een Google-storing blijft zichtbaar terwijl de afspraak in MyGrowise bewaard blijft. De inschatting van 2–4 uur hangt af van toegang tot de gekozen agenda en de uitkomst van de MijnDiAd-proef.

Controles draaien lokaal. Uitrol verloopt via de bestaande Vercel-integratie op Free/Hobby, zonder GitHub Actions of betaalde scheduler.

## Nodig voor gezamenlijke acceptatie

- De tekst van de informatiemail en de gecontroleerde lijst van overgezette cliënten.
- Virginies vaste handtekening en het antwoordadres waarop zij reacties wil ontvangen.
- De betaaltekst, de begunstigde, het IBAN en de gewenste vorm van de mededeling. Virginie kiest of bevestigt het bedrag per afspraak.
- De gekozen Google-agenda en toegang om de blokkering, verplaatsing en vrijgave in MijnDiAd te beproeven.
