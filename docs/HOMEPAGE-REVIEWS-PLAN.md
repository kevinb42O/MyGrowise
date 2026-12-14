# Reviews op de homepage van MyGrowise

14 december 2026 · Reviewmigratie toegepast · Privacy- en publicatiecontrole uitgevoerd

## Uitvoering

De homepage bevat [de reviewsectie](../src/components/reviews/HomeReviews.tsx) op `/#ervaringen`. De [beheerwachtrij](../src/pages/admin/reviews.astro) staat onder **Aanbod & content → Reviews** en is alleen voor de superadmin. Het belletje toont het aantal open reviews naast de ongelezen berichten. Ze blijven ook onder **Op te volgen** staan als alle berichten gelezen zijn. Zie de [dashboardupdate](../supabase/migrations/20261214173000_homepage_reviews_update.sql). Laat een gepubliceerde review eerst offline halen om hem opnieuw te beoordelen. Afwijzen wist de inhoud, de score, de schermnaam en de hash onmiddellijk. Definitief verwijderen wist ook de resterende gegevens.

De [serverroute](../src/pages/api/reviews.ts) staat vijf inzendingen per uur per IP-adres toe. De persoonlijke verwijderlink bevat een willekeurige code achter het hekje. De database bewaart alleen de hash. Het openen van de link verwijdert niets totdat de schrijver op de [bevestigingspagina](../src/pages/reviews/intrekken.astro) de verwijdering bevestigt. Melden opent een e-mail met uitsluitend de reviewreferentie als onderwerp.

De [migratie](../supabase/migrations/20261214170000_homepage_reviews.sql) is apart toegepast en geregistreerd met [het migratiescript](../scripts/apply-homepage-reviews.mjs). De gekoppelde Supabase-API gaf daarna een lege lijst en geen gemiddelde terug. De functionele controles gebruikten fictieve gegevens in een lokale database.

- [Gerichte tests](../tests/home-reviews.test.mjs) voor validatie, rechten, wachtrij, intrekking, dubbele verzending en gemiddelden. De volledige lokale suite telde 337 geslaagde tests. TypeScript, de productiebuild en de controle van het Vercel-pakket slaagden.
- Lokaal in Chromium gecontroleerd op breedtes van 320 tot 1440 pixels, met toetsenbordbediening, een mislukte verzending, een laadfout, extra reviews laden, publiceren, offline halen, verwijderen, afwijzen en intrekken. Voorleessoftware is niet afzonderlijk getest.
- Bij de vrijgave zijn de publicatieregels en het formulier aangescherpt. Het gaat om gebruik van MyGrowise, contact en de praktische organisatie van begeleiding. Publiceer geen behandelverhalen, beoordelingen van individuele zorgverleners, gezondheidsinformatie, resultaatclaims, vergelijkingen tussen behandelaars of financiële voorwaarden van zorg. Zie [het actuele reviewbeleid](../src/pages/privacy.astro) en de officiële bronnen onderaan. Deze inhoudelijke controle is geen juridisch advies.
- Toestemming voor controle en publicatie staat los van dienstverlening. De schrijver kan ook voor publicatie intrekken. De bestaande dagelijkse taak verwijdert alle ongepubliceerde inzendingen en afwijsgegevens na 30 dagen in dezelfde status. Gepubliceerde reviews zijn uitgesloten. Zie [de opschoning](../src/lib/reviewRetention.ts) en de [AVG, artikelen 5, 6, 7, 9 en 13](https://eur-lex.europa.eu/eli/reg/2016/679/oj?locale=nl).

## Afspraken

**Afgesproken** — Bezoekers beoordelen MyGrowise als geheel, inclusief de praktische organisatie van begeleiding. Ze kiezen 0 tot 5 sterren en schrijven een korte tekst. Na handmatige controle verschijnen de sterren en de tekst samen op de homepage.

**Bevestigd** — Een vrij gekozen schermnaam volstaat. Geef een schuilnaam als eerste suggestie, met een voornaam of initiaal als alternatief. Vraag geen account of e-mailadres en vul ook bij ingelogde bezoekers geen profielnaam in. Een login maakt het mogelijk herhaalde inzendingen per account te beperken, maar bewijst geen ervaring met MyGrowise. De afweging is dat we zonder login geen unieke auteur kunnen garanderen. Vermeld daarom hoe de controle werkt.

## Wat de bezoeker ziet

Plaats **Ervaringen met MyGrowise** na de kennismakingsvideo en vóór de veelgestelde vragen in [HomeExperience.astro](../src/components/astro/HomeExperience.astro). Houd dit blok in de gewone paginastroom. Gebruik de bestaande donkergroene tekst, warme papierkleur en rozerode accenten uit [homeExperience.css](../src/styles/homeExperience.css).

- Links staan de titel, de gemiddelde score, het aantal gepubliceerde reviews en **Schrijf een review**. Rechts staan de drie recentste ervaringen onder elkaar met schermnaam, sterren, score in cijfers en tekst. **Lees meer ervaringen** toont de volgende drie. Op mobiel staat de uitnodiging boven de lijst.
- Zonder gepubliceerde reviews verschijnt **Hoe was het voor jou?** met een korte uitnodiging en de schrijfknop. Laat het gemiddelde weg. Een echte eerste review met 0 sterren levert wel een zichtbaar gemiddelde van 0,0 op.
- De schrijfknop opent het formulier ter plekke. De rest van de pagina blijft bereikbaar. Bij inklappen blijft de invoer in het geheugen van de geopende pagina.

### Een review schrijven

1. **Je beoordeling** biedt vijf sterren en een aparte knop voor **0 sterren**. Er is geen standaardkeuze. De geselecteerde sterren kleuren rozerood en de score wordt voorgelezen. Bij nul blijven de sterren leeg en krijgt de nulknop een duidelijke geselecteerde staat.
2. **Voornaam of schuilnaam** mag 1 tot 30 tekens bevatten.
3. **Je ervaring** bevat 1 tot 500 tekens na het verwijderen van witruimte aan de randen. Onder de tekst staan de teller en *Hou namen en medische details privé.*
4. Via **Bekijk je review** kan de schrijver de openbare weergave controleren. Het toestemmingsvakje begint leeg. Versie `2026-12-14-v3` luidt *Dit is mijn eigen ervaring. MyGrowise mag mijn naam, sterren en tekst na controle op de homepage delen.* Naast de uitleg over de verwijderlink staat een link naar het reviewbeleid.
5. Na **Verstuur je review** verschijnen de bedanking en een persoonlijke verwijderlink die de schrijver kan kopiëren en bewaren. Intrekken kan ook vóór publicatie. Voor een verloren link is er het bestaande [privacycontact](../src/pages/privacy.astro).

Eerdere inzendingen en nog geopende formulieren behouden versie `2026-12-14-v2` met de tekst *Dit is mijn eigen ervaring. Ik geef MyGrowise uitdrukkelijk toestemming om mijn schermnaam, sterren en tekst te controleren en na goedkeuring openbaar op de homepage te tonen.*

Houd de bediening eenvoudig met zes echte radioknoppen, zichtbare toetsenbordfocus, aanraakvlakken van minimaal 44 × 44 pixels en begrijpelijke voorleeslabels. Respecteer verminderde beweging. Toon fouten bij het betreffende veld en bewaar de invoer bij een mislukte verzending. Voorkom dubbel inzenden.

## Wat de beheerder doet

Voeg **Reviews** toe aan het bestaande beheer. Begin met toegang voor de superadmin. Elke inzending start in **Te bekijken**. Toon het openbare voorbeeld en de acties **Publiceren** en **Afwijzen**. Een beheerder kan een gepubliceerde review weer offline halen of verwijderen.

| Voorbeeld | Beslissing |
| --- | --- |
| Een bezoeker geeft 0 sterren en beschrijft dat het contact stroef liep. | Publiceren als de tekst aan de regels voldoet. |
| Iemand geeft 5 sterren en noemt een diagnose, een behandelaar of herkenbare details van een sessie. | Tegenhouden wegens privacy. |
| Een inzending bevat spam, beledigingen, een aantoonbaar duplicaat of een misleidende behandelbelofte. | Afwijzen met een vaste reden. |

Pas de woorden en score van de schrijver nooit zelf aan. Gebruik dezelfde criteria voor alle scores. Vermijd individuele zorgverlenersscores, koppelingen met dossiers en publieke reacties die een behandelrelatie bevestigen.

Zet **Hoe controleren we reviews?** en **Review melden** bij de ervaringen. Leg uit dat iedereen zelf een ervaring kan insturen, dat identiteit en gebruik niet worden geverifieerd en dat een beheerder op de bovenstaande criteria controleert. Het gemiddelde is de som van alle gepubliceerde scores inclusief nul, gedeeld door het aantal gepubliceerde reviews, afgerond op één decimaal. Ook oudere reviews tellen mee. Bij intrekking meteen de lijst, het aantal en het gemiddelde bijwerken.

## Bouwvolgorde

1. **Gegevens en beheer.** Voorzie een aparte Supabase-tabel met afgeschermde toegang, een gehele score van 0 t/m 5, schermnaam, tekst, status, tijdstippen, toestemmingsversie en een hash voor intrekking. Bouw de beheerwachtrij en controleer de rechten op de server. Publieke lezers zien alleen de gepubliceerde velden. Houd reviewtekst uit logs, analytics en e-mail.
2. **Formulier en publicatie.** Voeg een Astro-component en een serverroute toe. Hergebruik de herkomstcontrole, het verborgen antispamveld, de inzendlimiet met een eigen sleutel en de unieke inzendcode uit het patroon van [het contactformulier](../src/pages/api/contact.ts). Valideer ook op de server. Behandel een ontbrekende score anders dan nul. Toon tekst als gewone tekst. Houd de homepage bruikbaar als reviews tijdelijk niet laden.
3. **Privacy en beheerregels.** Werk de privacyverklaring en het reviewbeleid bij. Toets de tekst over toestemming, de bewaartermijnen en de publicatievoorwaarden voor begeleiding bij wijzigingen opnieuw. Zorg dat een verwijderlink pas na een bewuste bevestiging werkt. Verwijder afgewezen inhoud zodra die niet meer nodig is.
4. **Lokaal testen.** Test mobiel, desktop, toetsenbord, voorlezen, dubbele verzending en intrekking. Controleer dat een wachtende of afgewezen review nergens publiek verschijnt. Publiceer lokaal een 0 en een 5 en verwacht 2,5 uit twee reviews. Trek de 5 in en verwacht 0,0 uit één review. Controleer ook een lege lijst en een tijdelijke laadfout. Voer de projecttests, typecontrole en build lokaal uit. De bestaande Vercel Hobby-opzet volstaat zonder extra scheduler of GitHub Actions.

## Waarom extra aandacht voor begeleiding

Een schuilnaam kan herkenning via de tekst niet uitsluiten. Houd de uitnodiging gericht op de ervaring met MyGrowise, bijvoorbeeld de duidelijkheid van de uitleg of hoe welkom iemand zich voelde. Vermijd het uitlichten van succesverhalen als bewijs van behandeleffecten. De [FOD Volksgezondheid](https://www.health.belgium.be/nl/professionals/gezondheidsprofessionals/menselijke-gezondheid/gezondheidszorgberoepen/publiciteit-professionele-informatie-gezondheidszorg) beschrijft de voorwaarden voor professionele informatie en de [Psychologencommissie](https://www.compsy.be/nl_BE/la-publicite-par-les-psychologues) licht de beroepsregels toe. De [FOD Economie](https://economie.fgov.be/nl/themas/ondernemingen/guidance/handelspraktijken/guidelines-voor-betrouwbare) geeft richtlijnen voor evenwichtige moderatie en een transparant reviewbeleid.
