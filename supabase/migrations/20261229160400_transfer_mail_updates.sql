-- Renew the existing guides in place so earlier feedback and tips remain available.
with added as (
 insert into public.platform_updates(slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label)
 values ('informatiemail-overgezette-clienten',
 'Kijk je informatiemail en de ontvangers na',
 'Je tekst voor cliënten die je van I-Transform naar MyGrowise hebt overgezet, staat klaar. Je kunt de tekst aanpassen en zelf kiezen voor wie de mail bedoeld is.',
 $copy$Open ‘Mailopvolging’ en kies ‘Informatiemail’. Onder ‘Je mail’ kun je het onderwerp en de tekst aanpassen. Je cliënten lezen waar ze hun afspraken vinden en hoe ze een account aanmaken.

Zoek bij ‘Ontvangers’ op naam of e-mailadres. Vink alleen de cliënten aan die je hebt overgezet. Je kiest een gedeeld adres maar één keer. Met ‘Alleen mijn selectie’ kijk je na wie je hebt gekozen. Wil je later verdergaan? Kies ‘Concept opslaan’.

Kies ‘Voorbeeld bekijken’ om de volledige mail en je selectie te zien. Kijk ook na of deze mensen de uitleg al hebben gekregen. Klopt alles? Vink de bevestiging aan en kies ‘Akkoord bewaren’. Je ziet dan ‘Nagekeken’. Kevin kan de verzending daarna apart verzorgen.$copy$,
 'Je verstuurt hier niets. Ook ‘Verwerk wachtende mail’ verstuurt dit concept niet.',
 'released','Agenda & cliënten','dashboard',true,'/admin/mail/informatiemail','Open je informatiemail')
 on conflict (slug) do nothing returning id,revision,status
)
insert into public.platform_update_events(update_id,position,title,body,status,revision)
 select id,1,'Waarom staat er nog niemand aangevinkt?',
 'Uit een actief dossier kun je niet afleiden of je die cliënt hebt overgezet. Daarom kies je de ontvangers zelf. Ontbreekt een adres? Vul het eerst in bij ‘Cliëntendossiers’ en open daarna je concept opnieuw.',status,revision from added;

with changes(slug,title,tip) as (
 values
 ('mail-verzonden-terugvinden','Hoe volg je de mails op die je zelf verstuurt?',
 'Open ‘Mailopvolging’ en kies bij ‘Categorie’ voor ‘Dossier en betaling’. Klik op de naam om het dossier of de afspraak te openen. Onder ‘Meer’ vind je ‘Overgeslagen of onbevestigd’. Controleer bij twijfel eerst of de mail is aangekomen. Een afspraakmail naar een oud of ontbrekend dossieradres wordt tegengehouden.'),
 ('mailen-vanuit-je-dossier','Hoe controleer je of je mail vertrokken is?',
 'Valt je verbinding weg? Kies ‘Status controleren’. Je stuurt daarmee niets opnieuw. Heb je nog een mail openstaan wanneer je een verslag opslaat? Je krijgt een waarschuwing. Kies ‘Annuleren’ als je eerst je mail wilt afwerken.'),
 ('betalingsverzoek-bij-je-afspraak','Wat doe je bij twijfel over de verzending?',
 'Kies bij je afspraak ‘Verzendstatus controleren’. Je ziet de laatste status zonder opnieuw een mail te sturen. Is je sessie verlopen? Kies ‘Opnieuw aanmelden’. Zijn de gegevens veranderd? Kies ‘Afspraak opnieuw openen’ en controleer ze opnieuw.')
), renewed as (
 update public.platform_updates u set
   title=case when u.slug='mail-verzonden-terugvinden' then 'Zo kijk je na of een mail vertrokken is' else u.title end,
   summary=case when u.slug='mail-verzonden-terugvinden' then 'Je vindt ook mails uit een dossier en betalingsverzoeken terug in ‘Mailopvolging’. Je kunt er meteen het dossier of de afspraak openen.' else u.summary end,
   body=case when u.slug='mail-verzonden-terugvinden' then
   $copy$Open ‘Mailopvolging’ en kies ‘Verzonden’. Kies bij ‘Categorie’ voor ‘Dossier en betaling’ om je eigen mails te zien. Klik op de naam voor het dossier of de afspraak. Je ziet het tijdstip en de status. De mailtekst, het adres en je bijlagen worden hier niet bewaard.

Zoek je een bevestiging of herinnering? Kies ‘Afspraken’. Bij ‘Gepland’ zie je welke mails nog moeten vertrekken. Staat een mail bij ‘Mislukt’? Open ‘Details’ om te zien wat je kunt doen.

Bij een gewijzigd adres controleer je het dossier en de afspraak. Als een verzending onzeker is, kijk je eerst na of je cliënt de mail al heeft ontvangen. Zo voorkom je dat je twee keer hetzelfde stuurt.$copy$ else u.body end,
   next_step=case when u.slug='mail-verzonden-terugvinden' then 'Bij ‘Verzonden’ weet je dat de maildienst de mail heeft aanvaard. Je ziet hier niet of de ontvanger hem al heeft gelezen.' else u.next_step end,
   revision=u.revision+1,content_revision=u.revision+1,updated_at=now(),published=true,status='released',audience='dashboard'
 from changes c where u.slug=c.slug and not exists (
   select 1 from public.platform_update_events e where e.update_id=u.id and e.title=c.title and e.body=c.tip
 )
 returning u.id,u.revision,u.status,c.title,c.tip
)
insert into public.platform_update_events(update_id,position,title,body,status,revision)
 select r.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=r.id),0)+1,
 r.title,r.tip,r.status,r.revision from renewed r;
