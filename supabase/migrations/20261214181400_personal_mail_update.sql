with inserted as (
  insert into public.platform_updates (
    slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label
  ) values (
    'persoonlijke-mails',
    'Wat lezen je cliënten in hun mail?',
    'De mails over afspraken, aankopen en berichten zijn persoonlijker. Je cliënt ziet meteen wat er afgesproken is en of er nog iets moet gebeuren.',
    $body$Bij een afspraak staat het soort gesprek alleen in de mail zelf. Op het vergrendelscherm is de onderwerpregel dus discreter. In de herinnering leest je cliënt op welke dag en om hoe laat jullie elkaar zien.

Heeft iemand voor een vragenlijst betaald? Dan leest die in de bevestiging dat je de vragenlijst nog klaarzet en dat de link later volgt.

Je hoeft zelf niets in te stellen. Wil je nakijken of een afspraakmail vertrokken is? Open ‘Mailopvolging’, kies ‘Verzonden’ en selecteer bij ‘Categorie’ de optie ‘Afspraken’. Kijk bij de naam van je cliënt op welke dag en om hoe laat de mail is verstuurd.$body$,
    'Vindt je cliënt de mail niet? Kijk ook bij ‘Gepland’ en ‘Mislukt’. ‘Verzonden’ zegt alleen dat de mailserver het bericht heeft aanvaard.',
    'released','Werkruimte','dashboard',true,'/admin/mail','Open mailopvolging'
  ) on conflict (slug) do nothing returning id,status,revision
)
insert into public.platform_update_events (update_id,position,title,body,status,revision)
select id,tip.position,tip.title,tip.body,status,revision from inserted cross join (values
  (1,'Wanneer komt de link voor een online gesprek?',
   'In de afspraakmail leest je cliënt dat de link naar Google Meet vijf minuten voor het gesprek in een aparte mail komt. Je stuurt die link zelf zoals je gewend bent.'),
  (2,'Is de link naar een aankoop verlopen?',
   'De persoonlijke link werkt één keer en is 30 minuten geldig. Je klant kan via ‘Mijn aankopen’ een nieuwe link aanvragen, ook zonder account.')
) as tip(position,title,body);
