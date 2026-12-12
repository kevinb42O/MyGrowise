# Beeldlagen voor de omslag van Fien

Gemaakt op 18 november 2026 met de ingebouwde `image_gen`-tool. Bron: `public/images/books/jij-fien-omslag.webp`. De oorspronkelijke omslag is behouden. De bestaande boeklezer is voor deze opdracht niet aangepast.

## Bestanden

De geselecteerde lagen staan in `public/images/books/animation/cover-v1/`. Elke hoofdlaag heeft een PNG-master en een WebP-afgeleide. `layers.json` versie 2 bevat de afmetingen, transparante begrenzing, tekenvolgorde, plaatsing, transformaties en de gekalibreerde spoorlijn. De plaatsing gebruikt een scène van 1492 × 1054 pixels. Bij het samenstellen moeten ook de `sceneTransform`-matrices worden toegepast: de oorspronkelijke rechthoekige plaatsingsvelden alleen zijn onvoldoende.

| Laag | Bestand zonder extensie | Gebruik |
| --- | --- | --- |
| Landschap en rails | `background-clean` | Doorlopende achtergrond achter de verwijderde trein en titel |
| Voorste platform | `car-01-nose` | Afzonderlijk voertuig, zonder pot |
| Leeg middenkarretje | `car-02-empty` | Afzonderlijk open voertuig |
| Fiens lege karretje | `car-03-fien-empty` | Zitplaats achter Fien |
| Voorwand van Fiens karretje | `car-03-front-overlay` | Voor Fien tekenen, zodat zij in de zitplaats zit |
| Gesloten achterste voertuig | `car-04-tail-clean` | Afzonderlijke capsule met beide antennes |
| Fiens romp | `fien-torso-seated` | Zittend lichaam, benen en rustende arm |
| Hoofd en haar | `fien-head-hair` | Subtiele hoofdbeweging |
| Bovenarm | `fien-wave-upper-arm` | Mouw met manchet; overlap bij de schouder |
| Onderarm en hand | `fien-wave-forearm-hand` | Zwaai bij de elleboog |
| Glazen pot | `prop-jar-v2` | Los voorwerp op het voorste platform |
| Titel | `title-splashes` | Titel en bovenste verfspatten, onafhankelijk van de trein |
| Voorgronddecoratie | `foreground-magic-streaks` | Gouden strepen en onderste verfspatten |

Daarnaast blijven `fien-complete.png` en `fien-body.png` beschikbaar als referentie en eenvoudiger alternatief. In die laatste zit hoofd/haar nog aan de romp.

## Visueel nakijken

- `output/fien-cover-layers/preview.html`: opent lokaal, zonder build. Lagen aan/uit, origineel vergelijken, korte proefzwaai, korte rijproef en schuifregelaar voor de volledige gevalideerde beweging. Een schakelaar toont de spoorlijn en alle acht wielcontactpunten. Geen definitieve lange achtbaanrit.
- `output/fien-cover-layers/composition-study.png`: statische compositie van de geselecteerde lagen.
- `output/fien-cover-layers/layers-contact-sheet.png`: alle dertien lagen op een lichte achtergrond.
- `docs/ebook-cover-layer-prompts.json`: gebruikte prompts en toolkeuze.
- `scripts/prepare-fien-cover-layers.mjs`: lokale controle, WebP-encoding, manifest en proefbestanden. Opnieuw uitvoeren met `node scripts/prepare-fien-cover-layers.mjs`.
- `scripts/lib/fien-cover-rail-rig.mjs`: spoorlijn, wielcontactpunten en plaatsingsberekening. Dezelfde berekening wordt in de zelfstandige HTML opgenomen.
- `tests/ebook-cover-rail-rig.test.mjs`: controle van alle wielcontacten over 701 standen, vaste schaal zonder vervorming, vaste bevestiging van de pot en begrenzing van de rit.
- `tests/ebook-cover-rail-browser.mjs`: echte Chrome-controle van de uiteindelijke SVG-wielposities over 141 standen, de schuifregelaar en de afspeelknop. Vereist dat de projectmap lokaal wordt aangeboden op poort 4179, of stel `FIEN_LAYER_PREVIEW_URL` in.
- `output/fien-cover-layers/qa/`: browserbeelden bij -35, 0 en +35 pixels met contactmarkeringen en het resultaat van de browsercontrole.

## Wat deze set ondersteunt

De vier voertuigen worden elk geplaatst vanuit twee contactpunten onder de zichtbare wielen. Die punten volgen de ingetekende bovenkant van de dichtstbijzijnde rail. De tweede wielpositie wordt op de rail gezocht met behoud van de vaste wielbasis: het karretje draait als een geheel, zonder spiegelen of uitrekken. Daarmee zijn ook de oriëntatie van de twee eindvoertuigen en de middenkarretjes gecorrigeerd. Dit geldt voor het gehele ondersteunde traject van -35 tot +35 pixels langs de rail, niet alleen voor de beginstand.

Fien en de voorwand volgen samen de transformatie van haar voertuig. Zij kan afzonderlijk zwaaien met de onderarm en haar hoofd licht kantelen. De onderkant van de pot is vastgemaakt aan een punt op het geschilderde platform. De pot en zijn contactschaduw volgen de platformtransformatie, zodat hij tijdens het rijden niet los over het beeld schuift. Titel en decoratie blijven onafhankelijk. De rails zijn onderdeel van de vaste achtergrond; de wielen zitten in de voertuigen.

De armlagen zijn opnieuw getekend en waren aanvankelijk te lang. Het manifest bevat rusttransformaties die de lengte corrigeren zonder de PNG-masters te wijzigen. Deze transformaties horen bij het gebruik van de losse armlagen. De proefzwaai laat de onderarm beperkt om de elleboog draaien; grotere bewegingen moeten opnieuw op naden worden gecontroleerd.

## Grenzen en vervolg

Dit zijn AI-gereconstrueerde lagen uit een platte illustratie. Verborgen delen moesten worden ingevuld. Het landschap, de titelindeling en Fien wijken daardoor in details af van het origineel. De set is geen pixelidentieke export van de originele illustratie en vereist visuele beoordeling van de gelijkenis vóór vervanging in de boeklezer.

Er is één perspectief per voertuig. Voor een korte rit binnen deze compositie is de set een bruikbare basis. Een lange rit waarbij de trein volledig draait, een lus aflegt of ver de achtergrond in rijdt vraagt aanvullende aanzichten of een andere animatietechniek. Dit pakket beweert die extra aanzichten niet te bevatten.

De omslag bevat geen lucht met wolken. Wolkenlagen voor andere pagina's moeten vanuit die specifieke pagina's worden voorbereid, inclusief hun eigen herstelde lucht. Er zijn voor deze opdracht geen willekeurige wolken aan de omslag toegevoegd.

De definitieve lengte en timing van de beweging, laadstrategie, bediening, stilzetten bij pagina-wissel en integratie met kleuren/schrijven moeten nog in de boeklezer worden gebouwd. De lokale proef bevat nu wel een korte rijanimatie met gecontroleerde wielcontacten. De proef respecteert `prefers-reduced-motion`. Er zijn geen GitHub Actions, deploymentstappen, abonnementen of schedulers toegevoegd.
