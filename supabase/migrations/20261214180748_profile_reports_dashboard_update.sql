with inserted as (
  insert into public.platform_updates (
    slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label
  ) values (
    'eindrapport-bij-een-profiel',
    'Zo deel je een volledig profiel met je klant',
    'Je kunt nu één eindrapport bij het gekochte profiel zetten. Je klant vindt het onder ‘Mijn profielen’ en krijgt een e-mail met een beveiligde link. De rapporten bij de afzonderlijke vragenlijsten blijven staan.',
    $body$Ga naar ‘Verkoop’ en kies ‘Klanten’. Zoek je klant op naam en klik op ‘Bekijken’. Bovenaan de klantenfiche vind je ‘Gekochte profielen’.

Kies het juiste profiel, bijvoorbeeld ‘Stress- en emotieprofiel’. Klik op ‘Eindrapport uploaden’ en kies de volledige pdf van maximaal 15 MB. Controleer de bestelreferentie, het bestand en het e-mailadres naast het vinkje.

Klopt alles? Vink de bevestiging aan en klik op ‘Beschikbaar maken’. Zodra je ‘Gepubliceerd’ ziet, kan je klant onder ‘Mijn profielen’ op ‘Mijn persoonlijk rapport downloaden’ klikken.$body$,
    'Kijk bij ‘Mailopvolging’ of de melding is verzonden als je klant de e-mail niet vindt.',
    'released','Aanbod & aankopen','dashboard',true,'/admin/klanten','Ga naar je klanten'
  ) on conflict (slug) do nothing returning id,status,revision
)
insert into public.platform_update_events (update_id,position,title,body,status,revision)
select id,step.position,step.title,step.body,status,revision from inserted cross join (values
  (1,'Heeft je klant als gast besteld?',
   'Ga naar ‘Verkoop’ en kies ‘Bestellingen’. Klik op de productnaam in de juiste bestelling. Je kunt daar hetzelfde eindrapport uploaden. Via de link in de e-mail vindt je klant het onder ‘Mijn aankopen’ bij ‘Mijn profielen’, ook zonder account.'),
  (2,'Zie je het profiel nog niet?',
   'Controleer bij ‘Bestellingen’ of de betaling bevestigd is. Je ziet alleen betaalde profielen waarvoor je klant nog toegang heeft.'),
  (3,'Wil je een nieuwe versie delen?',
   'Kies ‘Eindrapport vervangen’, selecteer de nieuwe pdf en controleer de gegevens. Vink de bevestiging aan en kies ‘Rapport vervangen en klant verwittigen’. Je klant krijgt opnieuw een e-mail en ziet de nieuwe versie.')
) as step(position,title,body);
