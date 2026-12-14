with inserted as (
  insert into public.platform_updates (
    slug, title, summary, body, next_step, status, category, audience, published, action_path, action_label
  ) values (
    'herhalende-blokkades-in-je-agenda',
    'Herhalende blokkades in je agenda',
    'Heb je om de twee weken overleg of houd je elke vrijdagmiddag vrij? Stel de herhaling één keer in. Op die momenten kunnen cliënten geen afspraak boeken.',
    $body$Kies ‘Tijd blokkeren’ in je praktijkagenda of bij ‘Beschikbaarheid’. Vul de eerste datum en de uren in, of vink ‘Hele dag’ aan. Onder ‘Herhalen’ kies je dagelijks, wekelijks of maandelijks.

Voor overleg om de andere maandag van 12.30 tot 14.00 uur kies je ‘Wekelijks’. Vul bij het aantal weken 2 in en selecteer maandag. Kies een einddatum of een aantal keer. Met ‘Voorbeeld bekijken’ zie je welke datums je gaat blokkeren.

Is een dag al bezet? Pas de uren aan of vink ‘Overslaan’ aan bij die datum. De andere datums blijven staan. Controleer het aantal op de knop en bevestig. Bestaande afspraken blijven ongewijzigd.$body$,
    'Kijk bij ‘Beschikbaarheid’ onder ‘Afwijkingen & blokkades’. Met ‘Bekijk datums’ kun je een moment wijzigen of weer vrijgeven.',
    'released', 'Agenda & cliënten', 'dashboard', true, '/praktijk/agenda', 'Open mijn agenda'
  )
  on conflict (slug) do nothing
  returning id, status, revision
)
insert into public.platform_update_events (update_id, position, title, body, status, revision)
select id, step.position, step.title, step.body, status, revision
from inserted
cross join (values
  (1, 'Eén keer een ander uur',
   'Open de blokkade en kies ‘Wijzigen’. Standaard verander je alleen dat moment. Je kunt ook vanaf die datum verder werken of alle toekomstige momenten van de reeks aanpassen. Met ‘Blokkade opheffen’ maak je dezelfde keuze.'),
  (2, 'Ook de laatste maandag van de maand',
   'Kies een maandag als begindatum en selecteer bij ‘Maandelijks’ de laatste maandag. Plan je op de 31e? Dan slaat de agenda maanden zonder die dag over. De uren volgen de Belgische zomer- en wintertijd.'),
  (3, 'Een reeks verlengen',
   'Je kunt per keer tot twaalf maanden vooruit plannen, met maximaal 366 toekomstige momenten per reeks. Kies ‘Verlengen’ om de extra datums te bekijken en te bevestigen. Overgeslagen datums tellen mee voor het aantal en schuiven de reeks niet op.')
) as step(position, title, body);
