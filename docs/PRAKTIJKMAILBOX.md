# Praktijkmailbox

De eigenaar opent /admin/mailbox. De server controleert voor elke aanvraag de actuele rol super_admin. De uitgaande en inkomende verbinding gebruiken hetzelfde bestaande Webnode-account info@mygrowise.be via SUPPORT_SMTP_USER, SUPPORT_SMTP_PASSWORD en SUPPORT_FROM_EMAIL. SUPPORT_SMTP_VERIFIED moet op true staan. IMAP gebruikt TLS op poort 993, SMTP verplicht STARTTLS op 587.

## Gebruik en grenzen

- Het belletje telt ongelezen mails. Het dashboard vraagt de stand op bij openen, bij terugkeer en elke 90 seconden zolang het tabblad zichtbaar is. De mailbox zelf ververst buiten het schrijven van een mail. Dit gebruikt geen extra geplande taken.
- De filter ‘Opvolgen’ bundelt vlaggen uit Postvak IN, Verzonden en Archief. Vanuit de andere mappen blijft hij beperkt tot de gekozen map. Kies ‘Opvolgdatum’ om een dag vanaf vandaag vast te leggen in de Brusselse tijdzone. De vroegste datum komt bovenaan, daarna volgen de vlaggen zonder datum. Het vlaggetje uitzetten in de mailbox wist de datum. Er wordt geen herinneringsmail gestuurd. Lezen en verplaatsen wijzigen de map bij Webnode. Archief wordt zo nodig aangemaakt bij de eerste verplaatsing. De prullenbak wordt hier nooit geleegd.
- ‘Gesprek bekijken’ zoekt in Postvak IN, Verzonden en Archief naar één-op-éénberichten met hetzelfde contact en een gedeelde verwijzing in Message-ID, In-Reply-To of References. Alleen de kopgegevens van maximaal 60 recente mails per map voor dat adres worden nagekeken. Je ziet maximaal 25 andere mails en krijgt uitleg als de lijst begrensd is. Pas bij openen wordt een mail als gelezen gemarkeerd.
- Bij een bekend adres komen de links naar de actieve dossiers in beeld. Een gedeeld adres kan meerdere dossiers tonen. De mapgeschiedenis zoekt in Postvak IN, Verzonden en Archief op het huidige adres. Een match zegt niets over de identiteit van een afzender. De afspraakgegevens komen van de eerstvolgende bevestigde afspraak. De eigenaar vult zelf het bedrag in en controleert de begunstigde en het rekeningnummer van de bestaande betaalinstellingen.
- De lezer toont tekst zonder externe afbeeldingen. Berichten boven 20 MB en uitzonderlijk lange inhoud kunnen in Webnode worden geopend. De editor ondersteunt één geadresseerde en maximaal drie pdf-, JPG- of PNG-bestanden van samen 3 MB. Geldige wijzigingen worden na 2,5 seconden pauze automatisch als concept bewaard, ook bij het sluiten via de editor. Met ‘Concept bewaren’ kan dat ook meteen. Wacht voor je het tabblad sluit op ‘Concept automatisch bewaard’. Er is geen lokale opslag van tekst of bijlagen. Bij doorsturen kies je zelf of je de oorspronkelijke bijlagen opnieuw toevoegt.
- De initialen bij een bericht komen uit de naam of het adres op de mail. Controleer altijd de afzender en de ontvanger. In een antwoord open je ‘Sjablonen’ of ‘Volgende afspraak’ wanneer je ze nodig hebt. Bij ‘Controleren’ staan het adres en eventuele bijlagen boven de tekst. Persoonlijke mails krijgen bij verzending een leesbreedte van maximaal 600 px en eigen alinea-, lijst- en linkopmaak. De tekstversie blijft beschikbaar en de uiteindelijke weergave hangt af van het mailprogramma.
- Bij een onzekere uitkomst eerst de map Verzonden nakijken en de ontvangst navragen. Een mislukte opslag van een kopie na aanvaarding door de mailserver is geen reden voor een nieuwe verzending. De verzendstatus van bestaande dossier- en betaalmails blijft staan onder Mailopvolging. Nieuwe handmatige dossier- en betaalmails krijgen ook een kopie in Verzonden als de opslag bij Webnode lukt. Oudere verzendbewijzen en automatische verzendtaken worden niet naar de mailbox gekopieerd.

## Automatische mails

De map ‘Automatische mails’ staat naast ‘Verzonden’ en in de mapkeuze op je gsm. Je kunt rechtstreeks naar /admin/mailbox?map=automatisch. Vanuit ‘Mailgeschiedenis’ toont deze map de automatische mails voor het volledige huidige adres van de cliënt. Een adres kan bij meerdere cliënten horen. Met het kruisje verlaat je die selectie. Zoeken op een deel van een naam of adres en filteren op categorie en status kan ook. Zoektekst en adressen gaan alleen via de aanvraag naar de server en verschijnen niet in de adresbalk van de browser.

De lijst leest dezelfde verzendgegevens als ‘Mailopvolging’ voor afspraken, bestellingen, support, contactvragen en aankooplinks. De informatiemail, handmatige mails, accountmails en meldingen over dashboardupdates vallen erbuiten. De lijst toont de laatst aangemaakte mails eerst. Kies ‘Verzonden’ om op verzendtijd te sorteren of ‘Gepland’ voor de eerstvolgende poging. ‘Verzonden’ bevestigt dat de mailserver de mail heeft aanvaard. Ontvangst en lezen blijven onbekend. Bij oudere taken kan alleen het huidige adres bekend zijn. Overgeslagen of onbevestigde taken tellen niet mee bij ‘Verzonden’.

‘Voorbeeld bekijken’ maakt op aanvraag een tekstvoorbeeld van een verzonden of geplande afspraakmail met de bewaarde afspraakgegevens en het huidige sjabloon. De oorspronkelijke tekst kan afwijken. Het voorbeeld laat webadressen weg. Het bekijken van een voorbeeld maakt geen toegangstokens aan en start geen verzendpoging. ‘Open Mailopvolging’ toont de bijbehorende categorie en status, waar de bestaande controles voor opnieuw verzenden gelden.

‘Verzendkopie bekijken’ toont het onderwerp, de platte tekst en eventueel de tekstbijlage met voorwaarden van nieuwe automatische mails. De vier verzendprocessen bewaren die na aanvaarding door de mailserver en bevestigde statusopslag. Gegenereerde persoonlijke links en herkenbare toegangscodes worden voor opslag verwijderd. Vrije tekst kan nog gevoelige gegevens bevatten. Als het bewaren niet lukt, blijft de verzendstatus geldig. Oude mails worden niet achteraf gereconstrueerd.

## Opslag en controle

Handmatige berichten, concepten, vlaggen en bijlagen blijven bij Webnode. Voor ‘Opvolgdatum’ bewaart mailbox_followups alleen de eigenaar, een hash van stabiele berichtgegevens en de gekozen datum. mailbox_sent_copies bewaart automatische verzendkopieën tot de bijbehorende taak verdwijnt of de kopie 365 dagen oud is. De bestaande dagelijkse taak verwijdert verlopen kopieën en de leesroute past die leeftijdsgrens direct toe. Eigen sjablonen en de opdrachten voor handmatige mails staan apart. Die opdrachten bevatten geen ontvangers of berichtinhoud. Opdracht-ID en vorig concept voorkomen dubbele uitvoering. De server verwerkt alleen expliciete acties vanaf de eigen site. Rechtstreekse tabeltoegang voor bezoekers en ingelogde gebruikers staat uit. Gebruik gewone e-mail alleen voor praktische communicatie.

Voer lokaal npm test, npm run check, npm run check:artifact en npm audit uit. De browserproeven gebruiken een afzonderlijk project met synthetische gegevens, een lokale IMAP-server en opvang van uitgaande mail. Stel PLAYWRIGHT_MODULE in op de geïnstalleerde Playwright-module en desgewenst CHROME_EXECUTABLE op het Chrome-programma.

```sh
node --experimental-strip-types tests/mailbox-browser.mjs
BROWSER=webkit node --experimental-strip-types tests/mailbox-browser.mjs
node tests/platform-updates-isolated-db.mjs
node tests/mailbox-composer-browser.mjs
BROWSER=webkit node tests/mailbox-composer-browser.mjs
```

De normale ontwikkelserver mag de productiemailbox niet openen. Test verzending naar echte adressen uitsluitend na uitdrukkelijke toestemming.
