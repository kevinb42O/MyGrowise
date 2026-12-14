with inserted as (
  insert into public.platform_updates (
    slug, title, summary, body, next_step, status, category, audience, published, action_path, action_label
  ) values (
    'afspraaktypes-en-uurroosters-opslaan',
    'Afspraaktypes en uurroosters opslaan',
    'Je kunt je werkuren aanpassen zonder de andere tijdsblokken opnieuw in te vullen. Bij een nieuw afspraaktype zie je meteen welke behandelgroep je moet kiezen of aanmaken.',
    $body$Wil je op maandag van 9 tot 12 uur en van 13 tot 17 uur werken? Ga naar ‘Beschikbaarheid’, vul het eerste blok in en kies ‘+ Tijdsblok’ voor de namiddag. Klik daarna op ‘Schema opslaan’.

Ook als je maar één dag aanpast, worden de ongewijzigde uren nu correct herkend. Overlappen twee blokken, dan zie je op welke dag dat gebeurt en welke uren je moet nakijken. Je invoer blijft staan.

Ga voor een nieuw afspraaktype naar ‘Afspraaktypes’. Kies bij ‘Behandeling’ een bestaande groep of geef de nieuwe groep een naam. Vink de therapeuten aan die dit type aanbieden. Laat ‘Afwijkende duur’ leeg als de standaardduur volstaat.$body$,
    'Had je eerder een foutmelding? Kijk eerst na wat al bewaard is en vul alleen de ontbrekende gegevens opnieuw in.',
    'released', 'Agenda & cliënten', 'dashboard', true, '/admin/afspraaktypes', 'Open afspraaktypes'
  )
  on conflict (slug) do nothing
  returning id, status, revision
)
insert into public.platform_update_events (update_id, position, title, body, status, revision)
select id, step.position, step.title, step.body, status, revision
from inserted
cross join (values
  (1, 'De juiste duur per therapeut',
   'Een nieuw afspraaktype start met 50 minuten. Je kunt die duur aanpassen. Vink je een therapeut uit, dan blokkeert een eerder ingevulde duur bij die therapeut het opslaan niet meer.'),
  (2, 'Hetzelfde weekschema op beide plaatsen',
   'In ‘Beschikbaarheid’ en onder ‘Therapeuten’ gelden dezelfde controles. Heeft iemand het rooster intussen aangepast, dan krijg je een waarschuwing. Open het actuele rooster in een tweede tabblad en vergelijk de uren.'),
  (3, 'Als de bevestiging uitblijft',
   'Laat het formulier open en controleer in een tweede tabblad of je wijzigingen al zijn opgeslagen. Is je sessie verlopen, meld je daar opnieuw aan. Probeer je hetzelfde afspraaktype opnieuw op te slaan vanuit het oorspronkelijke formulier, dan komt het maar één keer in de lijst.')
) as step(position, title, body);
