with inserted as (
  insert into public.platform_updates (
    slug, title, summary, body, next_step, status, category, audience, published, action_path, action_label
  ) values (
    'reviews-op-de-homepage',
    'Reviews op de homepage',
    'Bezoekers kunnen nu vertellen hoe ze MyGrowise ervaren. Bij elke nieuwe review krijg je een melding via het belletje. Jij leest de review voor die online komt.',
    $body$Wat vonden bezoekers van de uitleg op de website? Hoe verliep het eerste contact? Op de homepage kunnen ze daar iets over schrijven en 0 tot 5 sterren geven. Een voornaam of schuilnaam volstaat. Een account is niet nodig.

Via het belletje kom je meteen bij de nieuwe reviews. Je vindt ze ook onder ‘Op te volgen’. Zelfs als je alle berichten als gelezen markeert, zie je daar nog welke reviews op je wachten.$body$,
    'Open ‘Reviews’ om te zien wat er nog onder ‘Te bekijken’ staat.',
    'released', 'Website', 'dashboard', true, '/admin/reviews', 'Bekijk de reviews'
  )
  on conflict (slug) do nothing
  returning id, status, revision
)
insert into public.platform_update_events (update_id, position, title, body, status, revision)
select id, step.position, step.title, step.body, status, revision
from inserted
cross join (values
  (1, 'Wat mag er online?',
   'Ook een kritische ervaring is welkom. Kijk bij elke review of de naam en tekst iemands privacy respecteren. Verhalen over een behandeling en medische gegevens horen hier niet thuis.'),
  (2, 'En als iemand zich bedenkt?',
   'Na het versturen krijgt de schrijver een persoonlijke link om de review zelf te verwijderen. Stond de review al online? Dan verdwijnt die van de homepage en telt de score niet meer mee in het gemiddelde.')
) as step(position, title, body);
