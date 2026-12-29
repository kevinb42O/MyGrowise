# Praktijkmailbox

De eigenaar opent /admin/mailbox. De server controleert voor elke aanvraag de actuele rol super_admin. De uitgaande en inkomende verbinding gebruiken hetzelfde bestaande Webnode-account info@mygrowise.be via SUPPORT_SMTP_USER, SUPPORT_SMTP_PASSWORD en SUPPORT_FROM_EMAIL. SUPPORT_SMTP_VERIFIED moet op true staan. IMAP gebruikt TLS op poort 993, SMTP verplicht STARTTLS op 587.

## Gebruik en grenzen

- Het belletje telt ongelezen mails. Het dashboard vraagt de stand op bij openen, bij terugkeer en elke 90 seconden zolang het tabblad zichtbaar is. De mailbox zelf ververst buiten het schrijven van een mail. Dit gebruikt geen extra geplande taken.
- Een vlag dient voor opvolging binnen de gekozen map. Lezen en verplaatsen wijzigen de map bij Webnode. Archief wordt zo nodig aangemaakt bij de eerste verplaatsing. De prullenbak wordt hier nooit geleegd.
- Bij een bekend adres komen de links naar de actieve dossiers in beeld. Een gedeeld adres kan meerdere dossiers tonen. De mapgeschiedenis zoekt in Postvak IN, Verzonden en Archief op het huidige adres. Een match zegt niets over de identiteit van een afzender. De afspraakgegevens komen van de eerstvolgende bevestigde afspraak. De eigenaar vult zelf het bedrag in en controleert de begunstigde en het rekeningnummer van de bestaande betaalinstellingen.
- De lezer toont tekst zonder externe afbeeldingen. Berichten boven 20 MB en uitzonderlijk lange inhoud kunnen in Webnode worden geopend. De editor ondersteunt één geadresseerde en maximaal drie pdf-, JPG- of PNG-bestanden van samen 3 MB. Bewaar een concept met ‘Concept bewaren’. Bij doorsturen kies je zelf of je de oorspronkelijke bijlagen opnieuw toevoegt.
- Bij een onzekere uitkomst eerst de map Verzonden nakijken en de ontvangst navragen. Een mislukte opslag van een kopie na aanvaarding door de mailserver is geen reden voor een nieuwe verzending. De verzendstatus van bestaande dossier- en betaalmails blijft staan onder Mailopvolging. Nieuwe handmatige dossier- en betaalmails krijgen ook een kopie in Verzonden als de opslag bij Webnode lukt. Oudere verzendbewijzen en automatische verzendtaken worden niet naar de mailbox gekopieerd.

## Opslag en controle

Berichten, concepten, markeringen en bijlagen blijven bij Webnode. De twee nieuwe tabellen bewaren eigen sjablonen per eigenaar en opdrachten zonder ontvangers of berichtinhoud. Opdracht-ID en vorig concept voorkomen dubbele uitvoering. De server verwerkt alleen expliciete acties vanaf de eigen site. Rechtstreekse tabeltoegang voor bezoekers en ingelogde gebruikers staat uit. Gebruik gewone e-mail alleen voor praktische communicatie.

Voer lokaal npm test, npm run check, npm run check:artifact en npm audit uit. De browserproeven gebruiken een afzonderlijk project met synthetische gegevens, een lokale IMAP-server en opvang van uitgaande mail. Stel PLAYWRIGHT_MODULE in op de geïnstalleerde Playwright-module en desgewenst CHROME_EXECUTABLE op het Chrome-programma.

```sh
node --experimental-strip-types tests/mailbox-browser.mjs
node tests/mailbox-composer-browser.mjs
BROWSER=webkit node tests/mailbox-composer-browser.mjs
```

De normale ontwikkelserver mag de productiemailbox niet openen. Test verzending naar echte adressen uitsluitend na uitdrukkelijke toestemming.
