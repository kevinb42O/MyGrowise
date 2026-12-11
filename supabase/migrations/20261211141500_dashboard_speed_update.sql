with inserted as (
  insert into public.platform_updates (
    slug, title, summary, body, next_step, status, category, audience, published, action_path, action_label
  ) values (
    'dashboard-sneller-in-beeld',
    'Het dashboard laadt sneller',
    'Je ziet de kerncijfers eerder. Kies je een andere omzetperiode, dan blijven je afspraken en recente bestellingen gewoon in beeld.',
    $body$Bij het openen van het dashboard verschijnt elk onderdeel zodra de gegevens klaar zijn. Zo kun je je komende afspraken al bekijken terwijl de paginaweergaven nog laden.

Wil je de omzet van de laatste 7 dagen vergelijken met die van de laatste 30 dagen? Alleen het omzetbedrag, het aantal betaalde bestellingen en de grafiek veranderen mee. Met de terugknop van je browser ga je weer naar de vorige periode.

Lukt het even niet om de nieuwe cijfers op te halen, dan blijft de vorige periode geselecteerd. Je ziet een melding en kunt het opnieuw proberen.$body$,
    'De verbetering is beschikbaar. Je hoeft niets in te stellen.',
    'released', 'Werkruimte', 'dashboard', true, '/admin', 'Open het dashboard'
  )
  on conflict (slug) do nothing
  returning id, status, revision
)
insert into public.platform_update_events (update_id, title, body, status, revision)
select id, 'Snelheid gemeten op het live dashboard',
  'De kerncijfers verschenen na 1,11 seconde in plaats van 1,75 seconde. Dat is 37% minder wachttijd. Wisselen van ‘Alle tijd’ naar ‘Laatste 7 dagen’ ging van 1,79 naar 1,07 seconde, een daling van 40%. We vergeleken de middelste tijd van vijf metingen vóór en vijf na de update in dezelfde browser. De bestellingen en boekingen bleven bij de controle ongewijzigd.',
  status, revision
from inserted;
