with inserted as (
  insert into public.platform_updates (
    slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label
  ) values (
    'klantaccounts-en-dossiers',
    'Zo zie je wie een klantaccount heeft',
    'In ‘Klanten’ vind je ook mensen die nog niets gekocht hebben. Je ziet of ze hun e-mailadres bevestigd hebben, wanneer ze zich voor het laatst aanmeldden en of je hun cliëntendossier kunt openen.',
    $body$Ga naar ‘Verkoop’ en kies ‘Klanten’. Vul bij ‘Naam of e-mailadres’ de naam of een deel van het e-mailadres in en klik op ‘Zoeken’.

Onder ‘Account sinds’ zie je wanneer je klant een account maakte en of het e-mailadres bevestigd is. Bij ‘Laatste aanmelding’ zie je de datum en het uur of ‘Nog niet aangemeld’.

Kies ‘Bekijken’ voor de klantenfiche met de bestellingen. Via ‘Open dossier’ ga je rechtstreeks naar het gekoppelde cliëntendossier. Zie je ‘Geen dossier’? Dan is er geen dossier aan dit account gekoppeld.$body$,
    'Kies ‘Nieuw deze week’ en daarna bij ‘Aankopen’ de optie ‘Zonder aankopen’. Klik op ‘Zoeken’ om te zien wie zich sinds maandag registreerde en nog niets kocht. Met ‘Wissen’ krijg je weer alle accounts te zien.',
    'released','Aanbod & aankopen','dashboard',true,'/admin/klanten','Ga naar je klanten'
  ) on conflict (slug) do nothing returning id,status,revision
)
insert into public.platform_update_events (update_id,position,title,body,status,revision)
select id,step.position,step.title,step.body,status,revision from inserted cross join (values
  (1,'Wil je de nieuwe accounts van deze maand zien?',
   'Kies ‘Nieuw deze maand’. De cijfers bovenaan tellen alle accounts, ook als je de lijst verder filtert. Bij ‘E-mailadres’ kun je bijvoorbeeld ‘Niet bevestigd’ kiezen. Klik daarna op ‘Zoeken’.'),
  (2,'Wil je enkel klanten met een dossier zien?',
   'Kies bij ‘Cliëntendossier’ de optie ‘Met dossier’ en klik op ‘Zoeken’. Ook gearchiveerde dossiers staan in de lijst. Je herkent ze aan de link ‘Gearchiveerd’.'),
  (3,'Vind je een aankoop niet terug?',
   'Bij ‘Met aankopen’ tellen alleen bestellingen met de status ‘Betaald’ of ‘Geleverd’ mee. Bestelde je klant als gast zonder account? Kijk dan onder ‘Verkoop’ bij ‘Bestellingen’.')
) as step(position,title,body);
