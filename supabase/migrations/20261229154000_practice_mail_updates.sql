-- Keep earlier replies, reads and tips when renewing an existing topic.
with topics(slug,title,summary,body,next_step,category,action_path,action_label,tip_title,tip) as (
 values
 ('mailen-vanuit-je-dossier',
  'Je kunt je cliënt rechtstreeks uit het dossier mailen',
  'Je hoeft het e-mailadres niet meer over te nemen. Je kunt een bijlage toevoegen en je vaste handtekening staat al klaar.',
  $body$Open ‘Cliëntendossiers’ en kies een actief dossier. Klik onder de naam van je cliënt op het e-mailadres. In ‘Nieuwe mail’ zie je naar wie je mailt en waar het antwoord terechtkomt.

Vul ‘Onderwerp’ en ‘Bericht’ in. Wil je bijvoorbeeld een routebeschrijving meesturen? Kies ‘Bijlage toevoegen’. Je kunt tot drie bestanden meesturen als pdf, JPG of PNG, samen maximaal 3 MB.

Kies ‘Controleren’ en kijk de ontvanger, de tekst, je handtekening en de bijlagen na. Via ‘Aanpassen’ kun je nog iets wijzigen. Klopt alles? Kies ‘Mail versturen’. Onder het e-mailadres zie je de status en het tijdstip van je laatste verzending.$body$,
  'Gebruik mail voor praktische informatie. Deel geen verslagen of medische gegevens via mail.',
  'Agenda & cliënten','/admin/clienten','Open je cliëntendossiers',
  'Wil je nog iets nakijken voor je verstuurt?',
  'Sluit het mailvenster en blijf op dezelfde pagina. Klik opnieuw op het e-mailadres om verder te schrijven. Als je de pagina verlaat of vernieuwt, gaat je tekst verloren.'),
 ('betalingsverzoek-bij-je-afspraak',
  'Je kunt een betalingsverzoek sturen na een gesprek of bij afwezigheid',
  'Je kiest per afspraak of je een bedrag aanrekent. Je cliënt krijgt de gegevens voor een overschrijving zodra je het verzoek zelf verstuurt.',
  $body$Ga naar ‘Boekingen’ en kies bij de afspraak ‘Status beheren’.

Is het gesprek voorbij? Kies ‘Als uitgevoerd registreren’. Staat de afspraak al op ‘Afgerond’? Dan kun je meteen het betalingsverzoek voorbereiden.

Was je cliënt afwezig? Kies onder ‘Alleen registreren’ bij ‘Uitkomst’ voor ‘Niet verschenen’. Controleer ‘Facturatie bij afwezigheid’ en kies ‘Afwezigheid opslaan zonder e-mail’. Bij ‘Niet gefactureerd’ kun je geen betalingsverzoek sturen.

Kies ‘Betalingsverzoek voorbereiden’. Vul ‘Bedrag in euro’ en ‘Mededeling’ in. Is er een dossier gekoppeld? Dan gebruik je het actuele e-mailadres uit dat dossier. Controleer het adres, het bedrag, de begunstigde, het IBAN en de mededeling. Vink de bevestiging aan en kies ‘Betalingsverzoek versturen’. Bij de afspraak zie je daarna de verzendstatus.$body$,
  'Controleer of je de rekening van de webshop ook voor je gesprekken wilt gebruiken. Reken een gemiste afspraak alleen aan als je dat vooraf met je cliënt hebt afgesproken.',
  'Agenda & cliënten','/admin/boekingen','Open je boekingen',
  'Wat gebeurt er als je een afwezigheid opslaat?',
  'Je verstuurt daarmee nog geen betalingsverzoek. Dat doe je apart. Je maakt hiermee geen factuur aan. Of je cliënt betaald heeft, kijk je zelf na op je rekening.'),
 ('persoonlijke-mails',
  'Wat lezen je cliënten in hun afspraakmails?',
  'In de bevestiging en herinnering lezen je cliënten waar ze hun afspraken vinden, hoe ze annuleren en wat ze bij ziekte kunnen doen.',
  $body$Via ‘Bekijk mijn afspraken’ kan je cliënt inloggen met hetzelfde e-mailadres als bij de afspraak. Wie nog geen account heeft, kiest ‘Maak er één aan’ en bevestigt het e-mailadres. De afspraken staan onder ‘Mijn begeleiding’. Ziet je cliënt een afspraak nog niet? Kijk dan na of je het account al aan het dossier hebt gekoppeld.

Je cliënt leest dat je minstens 48 uur vooraf een mail verwacht bij annulering. Ook staat er wanneer je een afspraak kunt aanrekenen en hoe je cliënt bij ziekte een doktersbriefje kan gebruiken. Daarna volgt een vrijblijvende uitnodiging om het persoonlijkheidsprofiel voor volwassenen te bekijken.

Wil je nakijken of de mail vertrokken is? Open ‘Mailopvolging’, kies ‘Verzonden’ en selecteer bij ‘Categorie’ de optie ‘Afspraken’. Bij de naam van je cliënt zie je de dag en het uur van verzending.$body$,
  'Vind je de mail niet terug? Kijk ook bij ‘Gepland’ en ‘Mislukt’. Bij ‘Verzonden’ weet je dat de maildienst de mail heeft aanvaard.',
  'Werkruimte','/admin/mail','Open je mailopvolging',
  'Wat hoef je zelf niet meer uit te leggen?',
  'Je cliënt krijgt de uitleg over inloggen en annuleren in de bevestiging en de herinnering. De onderwerpregel vermeldt het soort gesprek niet. Bij een betaalde vragenlijst leest je cliënt nog steeds dat je de link later bezorgt.')
), changed as (
 insert into public.platform_updates as u(slug,title,summary,body,next_step,category,action_path,action_label,status,audience,published)
 select slug,title,summary,body,next_step,category,action_path,action_label,'released','dashboard',true from topics
 on conflict (slug) do update set
   title=excluded.title,summary=excluded.summary,body=excluded.body,next_step=excluded.next_step,
   category=excluded.category,action_path=excluded.action_path,action_label=excluded.action_label,
   status=excluded.status,audience=excluded.audience,published=excluded.published,
   revision=u.revision+1,content_revision=u.revision+1,updated_at=now()
 where (u.title,u.summary,u.body,u.next_step,u.category,u.action_path,u.action_label,u.status,u.audience,u.published)
   is distinct from (excluded.title,excluded.summary,excluded.body,excluded.next_step,excluded.category,excluded.action_path,excluded.action_label,excluded.status,excluded.audience,excluded.published)
 returning id,slug,revision,status
)
insert into public.platform_update_events(update_id,position,title,body,status,revision)
 select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
 t.tip_title,t.tip,c.status,c.revision from changed c join topics t using(slug);
