-- Keep the earlier overview instructions accurate without changing their read receipts.
update public.platform_updates
set body=replace(body,'Zie je ‘Geen dossier’? Dan is er geen dossier aan dit account gekoppeld.',
  'Zie je ‘Dossier koppelen’? Dan kun je een dossier zoeken of een nieuw dossier aanmaken.')
where slug='klantaccounts-en-dossiers' and body like '%Zie je ‘Geen dossier’?%';

with inserted as (
  insert into public.platform_updates (
    slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label
  ) values (
    'klantaccount-en-dossier-koppelen',
    'Zo koppel je een klantaccount aan een cliëntendossier',
    'Je kunt nu bij de klant of in het cliëntendossier beginnen. Je ziet meteen mogelijke overeenkomsten en kiest zelf of je een dossier wilt koppelen of aanmaken.',
    $body$Ga naar ‘Verkoop’ en kies ‘Klanten’. Klik naast je klant op ‘Dossier koppelen’. Via ‘Bekijken’ vind je dezelfde mogelijkheden bovenaan de klantenfiche onder ‘Cliëntendossier’.

Kies ‘Bestaand dossier koppelen’ op de fiche. Controleer de voorgestelde dossiers of zoek op naam of e-mailadres. Klik bij de juiste persoon op ‘Kiezen’. Vergelijk de gegevens, vink de controle aan en klik op ‘Koppeling bevestigen’.

Begin je in een dossier? Ga naar ‘Begeleiding’ en open ‘Cliëntendossiers’. Open het dossier, kies ‘Cliëntgegevens’ en klik op ‘Klantaccount koppelen’. Zoek het account en controleer de gegevens op dezelfde manier. Na het koppelen ga je met ‘Klantenfiche openen’ terug naar de klant.$body$,
    'Controleer altijd of het dezelfde persoon is. Via het account kan je cliënt ook eerdere afspraken zien. Je interne verslagen blijven privé.',
    'released','Agenda & cliënten','dashboard',true,'/admin/klanten','Ga naar je klanten'
  ) on conflict (slug) do nothing returning id,status,revision
)
insert into public.platform_update_events (update_id,position,title,body,status,revision)
select id,tip.position,tip.title,tip.body,status,revision from inserted cross join (values
  (1,'Heeft je klant nog geen dossier?',
   'Kies ‘Nieuw dossier aanmaken’. De naam en het e-mailadres staan al klaar. Je kunt bij ‘Toewijzen aan’ een behandelaar kiezen. Controleer de gegevens, vink de bevestiging aan en klik op ‘Aanmaken en koppelen’. Je hoeft geen dossier te maken voor iemand die alleen een profiel koopt.'),
  (2,'Zie je een andere naam of een ander e-mailadres?',
   'Controleer de identiteit bij de cliënt en typ het e-mailadres van het klantaccount ter controle. De klant moet dit adres eerst bevestigd hebben. Het adres in het dossier blijft behouden. Twijfel je? Kies ‘Sluiten’.'),
  (3,'Vind je een gearchiveerd dossier?',
   'Kies ‘Gearchiveerd dossier bekijken’ op de klantenfiche. Herstel het dossier eerst als je het wilt koppelen. Bestaat er al een dossier met hetzelfde e-mailadres, dan kun je geen tweede aanmaken.')
) as tip(position,title,body);
